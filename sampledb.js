// The public sample's stand-in for Observation Hub's database, kept in this browser: the same
// calls the pages make (from(table)…select/insert/upsert/update, eq/is/in, order/limit, rpc) and
// the same rules (a feedback cycle for every observation with a next action step, follow-ups that
// complete cycles, inbox messages when someone else is assigned a follow-up). The sample's
// observations, generated cycles, and a few demo messages are the starting point; a visitor's
// changes are kept in localStorage until they reset the sample. Nothing leaves the browser.

import { storage } from "./storage.js";
import { cyclePayload, makesCycles, uploadsCycles } from "./remote.js";
import { displayName } from "./names.js";
import { isoDayFromSeconds as day, isLargeRemoval, isStandInName, fileTeacherNames, splitLastFirst } from "./helpers.js";

const changesKey = "observationHubSampleChanges";
const meKey = "observationHubSampleMe";
/// The sample's district row. Its setup is what the visitor is trying (everything on to start).
export const sampleDistrict = {
  id: "sample", name: "Sample District", tea_number: null, esc_region: null,
  get observation_entry() { return changes.setup?.observation_entry ?? true; },
  get cycle_source() { return changes.setup?.cycle_source ?? "observations"; },
};

/// Tries another setup in this browser. Back to cycles made from observations, any entered in the
/// meantime get theirs, without messages (like the database, 0050).
export function setSampleSetup(setup) {
  const made = makesCycles(sampleDistrict);
  changes.setup = setup;
  if (!made && makesCycles(sampleDistrict)) {
    const started = new Set(rows("feedback_cycles").map((c) => c.observation_id));
    const messages = { ...changes.messages };
    for (const row of Object.values(changes.observations ?? {})) if (!started.has(row.id)) afterObservation(row, null);
    changes.messages = messages;
  }
  saveChanges();
}

/// A sample observer ("Last, First") as a person.
export const personOf = (name) => (name ? `sample:${displayName(name).toLowerCase()}` : "sample:you");

let base = { observations: {}, feedback_cycles: {}, messages: {}, private_notes: {}, campuses: {}, district_settings: {}, district_admin_settings: {}, teacher_tiers: {}, ttess_evaluations: {} };
let changes = loadChanges();
let observers = [];
let me = storage.getItem(meKey) ?? "";

function loadChanges() {
  try { return { observations: {}, feedback_cycles: {}, messages: {}, private_notes: {}, campuses: {}, district_settings: {}, ...JSON.parse(storage.getItem(changesKey) ?? "{}") }; }
  catch { return { observations: {}, feedback_cycles: {}, messages: {}, private_notes: {}, campuses: {}, district_settings: {} }; }
}
function saveChanges() { storage.setItem(changesKey, JSON.stringify(changes)); }

/// Clears the visitor's changes (Reset Sample Data).
export function resetSample() {
  changes = { observations: {}, feedback_cycles: {}, messages: {}, private_notes: {}, campuses: {}, district_settings: {}, district_admin_settings: {}, teacher_tiers: {}, ttess_evaluations: {}, teacher_files: {} };
  saveChanges();
}

export function sampleObservers() { return observers; }
export function sampleMe() { return me; }
export function setSampleMe(name) { me = name; storage.setItem(meKey, name); }

function rows(table) {
  const merged = { ...(base[table] ?? {}), ...(changes[table] ?? {}) };
  return Object.values(merged);
}
function write(table, row) {
  (changes[table] ??= {})[row.id] = row;
}
function find(table, id) { return changes[table]?.[id] ?? base[table]?.[id] ?? null; }

const stepOf = (payload) => (payload?.entry?.noFollowUp ? null : payload?.actionSteps?.[0]?.name || payload?.nextActionStep || null);
const nameOf = (payload, last, first) => displayName([payload?.[last], payload?.[first]].filter(Boolean).join(", "));

// MARK: Starting point

/// The sample's observations as rows, and their feedback cycles made the way the app's sample
/// makes them (SampleDataLoader.cycles: feedback on the Document Status date, else within 0–3 school days except every 12th; the
/// teacher's next observation within 15 school days as the follow-up, else often a date).
/// `lookups`: the sample's settings (its Lookups record), for District Settings and its campuses.
export function seedSample(zone, lookups = null) {
  base = { observations: {}, feedback_cycles: {}, messages: {}, private_notes: {}, campuses: {}, district_settings: {}, district_admin_settings: {}, teacher_tiers: {}, ttess_evaluations: {} };
  seedSettings(zone, lookups);
  const counts = new Map();
  // T-TESS evaluations as rows too (Data Imports can upload a T-TESS export in the sample).
  for (const [key, record] of Object.entries(zone.records)) {
    if (!key.startsWith("ttess-") || !record.payload?.details) continue;
    const details = record.payload.details;
    const id = `ttess:${details.id}`;
    base.ttess_evaluations[id] = { id, district_id: "sample", external_id: details.id, source: "import", payload: record.payload,
      released: !/^not viewable/i.test(details.documentStatus ?? ""), removed_on: null, deleted_at: null, teacher_employee_id: details.employeeID ?? "" };
  }
  for (const [key, record] of Object.entries(zone.records)) {
    if (!key.startsWith("obs-") || !record.payload) continue;
    const { notes, ...payload } = record.payload;
    const observer = nameOf(payload, "evaluatorLastName", "evaluatorFirstName");
    counts.set(observer, (counts.get(observer) ?? 0) + 1);
    const id = `row:${payload.id}`;
    base.observations[id] = {
      id, district_id: "sample", external_id: payload.id, source: "import", payload, feedback_to_teacher: notes ?? "",
      released: !/^not viewable/i.test(payload.documentStatus ?? ""), entry_status: null, deleted_at: null, removed_on: null,
      teacher_employee_id: payload.employeeID ?? "", observed_on: day(payload.date), observer_person_id: personOf(observer),
      created_at: new Date((payload.date ?? 0) * 1000).toISOString(),
    };
  }
  observers = [...counts.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b));
  if (!me || !observers.includes(me)) me = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const addSchoolDays = (seconds, count) => {
    const d = new Date(seconds * 1000); d.setHours(0, 0, 0, 0);
    for (let left = count; left > 0;) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) left -= 1; }
    return d;
  };
  const seed = (text) => [...text].reduce((v, c) => (Math.imul(v, 31) + c.codePointAt(0)) & 0x7fffffff, 7);
  const all = Object.values(base.observations).filter((r) => r.payload.date != null);
  const byTeacher = new Map();
  for (const r of all) { if (!byTeacher.has(r.teacher_employee_id)) byTeacher.set(r.teacher_employee_id, []); byTeacher.get(r.teacher_employee_id).push(r); }
  for (const list of byTeacher.values()) list.sort((a, b) => a.payload.date - b.payload.date);
  for (const r of all) {
    const step = stepOf(r.payload);
    if (!step || new Date(r.payload.date * 1000) > today) continue;
    const value = seed(r.external_id);
    const cycle = {
      id: `cycle:${r.external_id}`, district_id: "sample", observation_id: r.id, follow_up_observation_id: null,
      teacher_employee_id: r.teacher_employee_id, observed_on: r.observed_on, observer_person_id: r.observer_person_id,
      assigned_to: r.observer_person_id, action_step: step, feedback_on: null, follow_up_on: null, deleted_at: null,
    };
    // Like Observation Hub (0016): the Document Status date ("Viewable on …" / "Viewed on …") is
    // when the teacher got the feedback.
    const given = statusDate(r.payload.documentStatus);
    const observed = new Date(r.payload.date * 1000); observed.setHours(0, 0, 0, 0);
    if (given && given >= observed && given <= today) {
      cycle.feedback_on = day(given.getTime() / 1000);
    } else if (!/^(viewed|viewable|not viewable)/i.test(r.payload.documentStatus ?? "")) {
      const feedback = addSchoolDays(r.payload.date, value % 4);
      if (value % 12 !== 0 && feedback <= today) cycle.feedback_on = day(feedback.getTime() / 1000);
    }
    if (cycle.feedback_on) {
      // A made-up mix of how it was given, different for each observer (most in person), like the app's sample.
      const observerSeed = seed(String(r.observer_person_id ?? ""));
      cycle.feedback_method = (value + observerSeed) % 10 < 6 + (observerSeed % 3) ? "in_person" : "email";
      const feedbackDate = new Date(`${cycle.feedback_on}T00:00:00`);
      const next = byTeacher.get(r.teacher_employee_id).find((o) => o.id !== r.id && new Date(o.payload.date * 1000) > feedbackDate);
      if (next && new Date(next.payload.date * 1000) <= addSchoolDays(feedbackDate.getTime() / 1000, 15) && new Date(next.payload.date * 1000) <= today) {
        cycle.follow_up_observation_id = next.id;
        cycle.follow_up_on = next.observed_on;
      } else {
        const followUp = addSchoolDays(feedbackDate.getTime() / 1000, 2 + (value % 6));
        if (followUp <= today && value % 3 !== 0) cycle.follow_up_on = day(followUp.getTime() / 1000);
      }
    }
    base.feedback_cycles[cycle.id] = cycle;
  }
  if (uploadsCycles(sampleDistrict)) seedTrackerSheet();
  seedMessages();
}

/// A made-up tracker sheet, for the sample set up to upload its feedback cycles (the app's
/// SampleDataLoader.trackerSheet): the made cycles as a sheet would have them. One teacher is
/// written by last name only, as real sheets do, so Data Quality has a name to match; some rows
/// have notes, for admins only.
function seedTrackerSheet() {
  const sheet = Object.values(base.feedback_cycles).map((cycle) => {
    const { cycle: _, id, ...payload } = cyclePayload(cycle, { observations: base.observations, cycleNotes: [] });
    return { cycle, payload };
  });
  const place = ({ payload }) => `${payload.campus}|${payload.teacher}`;
  const shortened = sheet.map(place).sort()[0];
  sheet.forEach((entry, index) => {
    const { cycle, payload } = entry;
    const isShort = place(entry) === shortened;
    const id = `sheet:${cycle.id}`;
    base.feedback_cycles[id] = {
      id, district_id: "sample", external_id: id, observed_on: cycle.observed_on, deleted_at: null,
      teacher_employee_id: isShort ? null : cycle.teacher_employee_id,
      payload: { ...payload, classPeriod: "", progress: "", teacher: isShort ? payload.teacher.split(",")[0] : payload.teacher,
        notes: index % 9 === 0 ? "Sample note: bring an example to the next visit." : "" },
    };
  });
}

/// The date in a Document Status ("Viewed on 08/24/2026", "Viewable on 8/4/26"), as the database
/// reads it (private.document_status_date); null for "Not Viewable" or none.
export function statusDate(status) {
  if (/^not viewable/i.test(status ?? "")) return null;
  const iso = /\son\s+(\d{4})-(\d{1,2})-(\d{1,2})/i.exec(status ?? "");
  const us = /\son\s+(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}(?:\d{2})?)\b/i.exec(status ?? "");
  let y, m, d;
  if (iso) [y, m, d] = [+iso[1], +iso[2], +iso[3]];
  else if (us) [m, d, y] = [+us[1], +us[2], +us[3] < 100 ? +us[3] + 2000 : +us[3]];
  else return null;
  if (y < 2000 || y > 2099) return null;
  const date = new Date(y, m - 1, d);
  return date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

/// A welcome message, and three of other observers' newest open cycles given to "you" as
/// follow-ups, each with its message, so Action Required and the inbox have something in them.
function seedMessages() {
  const weekdaysAfter = (fromDay, to) => {
    let count = 0;
    const d = new Date(`${fromDay}T00:00:00`);
    while (true) { d.setDate(d.getDate() + 1); if (d > to) break; if (d.getDay() !== 0 && d.getDay() !== 6) count += 1; }
    return count;
  };
  const mine = personOf(me);
  const now = Date.now();
  base.messages["msg:welcome"] = message({
    id: "msg:welcome", recipient_id: mine, sender_name: null, kind: "welcome", subject: "Welcome to the Sample District",
    body: welcomeText(), created_at: new Date(now).toISOString(),
  });
  if (!makesCycles(sampleDistrict)) return;
  const open = Object.values(base.feedback_cycles)
    .filter((c) => !c.follow_up_on && c.observer_person_id !== mine)
    .sort((a, b) => (b.observed_on ?? "").localeCompare(a.observed_on ?? "")).slice(0, 3);
  open.forEach((cycle, index) => {
    cycle.assigned_to = mine;
    const observation = base.observations[cycle.observation_id];
    const teacher = displayFirstLast(nameOf(observation?.payload, "staffLastName", "staffFirstName"));
    base.messages[`msg:${cycle.id}`] = message({
      id: `msg:${cycle.id}`, recipient_id: mine, sender_name: nameOf(observation?.payload, "evaluatorLastName", "evaluatorFirstName"),
      kind: "follow_up_assigned", subject: `Follow-up assigned: ${teacher}`,
      body: `Action step: ${cycle.action_step} · Observed ${longDay(cycle.observed_on)}`,
      observation_external_id: observation?.external_id ?? null, cycle_id: cycle.id,
      created_at: new Date(now - (index + 1) * 3 * 3600000).toISOString(),
    });
  });

  // Nudges, like the database's daily ones: your cycles delayed more than a school day (five newest).
  const today = new Date();
  // The sample's feedback cycle timing (District Settings › Feedback Cycles), 2 each unless changed.
  const timing = find("district_settings", "sample")?.settings?.cycleTiming ?? {};
  const allowed = (v) => (Number.isInteger(v) && v >= 1 && v <= 10 ? v : 2);
  Object.values(base.feedback_cycles)
    .filter((c) => !c.follow_up_on && (c.assigned_to === mine || c.observer_person_id === mine))
    .filter((c) => weekdaysAfter(c.feedback_on ?? c.observed_on, today) > allowed(c.feedback_on ? timing.followUpDays : timing.feedbackDays))
    .sort((a, b) => (b.observed_on ?? "").localeCompare(a.observed_on ?? "")).slice(0, 5)
    .forEach((cycle, index) => {
      const observation = base.observations[cycle.observation_id];
      const teacher = displayFirstLast(nameOf(observation?.payload, "staffLastName", "staffFirstName"));
      const kind = cycle.feedback_on ? "follow_up_delayed" : "feedback_delayed";
      base.messages[`msg:${kind}:${cycle.id}`] = message({
        id: `msg:${kind}:${cycle.id}`, recipient_id: mine, sender_name: null, kind,
        subject: `${kind === "feedback_delayed" ? "Feedback delayed" : "Follow-up delayed"}: ${teacher}`,
        body: [kind === "feedback_delayed" ? "No feedback recorded since the observation"
          : `No follow-up recorded since the feedback on ${new Date(`${cycle.feedback_on}T00:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric" })}`,
          `Action step: ${cycle.action_step}`, `Observed ${longDay(cycle.observed_on)}`].join(" · "),
        observation_external_id: observation?.external_id ?? null, cycle_id: cycle.id,
        created_at: new Date(now - (index + 1) * 3600000 - 1800000).toISOString(),
      });
    });
}

/// What there is to try, by the sample's setup.
function welcomeText() {
  const ending = "Everything stays in this browser; Reset Sample Data starts over.";
  const { observation_entry: entry, cycle_source: source } = sampleDistrict;
  if (entry && source === "observations") {
    return `Try it out: enter an observation in Observations, give its follow-up to another observer, release it, and work on your feedback cycles under Feedback Cycles › Action Required. Messages like these arrive when someone assigns you a follow-up. ${ending}`;
  }
  return [entry ? "Try it out: enter an observation in Observations and release it."
    : "This sample is set up for a district that uploads its observations, so none are entered here.",
  source === "observations" ? "Work on your feedback cycles under Feedback Cycles › Action Required."
    : source === "uploads" ? "Its feedback cycles come from a made-up tracker sheet: look at them in Feedback Cycles." : "Feedback cycles are off.",
  "Change the setup in District Settings.", ending].join(" ");
}

const displayFirstLast = (name) => { const [last, first] = name.split(",").map((p) => p.trim()); return first ? `${first} ${last}` : name; };
const longDay = (text) => (text ? new Date(`${text}T00:00:00`).toLocaleDateString(undefined, { dateStyle: "long" }) : "");
function message(fields) {
  return { district_id: "sample", sender_id: null, body: "", observation_external_id: null, cycle_id: null, read_at: null, deleted_at: null,
    districts: { name: sampleDistrict.name, tea_number: null }, ...fields };
}

// MARK: The database's rules (0010–0013)

const recordName = (record) => [record?.staffLastName, record?.staffFirstName].filter(Boolean).join(", ");
const isUnnamed = (row) => !!row.payload?.entry && !row.deleted_at && isStandInName(recordName(row.payload), row.teacher_employee_id);

/// An entered observation saved with only the Employee ID as the teacher's name takes the name a
/// file gives them (0063).
function nameTeacher(row, names = null) {
  if (!isUnnamed(row)) return false;
  names ??= sampleTeacherNames();
  const name = names.get(row.teacher_employee_id);
  if (!name) return false;
  const [last = "", first = ""] = splitLastFirst(name);
  row.payload = { ...row.payload, staffLastName: last, staffFirstName: first };
  return true;
}
/// After a file brings names: the submitted observations still without one (drafts take it when saved).
function nameEntered() {
  const unnamed = rows("observations").filter((r) => r.entry_status !== "draft" && isUnnamed(r));
  if (!unnamed.length) return;
  const names = sampleTeacherNames();
  for (const row of unnamed) {
    const next = { ...row };
    if (nameTeacher(next, names)) write("observations", next);
  }
}
function sampleTeacherNames() {
  const files = (table, of) => rows(table).filter((r) => !r.deleted_at && r.source === "import").map((r) => ({ row: r, record: of(r.payload) }))
    .sort((a, b) => (b.record?.date ?? 0) - (a.record?.date ?? 0)).map(({ row, record }) => ({ employeeID: row.teacher_employee_id || record?.employeeID, name: recordName(record) }));
  return fileTeacherNames((changes.teacher_files?.roster ?? []).map((r) => ({ employeeID: r.employee_id, name: r.payload?.name })),
    files("observations", (p) => p), files("ttess_evaluations", (p) => p?.details));
}

function afterObservation(row, previous) {
  const active = !row.deleted_at && !row.removed_on && row.entry_status !== "draft";
  const step = stepOf(row.payload);
  const existing = rows("feedback_cycles").find((c) => c.observation_id === row.id);
  const chosen = row.payload?.entry?.followUpPersonID?.toLowerCase() ?? null;
  const oldChosen = previous?.payload?.entry?.followUpPersonID?.toLowerCase() ?? null;
  if (active && step && makesCycles(sampleDistrict)) {
    const assigned = existing && chosen === oldChosen ? existing.assigned_to : chosen ?? row.observer_person_id;
    const cycle = { ...(existing ?? { id: `cycle:${row.external_id}`, district_id: "sample", follow_up_observation_id: null, feedback_on: null, follow_up_on: null }),
      observation_id: row.id, teacher_employee_id: row.teacher_employee_id, observed_on: row.observed_on,
      observer_person_id: row.observer_person_id, action_step: step, deleted_at: null, assigned_to: assigned };
    writeCycle(cycle, existing);
  } else if (existing && !existing.deleted_at && (!active || (!step && !existing.feedback_on && !existing.follow_up_on))) {
    write("feedback_cycles", { ...existing, deleted_at: new Date().toISOString() });
  }
  const linked = row.payload?.entry?.followUpCycleID;
  if (active && linked) {
    const cycle = find("feedback_cycles", linked);
    if (cycle && cycle.teacher_employee_id === row.teacher_employee_id && cycle.observation_id !== row.id) {
      write("feedback_cycles", { ...cycle, follow_up_observation_id: row.id, follow_up_on: row.observed_on });
    }
  }
  if (!active) {
    for (const cycle of rows("feedback_cycles").filter((c) => c.follow_up_observation_id === row.id)) {
      write("feedback_cycles", { ...cycle, follow_up_observation_id: null, follow_up_on: null });
    }
  }
}

function writeCycle(next, previous) {
  if (next.assigned_to) next.assigned_to = String(next.assigned_to).toLowerCase();
  // Like the database (0030): no method without a Feedback Given date.
  if (!next.feedback_on) next.feedback_method = null;
  write("feedback_cycles", next);
  // The assignee's message when someone else gives them a follow-up.
  const actor = personOf(me);
  if (next.assigned_to && next.assigned_to !== previous?.assigned_to && next.assigned_to !== actor && !next.deleted_at) {
    const observation = find("observations", next.observation_id);
    write("messages", message({
      id: `msg:${next.id}:${Date.now()}`, recipient_id: next.assigned_to, sender_name: me, kind: "follow_up_assigned",
      subject: `Follow-up assigned: ${displayFirstLast(nameOf(observation?.payload, "staffLastName", "staffFirstName"))}`,
      body: `Action step: ${next.action_step} · Observed ${longDay(next.observed_on)}`,
      observation_external_id: observation?.external_id ?? null, cycle_id: next.id, created_at: new Date().toISOString(),
    }));
  }
}

// MARK: The client the pages call

class Query {
  constructor(table) { this.table = table; this.op = "select"; this.filters = []; this.values = null; this.sort = null; this.max = null; this.one = false; }
  select() { return this; }
  insert(values) { this.op = "upsert"; this.values = values; return this; }
  upsert(values) { this.op = "upsert"; this.values = values; return this; }
  update(values) { this.op = "update"; this.values = values; return this; }
  delete() { this.op = "delete"; return this; }
  eq(column, value) { this.filters.push((r) => String(r[column] ?? "").toLowerCase() === String(value ?? "").toLowerCase()); return this; }
  is(column, value) { this.filters.push((r) => (r[column] ?? null) === value); return this; }
  in(column, values) { const set = new Set(values.map(String)); this.filters.push((r) => set.has(String(r[column]))); return this; }
  gte(column, value) { this.filters.push((r) => (r[column] ?? "") >= value); return this; }
  order(column, { ascending = true } = {}) { this.sort = { column, ascending }; return this; }
  limit(count) { this.max = count; return this; }
  range(from, to) { this.offset = from; this.max = to - from + 1; return this; }
  single() { this.one = true; return this; }
  then(resolve, reject) { try { resolve(this.run()); } catch (error) { (reject ?? resolve)({ data: null, error }); } }

  run() {
    // Only your own messages (the database's rule), without ones about cycles the setup doesn't make.
    const visible = (r) => this.table !== "messages"
      || (r.recipient_id === personOf(me) && (makesCycles(sampleDistrict) || !["follow_up_assigned", "feedback_delayed", "follow_up_delayed"].includes(r.kind)));
    const matching = () => rows(this.table).filter((r) => visible(r) && this.filters.every((f) => f(r)));
    if (this.op === "select") {
      let list = matching();
      if (this.sort) list.sort((a, b) => String(a[this.sort.column] ?? "").localeCompare(String(b[this.sort.column] ?? "")) * (this.sort.ascending ? 1 : -1));
      list = list.slice(this.offset ?? 0, this.max != null ? (this.offset ?? 0) + this.max : undefined);
      return { data: this.one ? list[0] ?? null : list, error: null };
    }
    const changed = [];
    if (this.op === "upsert") {
      for (const value of [this.values].flat()) {
        // teacher_tiers match on employee and date (the database's unique key), so a new ID for an
        // existing day updates it.
        const previous = (value.id ? find(this.table, value.id) : null)
          ?? (this.table === "teacher_tiers" ? rows("teacher_tiers").find((r) => r.employee_id === value.employee_id && r.effective_on === value.effective_on) ?? null : null);
        const next = { ...(previous ?? { created_at: new Date().toISOString() }), ...value, id: previous?.id ?? value.id ?? crypto.randomUUID() };
        this.apply(next, previous);
        changed.push(next);
      }
    } else if (this.op === "update" || this.op === "delete") {
      for (const previous of matching()) {
        const next = this.op === "delete" ? { ...previous, deleted_at: new Date().toISOString() } : { ...previous, ...this.values };
        this.apply(next, previous);
        changed.push(next);
      }
    }
    saveChanges();
    return { data: this.one ? changed[0] ?? null : changed, error: this.one && !changed.length ? { message: "Not found" } : null };
  }

  apply(next, previous) {
    if (this.table === "feedback_cycles") return writeCycle(next, previous);
    if (this.table === "observations") nameTeacher(next);
    write(this.table, next);
    if (this.table === "observations") afterObservation(next, previous);
  }
}

export const sampleClient = {
  from: (table) => new Query(table),
  rpc: async (name, params) => {
    if (name === "follow_up_people") return { data: observers.map((o) => ({ person_id: personOf(o), name: o })), error: null };
    if (name === "previous_action_steps") {
      const list = rows("observations").filter((r) => r.teacher_employee_id === params.p_employee && !r.deleted_at && r.entry_status !== "draft" && stepOf(r.payload))
        .sort((a, b) => (b.observed_on ?? "").localeCompare(a.observed_on ?? "")).slice(0, params.p_limit ?? 5);
      return { data: list.map((r) => ({ observed_on: r.observed_on, action_steps: r.payload.actionSteps ?? [], next_action_step: r.payload.nextActionStep ?? null,
        observer: nameOf(r.payload, "evaluatorLastName", "evaluatorFirstName") })), error: null };
    }
    if (name === "save_district_settings") return saveSettings(params);
    if (name === "replace_teacher_rows") return replaceTeacherRows(params);
    if (name === "merge_observation_upload") return mergeObservations(params);
    if (name === "finish_observation_upload") return finishObservations(params);
    if (name === "merge_ttess_upload") return mergeTTESS(params);
    if (name === "finish_ttess_upload") return finishTTESS(params);
    if (name === "start_upload") return startUpload(params);
    if (name === "upload_merge" && params.p_kind === "cycles") return countUpload(params.p_upload, mergeCycles(params));
    if (name === "upload_finish" && params.p_kind === "cycles") {
      return countUpload(params.p_upload, finishCycles({ ...params, p_dates: params.p_forms, p_dry_run: false }));
    }
    if (name === "finish_cycle_upload") return finishCycles(params);
    if (name === "delete_uploaded_cycles") return deleteCycles();
    if (name === "rematch_uploaded_cycles") return rematchCycles(params);
    if (name === "upload_merge") return countUpload(params.p_upload, params.p_kind === "ttess" ? mergeTTESS(params) : mergeObservations(params));
    if (name === "upload_finish") {
      return countUpload(params.p_upload, params.p_kind === "ttess" ? finishTTESS({ ...params, p_dry_run: false }) : finishObservations({ ...params, p_dry_run: false }));
    }
    if (name === "end_upload") return endUpload(params);
    if (name === "upload_history") return { data: [...(changes.uploads ?? [])], error: null };
    return { data: null, error: { message: `${name} isn't in the sample` } };
  },
};

// MARK: District Settings in the sample

/// The parts of the Lookups record that are lists of teachers, not settings (they have tables of
/// their own in Observation Hub).
const listKeys = ["roster", "tierHistory", "newTeacherIDs", "tiaDesignations", "doiTeacherIDs"];

/// The sample's settings row and campuses (each with a made-up TEA-style number; the sample's
/// campuses aren't in TEA's directory, so each starts on).
function seedSettings(zone, lookups) {
  if (!lookups) return;
  const settings = Object.fromEntries(Object.entries(lookups).filter(([key]) => !listKeys.includes(key)));
  base.district_settings.sample = { id: "sample", district_id: "sample", settings };
  base.district_admin_settings.sample = { id: "sample", district_id: "sample", settings: {} };
  // Tiers as rows, so one teacher's tier can be changed (Data Imports › Teacher Tiers).
  for (const [employee, entries] of Object.entries(lookups.tierHistory?.entries ?? {})) {
    for (const entry of entries) {
      const day = new Date(entry.effectiveDate * 1000);
      const effective = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
      const id = `tier:${employee}|${effective}`;
      base.teacher_tiers[id] = { id, district_id: "sample", employee_id: employee, effective_on: effective, tier: entry.tier, deleted_at: null };
    }
  }
  const schools = [...new Set(Object.values(zone?.records ?? {}).map((r) => r.payload?.school ?? r.payload?.details?.school).filter(Boolean))].sort();
  schools.forEach((name, index) => {
    const id = `campus:${name.toLowerCase()}`;
    base.campuses[id] = { id, district_id: "sample", name, tea_number: `999999${String(index + 1).padStart(3, "0")}`, included: true };
  });
}

/// The sample's Lookups record with the visitor's District Settings changes.
export function sampleLookups(lookupsZone) {
  const record = lookupsZone?.records?.lookups;
  const current = find("district_settings", "sample");
  if (!record || !current) return lookupsZone;
  const lists = Object.fromEntries(Object.entries(record.payload).filter(([key]) => listKeys.includes(key)));
  // Teacher files uploaded on Data Imports (replace_teacher_rows), in the Lookups record's shape.
  const uploads = changes.teacher_files ?? {};
  if (uploads.roster) lists.roster = uploads.roster.map((r) => r.payload);
  // Tiers from their rows (uploads and single changes alike).
  const entries = {};
  for (const r of rows("teacher_tiers").filter((r) => !r.deleted_at)) {
    (entries[r.employee_id] ??= []).push({ tier: r.tier, effectiveDate: new Date(`${r.effective_on}T00:00:00`).getTime() / 1000 });
  }
  lists.tierHistory = { entries };
  if (uploads.new_teacher) lists.newTeacherIDs = uploads.new_teacher.map((r) => r.employee_id);
  if (uploads.tia) lists.tiaDesignations = Object.fromEntries(uploads.tia.map((r) => [r.employee_id, r.value]));
  if (uploads.doi) lists.doiTeacherIDs = uploads.doi.map((r) => r.employee_id);
  return { ...lookupsZone, records: { ...lookupsZone.records, lookups: { ...record, payload: { ...current.settings, ...lists } } } };
}

/// replace_teacher_rows (0023): the file's rows replace that list.
function replaceTeacherRows({ p_kind, p_rows = [], p_list = null }) {
  const key = p_kind === "list" ? p_list : p_kind;
  if (!["roster", "tiers", "new_teacher", "tia", "doi"].includes(key)) return { data: null, error: { message: `Unknown list ${key}` } };
  if (key === "tiers") {
    // Like the database: the file's rows (matched on employee and date), every other row deleted.
    const now = new Date().toISOString();
    for (const r of rows("teacher_tiers").filter((r) => !r.deleted_at)) write("teacher_tiers", { ...r, deleted_at: now });
    for (const r of p_rows) {
      const existing = rows("teacher_tiers").find((x) => x.employee_id === r.employee_id && x.effective_on === r.effective_on);
      write("teacher_tiers", { ...(existing ?? {}), ...r, id: existing?.id ?? r.id, district_id: "sample", deleted_at: null });
    }
  } else {
    (changes.teacher_files ??= {})[key] = p_rows;
    if (key === "roster") nameEntered();
  }
  saveChanges();
  return { data: p_rows.length, error: null };
}

/// merge_observation_upload (0024): add, update, or restore each row (matched on its external ID),
/// keeping a release or teacher view recorded here; unchanged rows aren't written.
function mergeObservations({ p_rows = [] }) {
  const counts = { added: 0, updated: 0, restored: 0 };
  for (const incoming of p_rows) {
    const existing = rows("observations").find((r) => r.external_id === incoming.external_id);
    const { removedOn, ...payload } = incoming.payload ?? {};
    if (existing?.payload?.releasedInApp != null) payload.releasedInApp = existing.payload.releasedInApp;
    if (existing?.payload?.viewedInApp != null) payload.viewedInApp = existing.payload.viewedInApp;
    const released = incoming.released || payload.releasedInApp != null;
    const removed = !!existing && (existing.removed_on || existing.deleted_at);
    const { removedOn: _, ...existingPayload } = existing?.payload ?? {};
    if (existing && !removed && JSON.stringify(existingPayload) === JSON.stringify(payload) && existing.feedback_to_teacher === incoming.feedback_to_teacher && existing.released === released) continue;
    if (!existing) counts.added += 1; else if (removed) counts.restored += 1; else counts.updated += 1;
    const next = { ...(existing ?? { created_at: new Date().toISOString(), entry_status: null, district_id: "sample", source: "import" }),
      ...incoming, id: existing?.id ?? incoming.id, payload, released, removed_on: null, deleted_at: null };
    write("observations", next);
    afterObservation(next, existing);
  }
  nameEntered();
  saveChanges();
  return { data: counts, error: null };
}

/// finish_observation_upload (0024): the app's full-export rules on the sample's observations.
function finishObservations({ p_ids = [], p_whole_files = [], p_forms = [], p_dry_run = true, p_confirm = false }) {
  const ids = new Set(p_ids);
  const activeImports = rows("observations").filter((r) => r.source === "import" && !r.removed_on && !r.deleted_at);
  const isWhole = (r) => r.payload?.processName === "Walkthrough Form" || String(r.payload?.processName ?? "").startsWith("Matched Columns: ");
  const missing = activeImports.filter((r) => !ids.has(r.external_id)
    && (isWhole(r) ? p_whole_files.includes(r.payload.processName) : p_forms.includes(r.payload?.form) && r.payload?.form !== "Other"));
  const byForm = {}, totals = {};
  for (const r of missing) byForm[r.payload?.form ?? "Other"] = (byForm[r.payload?.form ?? "Other"] ?? 0) + 1;
  for (const r of activeImports) totals[r.payload?.form ?? "Other"] = (totals[r.payload?.form ?? "Other"] ?? 0) + 1;
  const needsReview = Object.entries(byForm).some(([form, n]) => isLargeRemoval(n, totals[form] ?? 0));
  let removed = 0;
  if (!p_dry_run && (!needsReview || p_confirm)) {
    const now = new Date();
    for (const r of missing) {
      const next = { ...r, removed_on: now.toISOString(), payload: { ...r.payload, removedOn: Math.floor(now.getTime() / 1000) } };
      write("observations", next);
      afterObservation(next, r);
      removed += 1;
    }
    saveChanges();
  }
  return { data: { missing: missing.length, byForm, needsReview, removed }, error: null };
}

/// merge_ttess_upload (0024): add, update, or restore each evaluation, keeping a release made here.
function mergeTTESS({ p_rows = [] }) {
  const counts = { added: 0, updated: 0, restored: 0 };
  for (const incoming of p_rows) {
    const existing = rows("ttess_evaluations").find((r) => r.external_id === incoming.external_id);
    const { removedOn, ...details } = incoming.payload?.details ?? {};
    let released = incoming.released;
    if (existing?.payload?.details?.releasedInApp != null) { details.releasedInApp = existing.payload.details.releasedInApp; released = true; }
    const payload = { ...incoming.payload, details };
    const removed = !!existing && (existing.removed_on || existing.deleted_at);
    if (existing && !removed && JSON.stringify(existing.payload) === JSON.stringify(payload)) continue;
    if (!existing) counts.added += 1; else if (removed) counts.restored += 1; else counts.updated += 1;
    write("ttess_evaluations", { ...(existing ?? { district_id: "sample", source: "import" }), ...incoming, id: existing?.id ?? incoming.id, payload, released, removed_on: null, deleted_at: null });
  }
  nameEntered();
  saveChanges();
  return { data: counts, error: null };
}

/// finish_ttess_upload (0024): missing evaluations are removed, unless more than half are (of 20 or more).
function finishTTESS({ p_ids = [], p_dry_run = true }) {
  const ids = new Set(p_ids);
  const active = rows("ttess_evaluations").filter((r) => !r.removed_on && !r.deleted_at);
  const missing = active.filter((r) => !ids.has(r.external_id));
  const refused = active.length >= 20 && missing.length * 2 > active.length;
  let removed = 0;
  if (!p_dry_run && !refused) {
    const now = new Date();
    for (const r of missing) {
      write("ttess_evaluations", { ...r, removed_on: now.toISOString(), payload: { ...r.payload, details: { ...r.payload.details, removedOn: Math.floor(now.getTime() / 1000) } } });
      removed += 1;
    }
    saveChanges();
  }
  return { data: { active: active.length, missing: missing.length, refused, removed }, error: null };
}

// MARK: Uploaded feedback cycles in the sample (0051, 0053)

const uploadedCycles = () => rows("feedback_cycles").filter((c) => c.external_id && !c.deleted_at);

/// merge_cycle_upload: add, update, or restore each of the sheet's cycles; unchanged ones aren't written.
function mergeCycles({ p_rows = [] }) {
  const counts = { added: 0, updated: 0, restored: 0 };
  const existing = new Map(rows("feedback_cycles").filter((c) => c.external_id).map((c) => [c.external_id, c]));
  for (const { notes, observer, campus_id, ...incoming } of p_rows) {
    const old = existing.get(incoming.external_id);
    const next = { ...incoming, id: old?.id ?? incoming.id, district_id: "sample", deleted_at: null, payload: { ...incoming.payload, notes: notes ?? "" } };
    if (old && !old.deleted_at && JSON.stringify([old.payload, old.teacher_employee_id]) === JSON.stringify([next.payload, next.teacher_employee_id])) continue;
    if (!old) counts.added += 1; else if (old.deleted_at) counts.restored += 1; else counts.updated += 1;
    write("feedback_cycles", next);
  }
  saveChanges();
  return { data: counts, error: null };
}

/// finish_cycle_upload: cycles from the sheet's own school years (or without a date) that it no
/// longer has are removed, unless that's many and nobody confirmed.
function finishCycles({ p_ids = [], p_dates = [], p_dry_run = true, p_confirm = false }) {
  const ids = new Set(p_ids);
  // July starts the next school year.
  const year = (text) => Number(text.slice(0, 4)) + (Number(text.slice(5, 7)) >= 7 ? 1 : 0);
  const dated = p_dates.filter(Boolean).map(year);
  const years = new Set(dated.filter((y) => dated.filter((other) => other === y).length >= 0.05 * dated.length));
  const active = uploadedCycles().filter((c) => !c.observed_on || years.has(year(c.observed_on)));
  const missing = active.filter((c) => !ids.has(c.external_id));
  const needsReview = isLargeRemoval(missing.length, active.length);
  let removed = 0;
  if (!p_dry_run && (!needsReview || p_confirm)) {
    for (const c of missing) write("feedback_cycles", { ...c, deleted_at: new Date().toISOString() });
    removed = missing.length;
    saveChanges();
  }
  return { data: { active: active.length, missing: missing.length, needsReview, removed }, error: null };
}

function deleteCycles() {
  const all = uploadedCycles();
  for (const c of all) write("feedback_cycles", { ...c, deleted_at: new Date().toISOString() });
  saveChanges();
  return { data: all.length, error: null };
}

/// rematch_uploaded_cycles: campuses and teachers as Data Quality has them now.
function rematchCycles({ p_rows = [] }) {
  let count = 0;
  for (const r of p_rows) {
    const cycle = find("feedback_cycles", r.id);
    if (!cycle?.external_id || cycle.deleted_at) continue;
    const { campusWrittenAs, ...payload } = cycle.payload;
    const next = { ...cycle, teacher_employee_id: r.teacher_employee_id ?? null,
      payload: { ...payload, campus: r.campus, ...(r.campus_written_as ? { campusWrittenAs: r.campus_written_as } : {}) } };
    if (next.teacher_employee_id === (cycle.teacher_employee_id ?? null) && next.payload.campus === cycle.payload.campus
      && (next.payload.campusWrittenAs ?? null) === (campusWrittenAs ?? null)) continue;
    write("feedback_cycles", next);
    count += 1;
  }
  saveChanges();
  return { data: count, error: null };
}

// MARK: Upload history in the sample (0032)

/// start_upload: the visitor's uploads are kept in this browser, newest first, like the database's
/// upload history (Undo Upload isn't in the sample).
function startUpload({ p_upload, p_files = {} }) {
  const uploads = (changes.uploads ??= []);
  if (!uploads.some((u) => u.id === p_upload)) {
    uploads.unshift({ id: p_upload, started_at: new Date().toISOString(), finished_at: null, person_name: me || null, files: p_files,
      added: 0, updated: 0, restored: 0, removed: 0, undone_at: null, undone_by_name: null, undo_result: null });
  }
  saveChanges();
  return { data: null, error: null };
}

function countUpload(id, result) {
  const upload = (changes.uploads ?? []).find((u) => u.id === id);
  if (upload && result.data) for (const key of ["added", "updated", "restored", "removed"]) upload[key] += result.data[key] ?? 0;
  saveChanges();
  return result;
}

function endUpload({ p_upload }) {
  const upload = (changes.uploads ?? []).find((u) => u.id === p_upload);
  if (upload) upload.finished_at = new Date().toISOString();
  saveChanges();
  return { data: null, error: null };
}

/// save_district_settings (0021): only the keys named change.
function saveSettings({ p_set = {}, p_remove = [], p_admin = false }) {
  const table = p_admin ? "district_admin_settings" : "district_settings";
  const row = find(table, "sample") ?? { id: "sample", district_id: "sample", settings: {} };
  const settings = { ...row.settings, ...p_set };
  for (const key of p_remove ?? []) delete settings[key];
  write(table, { ...row, settings });
  saveChanges();
  return { data: null, error: null };
}

/// The sample's records zone with the visitor's changes: observations (and drafts) and their
/// feedback cycles in the shape the pages read.
export function sampleZone(zone) {
  const records = Object.fromEntries(Object.entries(zone.records).filter(([key]) => !key.startsWith("obs-") && !key.startsWith("til-") && !key.startsWith("ttess-")));
  for (const r of rows("ttess_evaluations").filter((r) => !r.deleted_at)) records[`ttess-${r.external_id}`] = { payload: r.payload, rowID: r.id };
  const observations = Object.fromEntries(rows("observations").filter((r) => !r.deleted_at).map((r) => [r.id, r]));
  for (const r of Object.values(observations)) {
    records[`obs-${r.external_id}`] = { payload: { ...r.payload, notes: r.feedback_to_teacher ?? "" }, rowID: r.id, districtID: "sample" };
  }
  const notes = rows("private_notes").filter((n) => !n.deleted_at && n.target_kind === "feedback_cycle");
  // Only the kind of cycles the setup uses, as the database shows them.
  const shown = (c) => !c.deleted_at && (c.external_id ? uploadsCycles(sampleDistrict) : makesCycles(sampleDistrict));
  for (const cycle of rows("feedback_cycles").filter(shown)) {
    const payload = cyclePayload(cycle, { observations, cycleNotes: notes });
    if (payload) records[`til-${cycle.id}`] = { payload };
  }
  return { ...zone, records };
}
