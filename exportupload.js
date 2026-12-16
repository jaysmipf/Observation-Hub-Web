// Data Imports › Observation Exports (district admins and super admins): the observation system's
// exports uploaded on the website, as the app's Data Imports does. Files are read in the browser
// (exportreader.js), corrected like the app (action-step names, campus names), checked first
// (`finish_observation_upload` dry run: what the upload would remove, and whether that needs
// confirming), then saved in batches of 500 (`merge_observation_upload`) and finished (removing what
// a full export left out). Rows carry the app's row IDs and shape (RemoteRows), so the app and the
// website treat them as their own.

import { el, info, table } from "./ui.js";
import { fileRows } from "./userlist.js";
import { rowID } from "./entryform.js";
import { isStandardExport, readStandardExport, correctObservation, campusMatcher } from "./exportreader.js";

const batchSize = 500;
const pad = (n) => String(n).padStart(2, "0");
const isoDay = (seconds) => { if (seconds == null) return null; const d = new Date(seconds * 1000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/// The app's ImportError.differentFormat: a district's observations come from one kind of file.
const isWalkthroughForm = (o) => o.processName === "Walkthrough Form";

export function observationExportsCard({ supabase, district, data, changed }) {
  const preview = el("div");
  const input = el("input", { type: "file", multiple: true, accept: ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hidden: true });
  const active = data.observations.length;
  input.addEventListener("change", async () => {
    const files = [...(input.files ?? [])];
    input.value = "";
    if (!files.length) return;
    preview.replaceChildren(el("p", { className: "muted" }, `Reading ${files.length === 1 ? files[0].name : `${files.length} files`}…`));
    try {
      await prepare(files);
    } catch (error) {
      preview.replaceChildren(el("p", { className: "error" }, error.message ?? String(error)));
    }
  });

  async function prepare(files) {
    // Read every file; only the standard export so far (T-TESS, Google Form walkthroughs, and other
    // layouts are still uploaded in the app).
    const observations = [];
    const counts = [];
    for (const file of files) {
      const rows = await fileRows(file);
      if (!isStandardExport(rows)) {
        throw new Error(`${file.name} isn't an observation system export (no "Evaluation ID" column). T-TESS exports, Google Form walkthroughs, and other layouts are uploaded in the app for now.`);
      }
      const read = readStandardExport(rows, file.name);
      counts.push({ file: file.name, count: read.length });
      observations.push(...read);
    }
    // One kind of file per district (the app refuses mixing walkthrough-form and export districts).
    const existing = data.observations.find((o) => !o.entry && o.raw);
    if (existing && isWalkthroughForm(existing.raw) !== isWalkthroughForm(observations[0] ?? {})) {
      throw new Error("This district's observations come from Google Form walkthroughs, so observation system exports can't be added to it.");
    }
    // The app's corrections, then the rows it would send.
    const raw = data.settings.copies?.[0] ?? {};
    const campuses = (await supabase.from("campuses").select("id, name, tea_number").eq("district_id", district.id)).data ?? [];
    const campus = campuses.length ? campusMatcher(campuses, raw.campusMatches ?? {}) : null;
    const campusIDs = new Map(campuses.map((c) => [c.name, c.id]));
    const byID = new Map();
    for (const o of observations) byID.set(o.id, correctObservation(o, { stepMatches: raw.categoryMap?.stepMatches ?? {}, campus }));
    const records = [...byID.values()];
    const rows = await Promise.all(records.map(async (o) => ({
      id: await rowID("observation", district.id, o.id), external_id: o.id, campus_id: campusIDs.get(o.school) ?? null,
      teacher_employee_id: o.employeeID, observed_on: isoDay(o.date), released: !/^not viewable/i.test(o.documentStatus ?? ""),
      feedback_to_teacher: o.notes, payload: { ...o, notes: "" },
    })));
    const ids = records.map((o) => o.id);
    const forms = [...new Set(records.map((o) => o.form))].filter((f) => f !== "Other");
    const scope = { p_district: district.id, p_ids: ids, p_whole_files: [], p_forms: forms };
    const check = await supabase.rpc("finish_observation_upload", { ...scope, p_dry_run: true, p_confirm: false });
    if (check.error) throw check.error;
    show({ rows, counts, records, scope, check: check.data ?? {} });
  }

  function show({ rows, counts, records, scope, check }) {
    const byForm = new Map();
    for (const o of records) byForm.set(o.form, (byForm.get(o.form) ?? 0) + 1);
    const missing = check.missing ?? 0;
    const confirm = el("input", { type: "checkbox", "aria-label": "Remove them" });
    const removal = missing === 0 ? el("p", { className: "muted" }, "Nothing would be removed: every observation of these forms is in the upload.")
      : check.needsReview
        ? el("div", { className: "callout warning" },
          el("p", {}, el("strong", {}, `${missing.toLocaleString()} observations of these forms aren't in the upload`),
            ` (${Object.entries(check.byForm ?? {}).map(([form, n]) => `${n} ${form}`).join(", ")}). That's a lot, so the export may have been filtered (by date, for example).`),
          el("label", { className: "check" }, confirm, " Remove them anyway (they're listed under Removed Observations in the app, where they can be restored)"))
        : el("p", { className: "muted" }, `${missing.toLocaleString()} observation${missing === 1 ? "" : "s"} of these forms ${missing === 1 ? "isn't" : "aren't"} in the upload and will be removed (each export is a full copy).`);
    const status = el("p", { className: "muted", role: "status" });
    const progress = el("progress", { max: rows.length, value: 0, hidden: true });
    const upload = el("button", { type: "button", onClick: async () => {
      upload.disabled = true;
      progress.hidden = false;
      const totals = { added: 0, updated: 0, restored: 0, removed: 0 };
      try {
        for (let start = 0; start < rows.length; start += batchSize) {
          status.textContent = `Saving ${Math.min(start + batchSize, rows.length).toLocaleString()} of ${rows.length.toLocaleString()}…`;
          const { data: result, error } = await supabase.rpc("merge_observation_upload", { p_district: scope.p_district, p_rows: rows.slice(start, start + batchSize) });
          if (error) throw error;
          for (const key of ["added", "updated", "restored"]) totals[key] += result?.[key] ?? 0;
          progress.value = Math.min(start + batchSize, rows.length);
        }
        const { data: finished, error } = await supabase.rpc("finish_observation_upload", { ...scope, p_dry_run: false, p_confirm: confirm.checked });
        if (error) throw error;
        totals.removed = finished?.removed ?? 0;
        const kept = finished?.needsReview && !confirm.checked ? ` ${finished.missing} missing observations were kept (not confirmed).` : "";
        status.textContent = `Done: ${totals.added} added, ${totals.updated} updated, ${totals.restored} restored, ${totals.removed} removed.${kept}`;
        await changed();
      } catch (error) {
        status.textContent = `Couldn't finish: ${error.message ?? error}. What was saved stays; upload the files again to finish.`;
        upload.disabled = false;
      }
    } }, "Upload Observations");
    preview.replaceChildren(
      table([{ title: "File" }, { title: "Observations", numeric: true }], counts.map((c) => ({ cells: [c.file, c.count.toLocaleString()] })), { limit: null, csv: false }),
      el("p", {}, el("strong", {}, `${records.length.toLocaleString()} observations`), `: ${[...byForm].map(([form, n]) => `${n.toLocaleString()} ${form}`).join(", ")}.`),
      removal,
      el("div", { className: "settings-add" }, upload, el("button", { type: "button", className: "secondary", onClick: () => preview.replaceChildren() }, "Cancel")),
      progress, status);
  }

  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Observation Exports"),
      info("The observation system's exports, one per form (Content Agnostic, Comprehension, Foundational Skills, Math). Each upload is a full copy of its form: new observations are added, changed ones updated, and ones of that form missing from it are removed (a large number waits for you to confirm). Releases and teachers' views recorded in Observation Hub stay. Several files can be uploaded together.")),
    el("p", { className: "muted" }, active ? `${active.toLocaleString()} observations in the district` : "No observations uploaded yet"),
    el("div", { className: "settings-add" }, input, el("button", { type: "button", className: "secondary", onClick: () => input.click() }, "Upload Files…")),
    preview);
}
