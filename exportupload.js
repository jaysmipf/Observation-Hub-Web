// Data Imports › Observation Exports (district admins and super admins): the files the app's Data
// Imports takes for observations and T-TESS, uploaded on the website: the observation system's
// exports (one per form), Google Form walkthrough exports, and T-TESS Observation exports. Files are
// read in the browser (exportreader.js, checked against the app's importers), corrected like the
// app (action-step names, campus names), checked first (what the upload would remove, whether that
// needs confirming, whether a T-TESS export looks filtered), then saved in batches of 500 and
// finished (migration 0024). Rows carry the app's row IDs and shape (RemoteRows). Each upload is
// recorded and its changes tagged (0032: start_upload, upload_merge, upload_finish, end_upload), so
// the Upload History card lists it and can undo it, as the app's Data Imports › Upload History does.

import { el, displayDate, info, table, badge } from "./ui.js";
import { fileRows } from "./userlist.js";
import { rowID } from "./entryform.js";
import { displayName, firstLast } from "./names.js";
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
    // This upload's record: every change it makes is tagged with it, so it can be undone.
    const uploadID = crypto.randomUUID();
    const send = async (kind, rows, totals, label) => {
      for (let start = 0; start < rows.length; start += batchSize) {
        status.textContent = `Saving ${label} ${Math.min(start + batchSize, rows.length).toLocaleString()} of ${rows.length.toLocaleString()}…`;
        const { data: result, error } = await supabase.rpc("upload_merge", { p_upload: uploadID, p_district: district.id, p_kind: kind, p_rows: rows.slice(start, start + batchSize) });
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
        const started = await supabase.rpc("start_upload", { p_district: district.id, p_upload: uploadID, p_files: Object.fromEntries(counts.map((c) => [c.file, c.count])) });
        if (started.error) throw started.error;
        if (observationRows.length) {
          const totals = { added: 0, updated: 0, restored: 0 };
          await send("observations", observationRows, totals, "observations");
          const { p_district, p_ids, p_whole_files, p_forms } = observationScope;
          const { data: finished, error } = await supabase.rpc("upload_finish", { p_upload: uploadID, p_district, p_kind: "observations", p_ids, p_whole_files, p_forms, p_confirm: confirm.checked });
          if (error) throw error;
          const kept = finished?.needsReview && !confirm.checked ? ` (${finished.missing} missing ones kept, not confirmed)` : "";
          done.push(`Observations: ${totals.added} added, ${totals.updated} updated, ${totals.restored} restored, ${finished?.removed ?? 0} removed${kept}.`);
        }
        if (ttessRows.length) {
          const totals = { added: 0, updated: 0, restored: 0 };
          await send("ttess", ttessRows, totals, "T-TESS evaluations");
          const { data: finished, error } = await supabase.rpc("upload_finish", { p_upload: uploadID, p_district: district.id, p_kind: "ttess", p_ids: ttessRows.map((r) => r.external_id) });
          if (error) throw error;
          done.push(`T-TESS: ${totals.added} added, ${totals.updated} updated, ${totals.restored} restored, ${finished?.removed ?? 0} removed.`);
        }
        await supabase.rpc("end_upload", { p_upload: uploadID });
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

// MARK: Upload History

/// "1,200 it added are deleted, 35 it changed go back to how they were, and 4 it removed come back."
/// (the app's UndoResult.description)
export function undoDescription(result) {
  const { deleted = 0, reverted = 0, restored = 0, skipped = 0 } = result ?? {};
  const parts = [];
  if (deleted) parts.push(`${deleted.toLocaleString()} it added ${deleted === 1 ? "is" : "are"} deleted`);
  if (reverted) parts.push(`${reverted.toLocaleString()} it changed ${reverted === 1 ? "goes" : "go"} back to how ${reverted === 1 ? "it was" : "they were"}`);
  if (restored) parts.push(`${restored.toLocaleString()} it removed ${restored === 1 ? "comes" : "come"} back`);
  let text = parts.length ? `${new Intl.ListFormat("en", { type: "conjunction" }).format(parts)}.` : "Nothing it did is left to undo.";
  if (skipped) text += ` ${skipped.toLocaleString()} changed since by someone else ${skipped === 1 ? "is" : "are"} left as ${skipped === 1 ? "it is" : "they are"}.`;
  return text;
}

/// "1,200 new, 35 updated, and 4 removed" (the app's UploadRecord.countsText)
export function uploadCounts(upload) {
  const parts = [`${upload.added.toLocaleString()} new`, `${upload.updated.toLocaleString()} updated`];
  if (upload.removed) parts.push(`${upload.removed.toLocaleString()} removed`);
  if (upload.restored) parts.push(`${upload.restored.toLocaleString()} restored`);
  return new Intl.ListFormat("en", { type: "conjunction" }).format(parts);
}

const when = (stamp) => new Date(stamp).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

/// The district's observation and T-TESS export uploads (from the app and the website), newest
/// first, with Undo Upload (the app's Data Imports › Upload History; 0032).
export function uploadHistoryCard({ supabase, district, changed, sample = false }) {
  const host = el("div", {}, el("p", { className: "muted" }, "Loading…"));
  const status = el("p", { className: "muted", role: "status" });
  const undo = async (upload, button) => {
    button.disabled = true;
    status.textContent = "Checking what undoing it would do…";
    const preview = await supabase.rpc("undo_upload", { p_upload: upload.id, p_dry_run: true });
    if (preview.error) { status.textContent = `Couldn't check that upload: ${preview.error.message}`; button.disabled = false; return; }
    const { deleted = 0, reverted = 0, restored = 0 } = preview.data ?? {};
    if (!deleted && !reverted && !restored) { status.textContent = `Nothing from that upload is left to undo. ${undoDescription(preview.data)}`; button.disabled = false; return; }
    if (!confirm(`Undo the upload of ${when(upload.started_at)}? ${undoDescription(preview.data)} Everyone in the district sees the change.`)) {
      status.textContent = "";
      button.disabled = false;
      return;
    }
    status.textContent = "Undoing…";
    const { data, error } = await supabase.rpc("undo_upload", { p_upload: upload.id, p_dry_run: false });
    if (error) { status.textContent = `The upload couldn't be undone: ${error.message}`; button.disabled = false; return; }
    alert(`Undone. ${undoDescription(data)}`);
    await changed();
  };
  supabase.rpc("upload_history", { p_district: district.id }).then(({ data, error }) => {
    if (error) throw error;
    if (!data?.length) {
      host.replaceChildren(el("p", { className: "muted" }, "No uploads yet. Uploads of observation and T-TESS exports and feedback cycle sheets appear here, from the app and the website."));
      return;
    }
    host.replaceChildren(table(
      [{ title: "Uploaded" }, { title: "By" }, { title: "Files" }, { title: "What It Did" }, { title: "" }],
      data.map((upload) => {
        const files = Object.entries(upload.files ?? {}).map(([name, rows]) => `${name} (${Number(rows).toLocaleString()} rows)`).join(", ");
        const state = upload.undone_at
          ? el("span", {}, badge("Undone"), el("span", { className: "muted small" }, ` ${when(upload.undone_at)}${upload.undone_by_name ? ` by ${firstLast(upload.undone_by_name)}` : ""}. ${undoDescription(upload.undo_result)}`))
          : el("span", {}, upload.finished_at ? null : badge("Didn't Finish"), " ", (() => {
            const button = el("button", { type: "button", className: "link destructive", onClick: () => undo(upload, button) }, "Undo…");
            return sample ? el("span", { className: "muted small" }, "Undo isn't in the sample") : button;
          })());
        return { cells: [when(upload.started_at), upload.person_name ? firstLast(upload.person_name) : "Someone no longer listed", files || "–", `${uploadCounts(upload)}.`, state],
          sort: [upload.started_at, upload.person_name ?? "", files, upload.added, ""] };
      }), { csv: false }));
  }).catch((error) => host.replaceChildren(el("p", { className: "error" }, `Couldn't load the upload history: ${error.message ?? error}`)));

  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Upload History"),
      info("Every upload of observation and T-TESS exports and feedback cycle sheets, newest first, from the app and the website. Undo Upload puts things back as they were before it: what it added is deleted, what it changed goes back to how it was, and what it removed comes back. Anything changed since by someone else is left as it is. Uploads are kept for 400 days.")),
    host, status);
}

// MARK: Recently Deleted

/// Observations and T-TESS evaluations deleted in the last 30 days, grouped by who deleted them and
/// when, with Restore (the app's Data Imports › Recently Deleted; 0034).
export function recentlyDeletedCard({ supabase, district, changed, sample = false }) {
  const host = el("div", {}, el("p", { className: "muted" }, sample ? "Recently Deleted isn't in the sample." : "Loading…"));
  const status = el("p", { className: "muted", role: "status" });
  const countText = (g) => new Intl.ListFormat("en", { type: "conjunction" }).format([
    g.observations ? plural(g.observations, "observation") : null,
    g.evaluations ? `${g.evaluations.toLocaleString()} T-TESS ${g.evaluations === 1 ? "evaluation" : "evaluations"}` : null,
  ].filter(Boolean));
  const restore = async (group, button) => {
    const total = group.observations + group.evaluations;
    if (!confirm(`Restore ${countText(group)}? ${total === 1 ? "It comes" : "They come"} back for everyone in the district, with feedback cycles and private notes.`)) return;
    button.disabled = true;
    status.textContent = "Restoring…";
    // The timestamps go back exactly as they came, so the same rows match.
    const { data, error } = await supabase.rpc("restore_deleted", {
      p_district: district.id, p_from: group.deleted_from, p_to: group.deleted_to, p_actor: group.actor, p_reason: group.reason,
    });
    if (error) { status.textContent = `They couldn't be restored: ${error.message}`; button.disabled = false; return; }
    alert(`Restored ${countText(data ?? {}) || "nothing (it may have come back already)"}.`);
    await changed();
  };
  if (!sample) {
    supabase.rpc("recently_deleted", { p_district: district.id }).then(({ data, error }) => {
      if (error) throw error;
      if (!data?.length) { host.replaceChildren(el("p", { className: "muted" }, "Nothing deleted in the last 30 days.")); return; }
      host.replaceChildren(table(
        [{ title: "Deleted" }, { title: "By" }, { title: "What" }, { title: "Including" }, { title: "" }],
        data.map((group) => {
          const who = group.actor_name ? firstLast(group.actor_name) : group.actor ? "Someone no longer listed" : "Not recorded";
          const names = (group.examples ?? []).map((e) => e.teacher).filter(Boolean).map(displayName);
          const more = group.observations + group.evaluations - names.length;
          const button = el("button", { type: "button", className: "link", onClick: () => restore(group, button) }, "Restore…");
          return { cells: [when(group.deleted_to), String(group.reason ?? "").startsWith("undo:") ? `${who} · Undo Upload` : who, countText(group),
            names.length ? names.join("; ") + (more > 0 ? `; and ${more.toLocaleString()} more` : "") : "–", button],
            sort: [group.deleted_to, who, group.observations + group.evaluations, names[0] ?? "", ""] };
        }), { csv: false }));
    }).catch((error) => host.replaceChildren(el("p", { className: "error" }, `Couldn't load Recently Deleted: ${error.message ?? error}`)));
  }
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Recently Deleted"),
      info("Observations and T-TESS evaluations deleted in the last 30 days, grouped by who deleted them and when: everything one person deleted within a few minutes, such as Delete Data, is one group. Restore brings a group back for everyone, with its feedback cycles and private notes. Observations an upload left out are under Removed Observations instead.")),
    host, status);
}

// MARK: Activity

const activityNouns = {
  observations: ["observation", "observations"], ttess_evaluations: ["T-TESS evaluation", "T-TESS evaluations"],
  feedback_cycles: ["feedback cycle", "feedback cycles"], private_notes: ["private note", "private notes"],
  teachers: ["roster teacher", "roster teachers"], teacher_tiers: ["teacher tier", "teacher tiers"],
  teacher_lists: ["teacher list entry", "teacher list entries"],
};
const activityVerbs = { insert: "added", update: "changed", soft_delete: "deleted", restore: "restored", delete: "removed for good" };

/// "Ada Admin changed 3 teacher tiers in an upload" (the app's ActivityGroup.sentence)
export function activitySentence(group) {
  const who = group.actor_name ? firstLast(group.actor_name) : group.actor ? "Someone no longer listed" : "Observation Hub";
  const settings = group.table_name === "district_settings" || group.table_name === "district_admin_settings";
  const [one, many] = activityNouns[group.table_name] ?? [group.table_name, group.table_name];
  const what = settings ? (group.table_name === "district_admin_settings" ? "admin settings" : "settings")
    : `${group.entries.toLocaleString()} ${group.entries === 1 ? one : many}`;
  const reason = String(group.reason ?? "");
  const why = reason.startsWith("upload:") ? "in an upload" : reason.startsWith("undo:") ? "undoing an upload" : reason === "matching" ? "by matching names"
    : reason === "restore_deleted" ? "from Recently Deleted" : null;
  return [who, activityVerbs[group.action] ?? group.action, what, why].filter(Boolean).join(" ");
}

/// Who changed what, grouped (the app's Data Imports › History › Activity; 0035). A group opens to
/// its changes. Private notes show only that one changed.
export function activityCard({ supabase, district, changed, sample = false }) {
  const host = el("div", {}, el("p", { className: "muted" }, sample ? "Activity isn't in the sample." : "Loading…"));
  const days = el("select", { "aria-label": "Show" },
    [[7, "Last 7 Days"], [30, "Last 30 Days"], [90, "Last 90 Days"], [400, "Last 400 Days"]].map(([n, title]) => el("option", { value: n, selected: n === 30 }, title)));
  // One change back as it was before it (database 0036); asks again when it changed since.
  const putBack = async (entry, button) => {
    const what = entry.description ? `${entry.description}: ` : "";
    let anyway = !!entry.changed_since;
    const question = (later) => `${what}put this back as it was before this change, for everyone in the district?${later ? " It was changed again afterward, so that later change is replaced too." : ""}`;
    if (!confirm(question(anyway))) return;
    button.disabled = true;
    let { data, error } = await supabase.rpc("put_back", { p_entry: entry.id, p_dry_run: false, p_anyway: anyway });
    if (!error && data && !data.done && data.changedSince) {
      if (!confirm(question(true))) { button.disabled = false; return; }
      ({ data, error } = await supabase.rpc("put_back", { p_entry: entry.id, p_dry_run: false, p_anyway: true }));
    }
    if (error) { alert(`It couldn't be put back: ${error.message}`); button.disabled = false; return; }
    alert("Put back.");
    await changed?.();
  };
  // Every change in a group back as it was before it (database 0041–0042), a page of 1,000 at a time.
  const groupParams = (group, extra) => ({
    p_district: district.id, p_from: group.started_at, p_to: group.ended_at, p_actor: group.actor, p_reason: group.reason,
    p_table: group.table_name, p_action: group.action, p_limit: 1000, ...extra,
  });
  const putBackGroup = async (group, button, status) => {
    const { data: preview, error: previewError } = await supabase.rpc("put_back_group", groupParams(group, { p_dry_run: true, p_anyway: false }));
    if (previewError) { status.textContent = ` Couldn't check this group: ${previewError.message}`; return; }
    if (!preview.putBack && !preview.skipped) { status.textContent = " Nothing in this group is left to put back."; return; }
    const changes = (n) => `${n.toLocaleString()} ${n === 1 ? "change" : "changes"}`;
    let anyway = false;
    if (!confirm(`Put back ${changes(preview.putBack)} as they were before this group, for everyone in the district?${preview.skipped ? ` ${changes(preview.skipped)} changed again afterward and will be left as they are.` : ""}${preview.notPossible ? ` ${changes(preview.notPossible)} can't be put back (private notes).` : ""}`)) {
      if (!preview.skipped || !confirm(`Put back all ${changes(preview.putBack + preview.skipped)} instead, replacing the ${changes(preview.skipped)} made afterward too?`)) return;
      anyway = true;
    }
    button.disabled = true;
    let total = 0;
    let skipped = 0;
    try {
      for (;;) {
        const { data: page, error } = await supabase.rpc("put_back_group", groupParams(group, { p_dry_run: false, p_anyway: anyway }));
        if (error) throw error;
        total += page.putBack;
        skipped = page.skipped;
        if (!page.remaining || !page.putBack) break;
        status.textContent = ` Putting back… ${total.toLocaleString()} so far, ${page.remaining.toLocaleString()} to go`;
      }
      alert(`Put back ${changes(total)}.${skipped ? ` ${changes(skipped)} changed again afterward ${skipped === 1 ? "was" : "were"} left as they were.` : ""}`);
      await changed?.();
    } catch (error) {
      status.textContent = ` Putting this group back stopped after ${changes(total)}: ${error.message ?? error}. Choose Put Back All again to finish.`;
      button.disabled = false;
    }
  };
  const entriesFor = async (group, slot, button) => {
    if (slot.childElementCount) { slot.replaceChildren(); button.textContent = "Show Changes"; button.setAttribute("aria-expanded", "false"); return; }
    slot.replaceChildren(el("p", { className: "muted small" }, "Loading…"));
    const { data, error } = await supabase.rpc("activity_entries", {
      p_district: district.id, p_from: group.started_at, p_to: group.ended_at, p_actor: group.actor, p_reason: group.reason,
      p_table: group.table_name, p_action: group.action,
    });
    if (error) { slot.replaceChildren(el("p", { className: "error" }, `Couldn't load the changes: ${error.message}`)); return; }
    button.textContent = "Hide Changes";
    button.setAttribute("aria-expanded", "true");
    slot.replaceChildren(el("ul", { className: "activity-entries" }, (data ?? []).map((entry) =>
      el("li", {}, entry.description || "–",
        entry.fields?.length ? el("span", { className: "muted small" }, ` · ${[...entry.fields].sort().join(", ")}`) : null,
        entry.changed_since ? el("span", { className: "muted small" }, " · Changed again afterward") : null,
        entry.can_put_back ? (() => {
          const put = el("button", { type: "button", className: "link", onClick: () => putBack(entry, put) }, "Put Back…");
          return el("span", {}, " ", put);
        })() : null))),
      ...(group.entries > 500 ? [el("p", { className: "muted small" }, `The first 500 of ${group.entries.toLocaleString()} changes.`)] : []));
  };
  const load = () => {
    if (sample) return;
    host.replaceChildren(el("p", { className: "muted" }, "Loading…"));
    supabase.rpc("activity", { p_district: district.id, p_days: Number(days.value) }).then(({ data, error }) => {
      if (error) throw error;
      if (!data?.length) { host.replaceChildren(el("p", { className: "muted" }, "No changes in these days.")); return; }
      host.replaceChildren(el("ul", { className: "activity-list" }, data.map((group) => {
        const slot = el("div");
        const button = el("button", { type: "button", className: "link", "aria-expanded": "false", onClick: () => entriesFor(group, slot, button) }, "Show Changes");
        const all = el("button", { type: "button", className: "link", onClick: () => putBackGroup(group, all, groupStatus) }, "Put Back All…");
        const groupStatus = el("span", { className: "muted small", role: "status" });
        const settings = group.table_name === "district_settings" || group.table_name === "district_admin_settings";
        return el("li", {},
          el("div", {}, el("strong", {}, activitySentence(group)), el("span", { className: "muted small" }, ` · ${when(group.ended_at)}`)),
          group.fields?.length ? el("div", { className: "muted small" }, [...group.fields].sort().join(", ")) : null,
          !settings && group.examples?.length ? el("div", { className: "muted small" }, group.examples.join("; ") + (group.entries > group.examples.length ? "; …" : "")) : null,
          el("span", { className: "row-actions" }, button, all, groupStatus), slot);
      })));
    }).catch((error) => host.replaceChildren(el("p", { className: "error" }, `Couldn't load the activity: ${error.message ?? error}`)));
  };
  days.addEventListener("change", load);
  load();
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Activity"),
      info("Every change to observations, T-TESS evaluations, feedback cycles, the roster, tiers, teacher lists, and settings, from the app, the website, and uploads. Changes one person made to one kind of record within a few minutes are one group. \"Observation Hub\" means a change the system made itself. Private notes show only that one changed, never what it says. Put Back… returns one change to how it was before it; Put Back All… does it for a whole group. Kept for 400 days.")),
    sample ? null : el("label", { className: "check" }, "Show", days),
    host);
}
