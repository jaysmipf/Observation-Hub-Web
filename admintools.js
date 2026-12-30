// Data Imports › Backup and Delete Data (district admins and super admins), as the app's Data
// Imports › More.
//
// Backup downloads the district's rows in Observation Hub's database as one JSON file (the app's
// Restore from Backup reads it: WebsiteBackup.swift turns the rows into records with the same code
// a sync's download uses). Delete Data deletes a kind of data for everyone, like the app's: rows
// are marked deleted (every device drops them at its next sync), and deleting observations or
// T-TESS also stamps `clearedAt` in the settings, as the app does.

import { el, info } from "./ui.js";
import { uploadsCycles } from "./remote.js";

const pageSize = 1000;
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

/// Every current (not deleted) row of a table for the district, a page at a time.
async function currentRows(supabase, table, columns, districtID, filter = (q) => q) {
  const rows = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await filter(supabase.from(table).select(columns).eq("district_id", districtID).is("deleted_at", null))
      .order("id").range(start, start + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

// MARK: Backup

/// The backup file from the district's rows (WebsiteBackup in the app). Cycles name their
/// observations by Evaluation ID, as the app's download reads them.
export function assembleBackup({ district, settings = null, adminSettings = null, observations = [], ttess = [], cycles = [], notes = [], teachers = [], tiers = [], lists = [], made = new Date() }) {
  const externalID = new Map(observations.map((row) => [row.id, row.external_id]));
  const linked = (id) => (id && externalID.has(id) ? { external_id: externalID.get(id) } : null);
  return {
    kind: "Observation Hub website backup",
    version: 1,
    made: made.toISOString(),
    district: { name: district.name, tea_number: district.tea_number ?? null },
    settings, adminSettings,
    observations: observations.map((row) => ({
      id: row.id, external_id: row.external_id, feedback_to_teacher: row.feedback_to_teacher ?? "", deleted_at: null,
      updated_at: row.updated_at, observer_person_id: row.observer_person_id ?? null,
      // Notes live in feedback_to_teacher; the payload keeps the key empty, as the app sends it.
      payload: row.payload ? { notes: "", ...row.payload } : null,
    })),
    observationNotes: notes.filter((n) => n.target_kind === "observation").map((n) => ({ target_id: n.target_id, body: n.body, author_id: n.author_id ?? null })),
    ttess: ttess.map((row) => ({
      external_id: row.external_id, deleted_at: null, updated_at: row.updated_at, observer_person_id: row.observer_person_id ?? null, payload: row.payload,
    })),
    cycles: cycles.map((row) => ({
      id: row.id, deleted_at: null, updated_at: row.updated_at, teacher_employee_id: row.teacher_employee_id ?? null, observed_on: row.observed_on ?? null,
      observer_person_id: row.observer_person_id ?? null, assigned_to: row.assigned_to ?? null, action_step: row.action_step ?? null,
      feedback_on: row.feedback_on ?? null, feedback_method: row.feedback_method ?? null, follow_up_on: row.follow_up_on ?? null,
      observation: linked(row.observation_id), follow_up: linked(row.follow_up_observation_id),
      // One from a tracker sheet is all in its payload.
      ...(row.action_step ? {} : { payload: row.payload ?? null }),
    })),
    cycleNotes: notes.filter((n) => n.target_kind === "feedback_cycle").map((n) => ({ target_id: n.target_id, body: n.body, author_id: n.author_id ?? null })),
    teachers: teachers.map((row) => ({ payload: row.payload ?? null })),
    tiers: tiers.map((row) => ({ employee_id: row.employee_id, effective_on: row.effective_on, tier: row.tier })),
    lists: lists.map((row) => ({ list: row.list, employee_id: row.employee_id, value: row.value ?? "" })),
  };
}

/// Downloads the district's rows and assembles the backup.
async function makeBackup(supabase, district, progress) {
  const steps = [
    ["observations", "observations", "id, external_id, feedback_to_teacher, updated_at, observer_person_id, payload"],
    ["ttess", "ttess_evaluations", "external_id, updated_at, observer_person_id, payload"],
    ["cycles", "feedback_cycles", "id, updated_at, teacher_employee_id, observed_on, observer_person_id, assigned_to, action_step, feedback_on, feedback_method, follow_up_on, observation_id, follow_up_observation_id, payload"],
    ["notes", "private_notes", "target_kind, target_id, body, author_id"],
    ["teachers", "teachers", "payload"],
    ["tiers", "teacher_tiers", "employee_id, effective_on, tier"],
    ["lists", "teacher_lists", "list, employee_id, value"],
  ];
  const tables = {};
  for (const [key, table, columns] of steps) {
    progress(`Reading ${key === "ttess" ? "T-TESS evaluations" : key === "cycles" ? "feedback cycles" : key === "notes" ? "notes" : key}…`);
    tables[key] = await currentRows(supabase, table, columns, district.id);
  }
  const settingsOf = async (table) => {
    const { data, error } = await supabase.from(table).select("settings").eq("district_id", district.id);
    if (error) throw error;
    return data?.[0]?.settings ?? null;
  };
  return assembleBackup({ district, settings: await settingsOf("district_settings"), adminSettings: await settingsOf("district_admin_settings"), ...tables });
}

export function backupCard({ supabase, district, sample = false }) {
  const status = el("p", { className: "muted small", role: "status" });
  const button = el("button", { type: "button", className: "secondary", disabled: sample, onClick: async () => {
    button.disabled = true;
    try {
      const backup = await makeBackup(supabase, district, (text) => { status.textContent = text; });
      const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
      const day = new Date().toISOString().slice(0, 10);
      const link = el("a", { href: URL.createObjectURL(blob), download: `${district.name} Backup ${day}.json` });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      status.textContent = `Downloaded: ${plural(backup.observations.length, "observation")}, ${plural(backup.ttess.length, "T-TESS evaluation")}, ${plural(backup.cycles.length, "feedback cycle")}, the roster, tiers, lists, and settings.`;
    } catch (error) {
      status.textContent = `Couldn't make the backup: ${error.message ?? error}`;
    }
    button.disabled = sample;
  } }, "Download District Backup…");
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Backup"),
      info("One file with everything in the district: observations (with notes you can read), T-TESS evaluations, feedback cycles, the roster, tiers, lists, settings, and Match Columns choices. Keep it somewhere safe; it holds private staff data. In the app, Data Imports › More › Restore from Backup… reads it, replacing that district's data.")),
    el("p", { className: "muted" }, sample
      ? "In your district, this downloads everything in it as one file, which the app can restore. (The sample has nothing to back up.)"
      : "Everything in the district as one file. The app's Restore from Backup… reads it."),
    el("div", { className: "settings-add" }, button), status);
}

// MARK: Delete Data

/// The app's Delete Data choices (DataDeletion), each with what it deletes.
const deletions = [
  { key: "observations", button: "Delete All Observations…", question: "Delete all observations?",
    message: "Every observation, including Removed Observations and drafts, is deleted for everyone, with their feedback cycles and notes. Devices delete theirs at their next sync. Lookups and the calendar are kept." },
  { key: "ttess", button: "Delete All T-TESS Evaluations…", question: "Delete all T-TESS evaluations?",
    message: "Every T-TESS evaluation is deleted for everyone. Observations are kept." },
  // Only where the district uploads them; ones made from observations go with their observations.
  { key: "cycles", button: "Delete All Feedback Cycles…", question: "Delete all feedback cycles?", onlyFor: uploadsCycles,
    message: "Every uploaded feedback cycle, from every school year, is deleted for everyone. Observations are kept. Upload the sheet again to bring its cycles back, or use Put Back All in Activity." },
  { key: "tiers", button: "Delete All Teacher Tiers…", question: "Delete all teacher tiers?",
    message: "Every teacher's tier history is deleted. Teachers show as No Tier until you upload the tier file again." },
  { key: "newTeachers", button: "Delete New Teacher List…", question: "Delete the new teacher list?",
    message: "New vs. Experienced shows every teacher as Unknown until you upload the new teacher file again." },
  { key: "tia", button: "Delete TIA Designations…", question: "Delete the TIA designations?",
    message: "TIA filters are hidden and the TIA charts show every teacher as Unknown until you upload the TIA file again." },
  { key: "doi", button: "Delete DOI Teacher List…", question: "Delete the DOI teacher list?",
    message: "DOI filters are hidden and the DOI charts show every teacher as Unknown until you upload the DOI file again." },
  { key: "roster", button: "Delete Teacher Roster…", question: "Delete the teacher roster?",
    message: "Coverage goes back to counting only teachers who've been observed, until you upload a roster again." },
  { key: "calendar", button: "Clear School Calendar…", question: "Clear the school calendar?",
    message: "Clears the first day of school and the holidays and breaks. Check the box to clear the Performance Management Routines too." },
];

/// Deletes one kind of data for the whole district.
async function deleteData(supabase, district, key, { includingRoutines = false } = {}) {
  const now = new Date();
  const stamp = now.toISOString();
  const check = ({ error }) => { if (error) throw error; };
  // Settings change key by key, read fresh first (never the whole row).
  const settings = async () => {
    const { data, error } = await supabase.from("district_settings").select("settings").eq("district_id", district.id);
    if (error) throw error;
    return data?.[0]?.settings ?? {};
  };
  const save = async (set, remove = []) => check(await supabase.rpc("save_district_settings", { p_district: district.id, p_set: set, p_remove: remove, p_admin: false }));
  const cleared = async (kind) => {
    const current = await settings();
    await save({ clearedAt: { ...(current.clearedAt ?? {}), [kind]: Math.floor(now.getTime() / 1000) } });
  };
  const list = async (name, uploaded) => {
    check(await supabase.rpc("replace_teacher_rows", { p_district: district.id, p_kind: name === "roster" || name === "tiers" ? name : "list", p_rows: [], p_list: name === "roster" || name === "tiers" ? null : name }));
    if (uploaded) {
      const current = await settings();
      const lists = (current.uploadedLists ?? []).filter((l) => l !== uploaded);
      await save(lists.length ? { uploadedLists: lists } : {}, lists.length ? [] : ["uploadedLists"]);
    }
  };
  switch (key) {
    case "observations":
      // The database removes each observation's feedback cycle with it.
      check(await supabase.from("observations").update({ deleted_at: stamp }).eq("district_id", district.id).is("deleted_at", null));
      check(await supabase.from("private_notes").update({ deleted_at: stamp }).eq("district_id", district.id).eq("target_kind", "observation").is("deleted_at", null));
      await cleared("observations");
      break;
    case "ttess":
      check(await supabase.from("ttess_evaluations").update({ deleted_at: stamp }).eq("district_id", district.id).is("deleted_at", null));
      await cleared("ttess");
      break;
    case "cycles": check(await supabase.rpc("delete_uploaded_cycles", { p_district: district.id })); break;
    case "tiers": await list("tiers"); break;
    case "roster": await list("roster"); break;
    case "newTeachers": await list("new_teacher", "newTeachers"); break;
    case "tia": await list("tia", "tia"); break;
    case "doi": await list("doi", "doi"); break;
    case "calendar":
      await save({ holidays: [], ...(includingRoutines ? { routines: [] } : {}) }, ["schoolYearStart", ...(includingRoutines ? ["routineZeroEnd"] : [])]);
      break;
  }
}

export function deleteDataCard({ supabase, district, data, changed, sample = false }) {
  const settings = data.settings;
  const isEmpty = {
    observations: () => !data.observations.length && !(data.drafts?.length),
    ttess: () => !data.ttess.length,
    cycles: () => !data.cycles.length,
    tiers: () => !Object.keys(settings.tierHistory ?? {}).length,
    newTeachers: () => !settings.uploadedLists?.has?.("newTeachers"),
    tia: () => !settings.uploadedLists?.has?.("tia"),
    doi: () => !settings.uploadedLists?.has?.("doi"),
    roster: () => !(settings.roster?.length),
    calendar: () => false,
  };
  const status = el("p", { className: "muted small", role: "status" });
  const ask = (deletion) => {
    const routines = el("input", { type: "checkbox" });
    const dialog = el("dialog", { className: "observation-sheet grouped", "aria-label": deletion.question });
    const close = () => { dialog.close(); dialog.remove(); };
    const confirmButton = el("button", { type: "button", className: "secondary destructive", onClick: async () => {
      confirmButton.disabled = true;
      note.textContent = "Deleting…";
      try {
        await deleteData(supabase, district, deletion.key, { includingRoutines: routines.checked });
        close();
        status.textContent = sample ? "Deleted in this browser (Reset Sample Data brings it back)." : "Deleted for everyone in the district.";
        await changed();
      } catch (error) {
        note.textContent = `Couldn't delete: ${error.message ?? error}`;
        confirmButton.disabled = false;
      }
    } }, deletion.key === "calendar" ? "Clear" : "Delete");
    const note = el("p", { className: "muted small", role: "status" });
    dialog.append(
      el("header", { className: "sheet-header" }, el("button", { type: "button", className: "secondary", onClick: close }, "Cancel"), el("h3", {}, deletion.question), confirmButton),
      el("div", { className: "observation-body" },
        el("p", {}, deletion.message),
        deletion.key === "calendar" ? el("label", { className: "check" }, routines, " Clear the Performance Management Routines too") : null,
        el("p", { className: "muted small" }, sample ? "In the sample, this changes only this browser." : `This deletes it for everyone in ${district.name}, on every device and the website. Upload the files again to bring it back.`),
        note));
    dialog.addEventListener("cancel", close);
    document.body.append(dialog);
    dialog.showModal();
  };
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Delete Data"),
      info("Each deletes that data for everyone in the district: on the website, and in the app at each device's next sync. Upload the files again to bring it back.")),
    el("div", { className: "delete-buttons" }, deletions.filter((d) => !d.onlyFor || d.onlyFor(district)).map((deletion) =>
      el("button", { type: "button", className: "secondary destructive", disabled: isEmpty[deletion.key](), onClick: () => ask(deletion) }, deletion.button))),
    status);
}
