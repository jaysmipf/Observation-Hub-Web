// Data Imports › Observation Exports (district admins and super admins): the files the app's Data
// Imports takes for observations and T-TESS, uploaded on the website: the observation system's
// exports (one per form), Google Form walkthrough exports, and T-TESS Observation exports. Files are
// read in the browser (exportreader.js, checked against the app's importers), corrected like the
// app (action-step names, campus names), checked first (what the upload would remove, whether that
// needs confirming, whether a T-TESS export looks filtered), then saved in batches of 500 and
// finished (migration 0024). Rows carry the app's row IDs and shape (RemoteRows).

import { el, displayDate, info, table } from "./ui.js";
import { fileRows } from "./userlist.js";
import { rowID } from "./entryform.js";
import { displayName } from "./names.js";
import {
  isStandardExport, readStandardExport, isWalkthroughForm, readWalkthroughForm, isTTESSExport, readTTESSExport, isRetiredTTESSForm,
  correctObservation, campusMatcher,
} from "./exportreader.js";
import {
  matchFor, readMapped, matchColumnsSheet, savedMappings, storeMapping, addReports, reportNotes, headingRow, isMappedProcess, shortLabel,
} from "./columnmapping.js";

const batchSize = 500;
const pad = (n) => String(n).padStart(2, "0");
const isoDay = (seconds) => { if (seconds == null) return null; const d = new Date(seconds * 1000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const walkthroughProcess = "Walkthrough Form";
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

export function observationExportsCard({ supabase, district, data, changed }) {
  const preview = el("div");
  const input = el("input", { type: "file", multiple: true, accept: ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hidden: true });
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

  async function prepare(files, { edit = null } = {}) {
    const observations = [], evaluations = [], counts = [];
    const campuses = (await supabase.from("campuses").select("id, name, tea_number, included").eq("district_id", district.id)).data ?? [];
    let mappings = null, mappedReport = null;
    for (const file of files) {
      const rows = await fileRows(file);
      if (isRetiredTTESSForm(rows)) throw new Error(`${file.name} is the old T-TESS walkthrough form, which isn't imported anymore. Export the T-TESS Observation form instead.`);
      if (isTTESSExport(rows)) {
        const read = readTTESSExport(rows);
        counts.push({ file: file.name, kind: "T-TESS", count: read.length });
        evaluations.push(...read);
      } else if (isWalkthroughForm(rows)) {
        const read = await readWalkthroughForm(rows);
        counts.push({ file: file.name, kind: "Walkthrough form", count: read.length });
        observations.push(...read);
      } else if (isStandardExport(rows) && !edit) {
        const read = readStandardExport(rows, file.name);
        counts.push({ file: file.name, kind: "Observation export", count: read.length });
        observations.push(...read);
      } else {
        // Another district's layout: its saved match, else Match Columns (saved for next time).
        if (headingRow(rows) == null) throw new Error(`${file.name} has no row of column headings, so it can't be read.`);
        mappings ??= await savedMappings(supabase, district);
        let mapping = edit ?? matchFor(mappings, rows);
        if (!mapping || edit) {
          preview.replaceChildren(el("p", { className: "muted" }, `Matching ${file.name}'s columns…`));
          mapping = await matchColumnsSheet({
            rows, fileName: file.name, mapping: edit, districtName: district.name ?? "", roster: data.settings.roster ?? [],
            campusNames: campuses.filter((c) => c.included !== false).map((c) => c.name).sort(),
          });
          if (!mapping) { preview.replaceChildren(); return; }
          await storeMapping(supabase, district, { save: mapping });
          mappings = [...mappings.filter((m) => m.id !== mapping.id && m.name !== mapping.name), mapping];
          refreshSaved();
        }
        const read = await readMapped(rows, mapping, { fileName: file.name, districtName: district.name ?? "", roster: data.settings.roster ?? [] });
        mappedReport = addReports(mappedReport, read.report);
        counts.push({ file: file.name, kind: `Matched Columns: ${mapping.name}`, count: read.observations.length });
        observations.push(...read.observations);
      }
    }
    // A district's observations come from one kind of file (the app's ImportError.differentFormat).
    const existing = data.observations.find((o) => !o.entry && o.raw);
    const incomingWalkthrough = observations[0]?.processName === walkthroughProcess;
    if (observations.length && observations.some((o) => (o.processName === walkthroughProcess) !== incomingWalkthrough)) {
      throw new Error("Upload walkthrough forms and observation system exports separately; a district uses one kind.");
    }
    if (observations.length && existing && (existing.raw.processName === walkthroughProcess) !== incomingWalkthrough) {
      throw new Error(incomingWalkthrough
        ? "This district's observations come from observation system exports, so a walkthrough form export can't be added to it."
        : "This district's observations come from Google Form walkthroughs, so observation system exports can't be added to it.");
    }

    const raw = data.settings.copies?.[0] ?? {};
    const campus = campuses.length ? campusMatcher(campuses, raw.campusMatches ?? {}) : null;
    const campusIDs = new Map(campuses.map((c) => [c.name, c.id]));
    const stepMatches = raw.categoryMap?.stepMatches ?? {};

    // Observations: corrected, then the rows the app would send.
    const byID = new Map();
    for (const o of observations) byID.set(o.id, correctObservation(o, { stepMatches, campus }));
    const records = [...byID.values()];
    const observationRows = await Promise.all(records.map(async (o) => ({
      id: await rowID("observation", district.id, o.id), external_id: o.id, campus_id: campusIDs.get(o.school) ?? null,
      teacher_employee_id: o.employeeID, observed_on: isoDay(o.date), released: !/^not viewable/i.test(o.documentStatus ?? ""),
      feedback_to_teacher: o.notes, payload: { ...o, notes: "" },
    })));
    // Walkthrough forms and matched files are each a whole data set; exports are full copies of their forms.
    const isWholeFile = (o) => o.processName === walkthroughProcess || isMappedProcess(o.processName);
    const wholeFiles = [...new Set(records.filter(isWholeFile).map((o) => o.processName))];
    const forms = [...new Set(records.filter((o) => !isWholeFile(o)).map((o) => o.form))].filter((f) => f !== "Other");
    const observationScope = { p_district: district.id, p_ids: records.map((o) => o.id), p_whole_files: wholeFiles, p_forms: forms };

    // T-TESS: campus names corrected the same way.
    const ttessByID = new Map();
    for (const e of evaluations) ttessByID.set(e.details.id, { ...e, details: correctObservation(e.details, { campus }) });
    const ttess = [...ttessByID.values()];
    const ttessRows = await Promise.all(ttess.map(async (e) => ({
      id: await rowID("ttess", district.id, e.details.id), external_id: e.details.id, campus_id: campusIDs.get(e.details.school) ?? null,
      teacher_employee_id: e.details.employeeID, observed_on: isoDay(e.details.date), released: !/^not viewable/i.test(e.details.documentStatus ?? ""),
      payload: e,
    })));

    // What the uploads would remove (nothing changes yet).
    const check = records.length ? await supabase.rpc("finish_observation_upload", { ...observationScope, p_dry_run: true, p_confirm: false }) : { data: null };
    if (check.error) throw check.error;
    const ttessCheck = ttess.length ? await supabase.rpc("finish_ttess_upload", { p_district: district.id, p_ids: ttess.map((e) => e.details.id), p_dry_run: true }) : { data: null };
    if (ttessCheck.error) throw ttessCheck.error;
    if (ttessCheck.data?.refused) {
      throw new Error(`The T-TESS export leaves out ${ttessCheck.data.missing} of the district's ${ttessCheck.data.active} evaluations, so it was probably filtered (by date, for example). Export every T-TESS evaluation and upload again; nothing was changed.`);
    }
    show({ counts, records, observationRows, observationScope, check: check.data, ttess, ttessRows, ttessCheck: ttessCheck.data, mappedReport });
  }

  function show({ counts, records, observationRows, observationScope, check, ttess, ttessRows, ttessCheck, mappedReport }) {
    const byForm = new Map();
    for (const o of records) byForm.set(o.form, (byForm.get(o.form) ?? 0) + 1);
    const missing = check?.missing ?? 0;
    const confirm = el("input", { type: "checkbox", "aria-label": "Remove them" });
    const lines = [];
    if (records.length) {
      lines.push(el("p", {}, el("strong", {}, plural(records.length, "observation")),
        records[0].processName === walkthroughProcess ? " from walkthrough forms." : `: ${[...byForm].map(([form, n]) => `${n.toLocaleString()} ${form}`).join(", ")}.`));
      for (const note of mappedReport ? reportNotes(mappedReport) : []) lines.push(el("p", { className: "warning-text" }, note));
      lines.push(missing === 0 ? el("p", { className: "muted" }, "No observations would be removed.")
        : check.needsReview
          ? el("div", { className: "callout warning" },
            el("p", {}, el("strong", {}, `${missing.toLocaleString()} observations of these forms aren't in the upload`),
              ` (${Object.entries(check.byForm ?? {}).map(([form, n]) => `${n} ${form}`).join(", ")}). That's a lot, so the export may have been filtered (by date, for example).`),
            el("label", { className: "check" }, confirm, " Remove them anyway (they're kept under Removed Observations, where they can be restored)"))
          : el("p", { className: "muted" }, `${plural(missing, "observation")} of these forms ${missing === 1 ? "isn't" : "aren't"} in the upload and will be removed (each export is a full copy).`));
    }
    if (ttess.length) {
      lines.push(el("p", {}, el("strong", {}, plural(ttess.length, "T-TESS evaluation")),
        ttessCheck?.missing ? `. ${plural(ttessCheck.missing, "evaluation")} not in the export will be removed.` : ". None would be removed."));
    }
    const status = el("p", { className: "muted", role: "status" });
    const progress = el("progress", { max: observationRows.length + ttessRows.length, value: 0, hidden: true });
    const send = async (fn, rows, totals, label) => {
      for (let start = 0; start < rows.length; start += batchSize) {
        status.textContent = `Saving ${label} ${Math.min(start + batchSize, rows.length).toLocaleString()} of ${rows.length.toLocaleString()}…`;
        const { data: result, error } = await supabase.rpc(fn, { p_district: district.id, p_rows: rows.slice(start, start + batchSize) });
        if (error) throw error;
        for (const key of ["added", "updated", "restored"]) totals[key] += result?.[key] ?? 0;
        progress.value += Math.min(batchSize, rows.length - start);
      }
    };
    const upload = el("button", { type: "button", onClick: async () => {
      upload.disabled = true;
      progress.hidden = false;
      const done = [];
      try {
        if (observationRows.length) {
          const totals = { added: 0, updated: 0, restored: 0 };
          await send("merge_observation_upload", observationRows, totals, "observations");
          const { data: finished, error } = await supabase.rpc("finish_observation_upload", { ...observationScope, p_dry_run: false, p_confirm: confirm.checked });
          if (error) throw error;
          const kept = finished?.needsReview && !confirm.checked ? ` (${finished.missing} missing ones kept, not confirmed)` : "";
          done.push(`Observations: ${totals.added} added, ${totals.updated} updated, ${totals.restored} restored, ${finished?.removed ?? 0} removed${kept}.`);
        }
        if (ttessRows.length) {
          const totals = { added: 0, updated: 0, restored: 0 };
          await send("merge_ttess_upload", ttessRows, totals, "T-TESS evaluations");
          const { data: finished, error } = await supabase.rpc("finish_ttess_upload", { p_district: district.id, p_ids: ttessRows.map((r) => r.external_id), p_dry_run: false });
          if (error) throw error;
          done.push(`T-TESS: ${totals.added} added, ${totals.updated} updated, ${totals.restored} restored, ${finished?.removed ?? 0} removed.`);
        }
        status.textContent = `Done. ${done.join(" ")}`;
        alert(status.textContent);
        await changed();
      } catch (error) {
        status.textContent = `Couldn't finish: ${error.message ?? error}. What was saved stays; upload the files again to finish.`;
        upload.disabled = false;
      }
    } }, "Upload");
    preview.replaceChildren(
      table([{ title: "File" }, { title: "Kind" }, { title: "Rows", numeric: true }], counts.map((c) => ({ cells: [c.file, c.kind, c.count.toLocaleString()] })), { limit: null, csv: false }),
      ...lines,
      el("div", { className: "settings-add" }, upload, el("button", { type: "button", className: "secondary", onClick: () => preview.replaceChildren() }, "Cancel")),
      progress, status);
  }

  // Saved matches for other layouts, each with Edit… (choose a file of that kind) and Remove.
  const saved = el("div");
  let editing = null;
  const editInput = el("input", { type: "file", accept: ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hidden: true });
  editInput.addEventListener("change", async () => {
    const file = editInput.files?.[0];
    editInput.value = "";
    if (!file || !editing) return;
    try {
      await prepare([file], { edit: editing });
    } catch (error) {
      preview.replaceChildren(el("p", { className: "error" }, error.message ?? String(error)));
    }
  });
  async function refreshSaved() {
    let list = [];
    try { list = await savedMappings(supabase, district); } catch { list = []; }
    saved.replaceChildren(...(list.length ? [
      el("h4", {}, "Matched Columns"),
      el("p", { className: "muted small" }, "Files in other layouts are read with these saved matches. Edit one by choosing a file of that kind."),
      el("ul", { className: "settings-list" }, list.map((mapping) => el("li", {},
        el("span", {}, mapping.name),
        el("span", { className: "muted small" }, `${Object.keys(mapping.lookFors ?? {}).length} look-fors · campus from ${mapping.campus?.fixed ? (mapping.campus.fixed._0 || "the district's name") : shortLabel(mapping.campus?.column?._0 ?? mapping.campus?.lookup?.column ?? "")}`),
        el("span", {},
          el("button", { type: "button", className: "link", onClick: () => { editing = mapping; editInput.click(); } }, "Edit…"),
          " ",
          el("button", { type: "button", className: "link destructive", onClick: async () => {
            if (!confirm(`Remove the match “${mapping.name}”? Observations already uploaded with it stay; the next file of that kind asks you to match its columns again.`)) return;
            try { await storeMapping(supabase, district, { removeID: mapping.id }); } catch (error) { alert(`Couldn't remove it: ${error.message ?? error}`); }
            refreshSaved();
          } }, "Remove")))))] : []));
  }
  refreshSaved();

  const active = data.observations.length;
  const ttessCount = data.ttess.length;
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Observation and T-TESS Exports"),
      info("The observation system's exports (one per form: Content Agnostic, Comprehension, Foundational Skills, Math), Google Form walkthrough exports, T-TESS Observation exports, and observation files in other layouts (matched once with Match Columns). Each upload is a full copy: new ones are added, changed ones updated, and ones missing from it are removed (a large number waits for you to confirm; a T-TESS export missing more than half is refused). Releases and teachers' views recorded in Observation Hub stay. Several files can be uploaded together.")),
    el("p", { className: "muted" }, [active ? plural(active, "observation") : "No observations yet", ttessCount ? plural(ttessCount, "T-TESS evaluation") : null].filter(Boolean).join(" · ")),
    el("div", { className: "settings-add" }, input, editInput, el("button", { type: "button", className: "secondary", onClick: () => input.click() }, "Upload Files…")),
    preview, saved);
}

// MARK: Removed Observations

/// Observations and T-TESS evaluations an upload removed (the export no longer had them), as the
/// app's Data Imports › More › Removed Observations: Restore puts one back; Delete Permanently
/// deletes it from Observation Hub (a later upload that includes it brings it back).
export function removedCard({ supabase, district, changed }) {
  const host = el("div", {}, el("p", { className: "muted" }, "Loading…"));
  const load = async (table) => {
    const found = [];
    for (let from = 0; ; from += 1000) {
      const { data: rows, error } = await supabase.from(table).select("id, external_id, removed_on, payload, deleted_at")
        .eq("district_id", district.id).is("deleted_at", null).order("id").range(from, from + 999);
      if (error) throw error;
      found.push(...(rows ?? []).filter((r) => r.removed_on));
      if (!rows || rows.length < 1000) break;
    }
    return found;
  };
  const describe = (row, ttess) => {
    const o = ttess ? row.payload?.details ?? {} : row.payload ?? {};
    // Names as the rest of the site shows them (capitalization fixed, Name Corrections applied).
    const name = displayName([o.staffLastName, o.staffFirstName].filter(Boolean).join(", ")) || "–";
    const date = o.date ? displayDate(new Date(o.date * 1000)) : "–";
    return { name, date, observer: displayName([o.evaluatorLastName, o.evaluatorFirstName].filter(Boolean).join(", ")) || "–", form: ttess ? "T-TESS" : o.form ?? "", removed: new Date(row.removed_on).toLocaleDateString() };
  };
  const restore = async (table, row, ttess) => {
    const payload = structuredClone(row.payload ?? {});
    if (ttess) delete payload.details?.removedOn; else delete payload.removedOn;
    return (await supabase.from(table).update({ removed_on: null, payload }).eq("id", row.id)).error;
  };
  const remove = async (table, row) => (await supabase.from(table).update({ deleted_at: new Date().toISOString() }).eq("id", row.id)).error;

  Promise.all([load("observations"), load("ttess_evaluations")]).then(([observations, evaluations]) => {
    const all = [...observations.map((row) => ({ row, table: "observations", ttess: false })), ...evaluations.map((row) => ({ row, table: "ttess_evaluations", ttess: true }))];
    if (!all.length) { host.replaceChildren(el("p", { className: "muted" }, "None. Observations an upload leaves out are listed here, where they can be restored.")); return; }
    const act = async (item, kind) => {
      if (kind === "delete" && !confirm("Delete it permanently? It's deleted from Observation Hub for everyone. A later upload that includes it brings it back.")) return;
      const error = kind === "delete" ? await remove(item.table, item.row) : await restore(item.table, item.row, item.ttess);
      if (error) { alert(`Couldn't ${kind === "delete" ? "delete" : "restore"} it: ${error.message}`); return; }
      await changed();
    };
    host.replaceChildren(table(
      [{ title: "Teacher" }, { title: "Date" }, { title: "Observer" }, { title: "Form" }, { title: "Removed" }, { title: "" }],
      all.map((item) => {
        const d = describe(item.row, item.ttess);
        return { cells: [d.name, d.date, d.observer, d.form, d.removed, el("span", { className: "row-actions" },
          el("button", { type: "button", className: "link", onClick: () => act(item, "restore") }, "Restore"),
          el("button", { type: "button", className: "link destructive", onClick: () => act(item, "delete") }, "Delete Permanently"))],
          sort: [d.name, item.row.payload?.date ?? item.row.payload?.details?.date ?? 0, d.observer, d.form, item.row.removed_on, ""] };
      }), { csv: false }));
  }).catch((error) => host.replaceChildren(el("p", { className: "error" }, `Couldn't load them: ${error.message ?? error}`)));

  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Removed Observations"),
      info("Observations and T-TESS evaluations that a later upload no longer included (deleted in the observation system). They're left out everywhere. Restore one to count it again, or delete it permanently.")),
    host);
}
