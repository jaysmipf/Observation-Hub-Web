// Loading the signed-in person's districts from Observation Hub's database (Supabase) into the
// shape the pages already read (data.js buildData): per district, a settings group (its settings
// with its roster, tiers, and teacher lists) and a records group (observations, T-TESS, feedback
// cycles, each the app's own JSON). The database's rules decide what arrives. A copy is kept in
// this browser (IndexedDB, cleared at sign-out); later visits fetch only what changed.

import { cachedZones, writeCache } from "./data.js";
import { guideSteps } from "./guides.js";

/// A feedback cycle's columns (made by the database from observations; 0010).
const cycleColumns = "id, deleted_at, updated_at, payload, observation_id, follow_up_observation_id, teacher_employee_id, observed_on, observer_person_id, assigned_to, action_step, feedback_on, feedback_method, follow_up_on";

const pageSize = 1000;

/// Every page of a table's rows for a district, oldest change first. `since`: only rows changed
/// at or after it (deleted ones included, so they're dropped here). `onlyCurrent`: no deleted rows.
async function fetchRows(supabase, table, columns, districtID, { since = null, onlyCurrent = false } = {}) {
  const rows = [];
  for (let start = 0; ; start += pageSize) {
    let query = supabase.from(table).select(columns).eq("district_id", districtID);
    if (since) query = query.gte("updated_at", since);
    if (onlyCurrent) query = query.is("deleted_at", null);
    const { data, error } = await query.order("updated_at").order("id").range(start, start + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

/// Every page of a regional-totals function's rows (observations or T-TESS without teachers,
/// `regional_observations` / `regional_ttess`, 0017), oldest change first.
async function fetchRegional(supabase, fn, districtID, since) {
  const rows = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await supabase.rpc(fn, { p_district: districtID, p_since: since ?? null })
      .order("updated_at").order("id").range(start, start + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

/// Applies changed rows to the kept ones (by ID), returning the latest change time.
function merge(kept, rows) {
  let latest = null;
  for (const row of rows) {
    if (row.deleted_at) delete kept[row.id]; else kept[row.id] = row;
    if (!latest || row.updated_at > latest) latest = row.updated_at;
  }
  return latest;
}

/// The district's ID in the pages, as in the app ("tx-109901").
export function districtKey(district) {
  return district.tea_number ? `tx-${district.tea_number}` : `db-${district.id}`;
}

/// A district's setup, chosen by super admins (0050, the app's DistrictSetup): whether people enter
/// observations in Observation Hub, and where its feedback cycles come from: made from observations,
/// uploaded from a tracker sheet (0051, to look at only), or off. A copy saved before the
/// setup existed has everything on; a cycle choice this version doesn't know reads as off.
export const entersObservations = (district) => district?.observation_entry !== false;
export const makesCycles = (district) => (district?.cycle_source ?? "observations") === "observations";
export const uploadsCycles = (district) => district?.cycle_source === "uploads";
export const usesCycles = (district) => makesCycles(district) || uploadsCycles(district);
/// The setup's choice in words, as the app's DistrictSetup.CycleSource.
export const cycleSourceTitle = (district) => (makesCycles(district) ? "Made from Observations" : uploadsCycles(district) ? "Uploaded" : "Off");

/// A fingerprint of the person's roles: each role, what it covers, and its switches (not the
/// places' names). Matches the app's `SupabaseSync.accessKey` in purpose, not in value.
export function accessKey(assignments) {
  return (assignments ?? []).map((role) => [
    role.id, role.role, role.district_id ?? "", role.esc_region ?? "", role.campus_id ?? "", role.employee_id ?? "",
    role.all_observer_profiles ?? false, role.leader_board_numbers ?? false, role.teacher_data ?? false,
  ].join("|")).sort().join("\n");
}

/// The parts downloaded for each district (the requests in `loadRemoteCache`).
const partsPerDistrict = 10;

/// When the data the person can see in these districts last changed (observations, T-TESS,
/// feedback cycles, roster, tiers, and teacher lists; not settings), or null when there's none.
export function lastChanged(districts) {
  let latest = null;
  const consider = (text) => {
    const date = text ? new Date(text) : null;
    if (date && (!latest || date > latest)) latest = date;
  };
  for (const tables of districts) {
    if (!tables) continue;
    for (const key of ["observations", "ttess", "cycles"]) consider(tables.cursor?.[key]);
    for (const key of ["teachers", "tiers", "lists"]) for (const row of tables[key] ?? []) consider(row.updated_at);
  }
  return latest;
}

/// Downloads what changed since the last visit for every district the person can see, and
/// returns the pages' cache (kept in this browser under `cacheKey`). `onProgress(done, total)`: the
/// parts finished (each district's tables), for the Updating bar. `totalsOnly(district)`: the
/// person is a regional user there without Teacher Data, so observations and T-TESS come
/// without teachers (from their own functions; switching downloads everything again).
/// `isAdmin(district)`: also download who's waiting for an email or activation (`pending_roles`).
/// `access`: a fingerprint of the person's roles (`accessKey`). When it differs from the one the
/// cache was made with, everything downloads again, so rows they can't see anymore (a campus taken
/// away, an admin made a campus user) leave this browser: downloads only bring changes, and the
/// database never says a row went out of sight.
export async function loadRemoteCache(supabase, cacheKey, onProgress, totalsOnly = () => false, isAdmin = () => false, access = "") {
  const previous = (await cachedZones(cacheKey))?.remote?.districts ?? {};
  // Districts waiting to be erased (0043) are left out; super admins see them on Districts.
  const { data: list, error } = await supabase.from("districts").select("id, name, tea_number, esc_region, observation_entry, cycle_source")
    .is("deletion_requested_at", null).order("name");
  if (error) throw error;
  const districts = {};
  let done = 0;
  const total = list.length * partsPerDistrict;
  const part = (promise) => Promise.resolve(promise).then((result) => { onProgress?.(++done, total); return result; });
  onProgress?.(0, total);
  for (const district of list) {
    const regional = totalsOnly(district);
    let kept = previous[district.id] ?? { observations: {}, ttess: {}, cycles: {}, cursor: {}, owners: 1 };
    if ((kept.regional ?? false) !== regional || (kept.access ?? "") !== access) {
      kept = { observations: {}, ttess: {}, cycles: {}, cursor: {}, regional, owners: 1 };
    }
    // Observations and T-TESS come with their owners (`observer_person_id`): a copy kept from
    // before that downloads them once more in full.
    if (kept.owners !== 1) {
      const { observations: _o, ttess: _t, ...cursor } = kept.cursor;
      kept = { ...kept, observations: {}, ttess: {}, cursor, owners: 1 };
    }
    // The database shows only the kind of cycle the district uses, so a change of kind starts over.
    const cycleKind = uploadsCycles(district) ? "uploads" : "made";
    if ((kept.cycleKind ?? "made") !== cycleKind) {
      const { cycles: _c, ...cursor } = kept.cursor;
      kept = { ...kept, cycles: {}, cursor };
    }
    const [observations, ttess, cycles, teachers, tiers, lists, settings, cycleNotes, waiting, people] = await Promise.all([
      regional ? fetchRegional(supabase, "regional_observations", district.id, kept.cursor.observations)
        : fetchRows(supabase, "observations", "id, external_id, feedback_to_teacher, deleted_at, updated_at, observer_person_id, payload", district.id, { since: kept.cursor.observations }),
      regional ? fetchRegional(supabase, "regional_ttess", district.id, kept.cursor.ttess)
        : fetchRows(supabase, "ttess_evaluations", "id, deleted_at, updated_at, observer_person_id, payload", district.id, { since: kept.cursor.ttess }),
      fetchRows(supabase, "feedback_cycles", cycleColumns, district.id, { since: kept.cursor.cycles }),
      fetchRows(supabase, "teachers", "id, updated_at, payload", district.id, { onlyCurrent: true }),
      fetchRows(supabase, "teacher_tiers", "id, updated_at, employee_id, effective_on, tier", district.id, { onlyCurrent: true }),
      fetchRows(supabase, "teacher_lists", "id, updated_at, list, employee_id, value", district.id, { onlyCurrent: true }),
      supabase.from("district_settings").select("settings").eq("district_id", district.id)
        .then(({ data, error }) => { if (error) throw error; return data?.[0]?.settings ?? null; }),
      // Cycles' private notes this person can read (their own; everyone's for admins).
      fetchRows(supabase, "private_notes", "id, target_id, author_id, body", district.id, { onlyCurrent: true })
        .then((rows) => rows.filter((row) => row.target_id)),
      // People waiting for an email or activation (admins), for Feedback Cycles' note.
      isAdmin(district)
        ? fetchRows(supabase, "pending_roles", "id, updated_at, role, person_id, people!pending_roles_person_id_fkey(name, email)", district.id)
          .then((rows) => rows.map((row) => ({ personID: row.person_id, role: row.role, name: row.people?.name ?? "", hasEmail: !!row.people?.email })))
        : Promise.resolve([]),
      // Who cycles are assigned to (0058) and who they can be given to, by name, for "Assigned To" in lists.
      Promise.all(["cycle_assignees", "follow_up_people"].map((name) => supabase.rpc(name, { p_district: district.id })
        .then(({ data }) => data ?? [], () => []))).then((lists) => lists.flat()),
    ].map(part));
    const cursor = { ...kept.cursor };
    cursor.observations = merge(kept.observations, observations) ?? cursor.observations;
    cursor.ttess = merge(kept.ttess, ttess) ?? cursor.ttess;
    cursor.cycles = merge(kept.cycles, cycles) ?? cursor.cycles;
    districts[district.id] = { ...kept, regional, access, cycleKind, cursor, teachers, tiers, lists, settings, cycleNotes, waiting, people };
  }
  const cache = { zones: zonesFor(list, districts), remote: { list, districts } };
  await writeCache(cacheKey, cache);
  return cache;
}

/// The groups buildData reads, as the app's former zones: "District-tx-109901-Lookups" (settings)
/// and "District-tx-109901-Campus-All" (records), both the district's own.
function zonesFor(list, districts) {
  const zones = {};
  for (const district of list) {
    const tables = districts[district.id];
    if (!tables) continue;
    const prefix = `District-${districtKey(district)}`;
    const entries = {};
    for (const row of tables.tiers) {
      const seconds = new Date(`${row.effective_on}T00:00:00`).getTime() / 1000;
      (entries[row.employee_id] ??= []).push({ tier: row.tier, effectiveDate: seconds });
    }
    const listed = (name) => tables.lists.filter((row) => row.list === name);
    const lookups = {
      ...(tables.settings ?? {}),
      districtName: district.name,
      districtNumber: district.tea_number ?? undefined,
      roster: tables.teachers.map((row) => row.payload).filter(Boolean),
      tierHistory: { entries },
      newTeacherIDs: listed("new_teacher").map((row) => row.employee_id),
      tiaDesignations: Object.fromEntries(listed("tia").map((row) => [row.employee_id, row.value])),
      doiTeacherIDs: listed("doi").map((row) => row.employee_id),
    };
    zones[`${prefix}-Lookups`] = { zoneID: { zoneName: `${prefix}-Lookups` }, own: true, records: { lookups: { payload: lookups } } };
    const records = {};
    for (const row of Object.values(tables.observations)) {
      // The row's ID and district come along, for opening private notes and releasing.
      if (row.payload) records[`obs-${row.external_id ?? row.id}`] = { payload: { ...row.payload, notes: row.feedback_to_teacher ?? "" }, rowID: row.id, districtID: district.id, ownerID: row.observer_person_id ?? null };
    }
    for (const row of Object.values(tables.ttess)) {
      if (row.payload) records[`ttess-${row.id}`] = { payload: row.payload, ownerID: row.observer_person_id ?? null, rowID: row.id, districtID: district.id };
    }
    // With cycles off they stay in this browser's copy, hidden, for when they're on again.
    for (const row of usesCycles(district) ? Object.values(tables.cycles) : []) {
      const payload = cyclePayload(row, tables);
      if (payload) records[`til-${row.id}`] = { payload };
    }
    zones[`${prefix}-Campus-All`] = { zoneID: { zoneName: `${prefix}-Campus-All` }, own: true, records };
  }
  return zones;
}

const toSeconds = (day) => (day ? new Date(`${day}T00:00:00`).getTime() / 1000 : null);
const stepCategory = new Map(guideSteps.map(([name, category]) => [name.toLowerCase(), category]));

/// A feedback cycle as the pages read cycles (the tracker sheet's shape), filled in from its
/// observation like the app's `record(for:)`, with the cycle's own fields beside it.
export function cyclePayload(row, tables) {
  if (!row.action_step) {
    // From a tracker sheet: the sheet's record is the whole of it. Its notes (written by nobody
    // here) come apart, to admins only.
    if (!row.payload || !Object.keys(row.payload).length) return null;
    const note = (tables.cycleNotes ?? []).find((n) => n.target_id === row.id && !n.author_id);
    return { ...row.payload, id: row.id, teacherEmployeeID: row.teacher_employee_id ?? null, observerPersonID: row.observer_person_id ?? null, notes: note?.body ?? row.payload.notes ?? "" };
  }
  const observation = row.observation_id ? tables.observations[row.observation_id]?.payload : null;
  const followUp = row.follow_up_observation_id ? tables.observations[row.follow_up_observation_id]?.payload : null;
  const name = (last, first) => [last, first].filter(Boolean).join(", ");
  return {
    id: row.id,
    campus: observation?.school ?? "",
    teacher: observation ? name(observation.staffLastName, observation.staffFirstName) : row.teacher_employee_id ?? "",
    gradeLevel: observation?.gradeLevel ?? "",
    subject: observation?.subject ?? "",
    observer: observation ? name(observation.evaluatorLastName, observation.evaluatorFirstName) : "",
    observationDate: observation?.date ?? toSeconds(row.observed_on),
    actionStepCategory: stepCategory.get(row.action_step.toLowerCase()) ?? "",
    actionStep: row.action_step,
    feedbackDate: toSeconds(row.feedback_on),
    followUpDate: toSeconds(row.follow_up_on),
    notes: "",
    cycle: {
      id: row.id, observationRowID: row.observation_id, observationID: observation?.id ?? null, teacherEmployeeID: row.teacher_employee_id ?? "",
      observerPersonID: row.observer_person_id, assignedTo: row.assigned_to, followUpRowID: row.follow_up_observation_id,
      followUpObservationID: followUp?.id ?? null, feedbackOn: row.feedback_on, followUpOn: row.follow_up_on, actionStep: row.action_step,
      feedbackMethod: row.feedback_on ? row.feedback_method ?? null : null,
      notes: (tables.cycleNotes ?? []).filter((n) => n.target_id === row.id).map((n) => ({ authorID: n.author_id, body: n.body })),
    },
  };
}
