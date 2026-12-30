// Data Imports (district admins and super admins): the teacher files the app's Data Imports takes,
// uploaded on the website. Teacher Roster, Teacher Tiers, New Teachers, TIA Designations, and DOI
// Teachers each replace the whole list, as in the app. A file is read in the browser (CSV or
// Excel), its columns guessed from their headings (each can be changed), previewed, and saved
// through `replace_teacher_rows` (migration 0023) in one step, with the same row IDs the app
// makes. New Teachers, TIA, and DOI also mark the list as uploaded (`uploadedLists`, through
// `save_district_settings`), like the app.

import { el, card, info, table, displayDate, doneNote } from "./ui.js";
import { fileRows, campusResolver } from "./userlist.js";
import { rowID } from "./entryform.js";
import { displayName, firstLast } from "./names.js";
import { observationExportsCard, removedCard, uploadHistoryCard, recentlyDeletedCard, activityCard } from "./exportupload.js";
import { backupCard, deleteDataCard } from "./admintools.js";
import { cycleSheetCard } from "./cyclesheet.js";
import { uploadsCycles } from "./remote.js";
import { weekLabel } from "./thisweek.js";
import { isoDay, schoolYearDates, dateProblem, lettersAndDigits as norm } from "./helpers.js";

const letter = (index) => String.fromCharCode(65 + (index % 26)) + (index >= 26 ? String(Math.floor(index / 26)) : "");

// MARK: Reading the cells

/// The app's DateParsing: "8/1/2026", "8/1/26", "2026-08-01", "Aug 1, 2026", "8.1.26", or an Excel
/// day number; years 2000–2099 only.
export function parseDate(text) {
  let value = String(text ?? "").trim();
  if (!value) return null;
  let date = null;
  if (/^\d{5}(\.\d+)?$/.test(value)) {
    const serial = Number(value);
    if (serial > 36000 && serial < 73000) date = new Date(1899, 11, 30 + Math.floor(serial));
  } else {
    if (/^\d{1,2}\.\d{1,2}\.\d{2,4}(\s|$)/.test(value)) value = value.replaceAll(".", "/");
    // Like the app's date formats: a day that doesn't exist ("2/30", "13/45") isn't a date, and a
    // time after the date ("10/3/26 14:05", "10/5/2026 1:30:00 PM") is kept.
    const day = (year, month, dayOfMonth, rest = "") => {
      const made = new Date(year, month - 1, dayOfMonth);
      if (made.getFullYear() !== year || made.getMonth() !== month - 1 || made.getDate() !== dayOfMonth) return null;
      const time = /^\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp])[Mm])?$/.exec(rest);
      if (time) {
        let hour = Number(time[1]);
        if (time[4]) hour = (hour % 12) + (time[4].toLowerCase() === "p" ? 12 : 0);
        made.setHours(hour, Number(time[2]), Number(time[3] ?? 0));
      }
      return made;
    };
    let m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(\s.*|$)/.exec(value);
    if (m) date = day(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[1]), Number(m[2]), m[4]);
    else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value))) date = day(Number(m[1]), Number(m[2]), Number(m[3]));
    else if ((m = /^([A-Za-z]{3,9}) (\d{1,2}),? (\d{4})$/.exec(value))) {
      const names = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
      const word = m[1].toLowerCase();
      const month = names.findIndex((n) => n === word || n.slice(0, 3) === word) + 1;
      if (month) date = day(Number(m[3]), month, Number(m[2]));
    }
  }
  if (!date || isNaN(date) || date.getFullYear() < 2000 || date.getFullYear() > 2099) return null;
  return date;
}

/// An employee ID as the app keeps it: trimmed, and an email lowercased (walkthrough-form districts).
export function cleanID(text) {
  const value = String(text ?? "").trim();
  return value.includes("@") ? value.toLowerCase() : value;
}

/// "2" → "Tier 2"; "Tier 2" and other words as written.
export function tierName(text) {
  const value = String(text ?? "").trim();
  return /^\d+$/.test(value) ? `Tier ${value}` : value;
}

const tiaNames = ["Acknowledged", "Recognized", "Exemplary", "Master"];
/// "Masters", "MASTER TEACHER", "Exemplary (2025)" → the designation; null for anything else.
export function tiaName(text) {
  const lowered = String(text ?? "").toLowerCase();
  return tiaNames.find((name) => lowered.includes(name.toLowerCase())) ?? null;
}

/// Y, Yes, X, True, 1, DOI → on the list.
const isYes = (text) => ["y", "yes", "x", "true", "1", "doi"].includes(norm(text));

// MARK: The kinds of files

const idHeadings = ["employeeid", "employeenumber", "employee", "staffid", "teacherid", "teacheremployeeid", "id", "email", "emailaddress", "teacheremail", "teacheremailaddress"];
const kinds = {
  roster: {
    title: "Teacher Roster", noun: "teachers",
    about: "Every teacher at each campus: Campus, Employee ID (or email), and optionally Name. With a roster, Coverage counts everyone on it, and teachers in files without IDs are found by name.",
    fields: [
      { key: "campus", title: "Campus", headings: ["campus", "campusname", "school", "schoolname", "building", "location"], fallback: 0 },
      { key: "id", title: "Employee ID", headings: idHeadings, fallback: 1 },
      { key: "name", title: "Name", headings: ["name", "teacher", "teachername", "fullname", "staffname", "lastfirst"], fallback: 2, optional: true },
    ],
  },
  tiers: {
    title: "Teacher Tiers", noun: "teachers",
    about: "Employee ID and each teacher's tier (Tier 1, 2, or 3) by the date it takes effect: one column per effective date, or a Tier column with one date. Each observation uses the tier in effect on its date.",
    fields: [
      { key: "id", title: "Employee ID", headings: idHeadings, fallback: 0 },
      { key: "tier", title: "Tier", headings: ["tier", "teachertier", "currenttier"], fallback: null, optional: true },
    ],
  },
  new_teacher: {
    title: "New Teachers", noun: "new teachers", list: "new_teacher", flag: "newTeachers",
    about: "The Employee IDs of the district's new teachers. Everyone else counts as Experienced.",
    fields: [{ key: "id", title: "Employee ID", headings: idHeadings, fallback: 0 }],
  },
  tia: {
    title: "TIA Designations", noun: "designated teachers", list: "tia", flag: "tia",
    about: "Employee ID and each teacher's Teacher Incentive Allotment designation (Acknowledged, Recognized, Exemplary, or Master). Everyone else counts as Non-TIA. TIA designations are public, so everyone in the district sees them.",
    fields: [
      { key: "id", title: "Employee ID", headings: idHeadings, fallback: 0 },
      { key: "designation", title: "Designation", headings: ["designation", "tiadesignation", "tia", "tialevel", "level"], fallback: 1 },
    ],
  },
  doi: {
    title: "DOI Teachers", noun: "DOI teachers", list: "doi", flag: "doi",
    about: "The Employee IDs of teachers on a District of Innovation permit. A Yes/No column, if there is one, keeps only the Yes rows.",
    fields: [
      { key: "id", title: "Employee ID", headings: idHeadings, fallback: 0 },
      { key: "flag", title: "DOI (Yes/No)", headings: ["doi", "isdoi", "doiteacher", "districtofinnovation"], fallback: null, optional: true },
    ],
  },
};

/// The heading row (within the first 10) and each field's guessed column; without a heading row,
/// columns by position like the app's older importers.
export function guess(kind, rows) {
  const spec = kinds[kind];
  const matches = (cell, field) => { const n = norm(cell); return n && field.headings.some((h) => n === h || (h.length > 3 && n.includes(h))); };
  // A heading row comes before the data: only rows above the first one with an ID can be headings
  // (a repeated "Employee ID" further down is skipped like any other non-ID row).
  const idColumn = spec.fields.find((f) => f.key === "id").fallback;
  const firstData = rows.findIndex((row) => { const text = String(row[idColumn] ?? "").trim(); return text.includes("@") || (/\d/.test(text) && !/[a-z]{3,}/i.test(text) && !parseDate(text)); });
  const limit = firstData >= 0 ? Math.min(firstData, 10) : 10;
  let header = rows.slice(0, limit).findIndex((row) => spec.fields.some((field) => row.some((cell) => matches(cell, field))));
  // Teacher Tiers: a row with dates after the first column is the heading row.
  if (kind === "tiers" && header < 0) header = rows.slice(0, limit).findIndex((row) => row.slice(1).some((cell) => parseDate(cell)));
  const columns = {};
  for (const field of spec.fields) {
    const found = header >= 0 ? rows[header].findIndex((cell) => matches(cell, field)) : -1;
    columns[field.key] = found >= 0 ? found : header < 0 ? field.fallback : null;
  }
  return { header, columns };
}

/// The file's rows read with these columns: what would be saved, and what was skipped and why.
export function read(kind, rows, { header, columns, effective }, { campuses = [], campusMatches = {} } = {}) {
  const spec = kinds[kind];
  // Each row with its line in the file, blank rows left out.
  const body = rows.map((row, line) => ({ row, line: line + 1 })).slice(header + 1).filter(({ row }) => row.some((cell) => String(cell ?? "").trim()));
  const cell = (row, key) => (columns[key] == null ? "" : String(row[columns[key]] ?? "").trim());
  const skipped = [];
  const result = new Map();
  const note = (line, why) => skipped.push({ row: line, why });
  if (kind === "tiers") {
    // One column per effective date, or a Tier column with one date for every row.
    const dated = header >= 0 ? rows[header].map((text, index) => ({ index, date: index === columns.id ? null : parseDate(text) })).filter((c) => c.date) : [];
    body.forEach(({ row, line: index }) => {
      const id = cleanID(cell(row, "id"));
      if (!id) return note(index, "No Employee ID");
      const entries = dated.length
        ? dated.map((c) => ({ date: c.date, tier: tierName(row[c.index]) })).filter((e) => e.tier)
        : effective && cell(row, "tier") ? [{ date: effective, tier: tierName(cell(row, "tier")) }] : [];
      if (!entries.length) return note(index, dated.length ? "No tiers" : effective ? "No tier" : "Choose the date these tiers take effect");
      const list = result.get(id) ?? [];
      for (const entry of entries) if (!list.some((e) => isoDay(e.date) === isoDay(entry.date))) list.push(entry);
      result.set(id, list);
    });
    return { items: [...result].map(([id, entries]) => ({ id, entries })), skipped, dates: dated.map((c) => c.date) };
  }
  const resolve = kind === "roster" ? campusResolver(campuses, campusMatches) : null;
  body.forEach(({ row, line: index }) => {
    const id = cleanID(cell(row, "id"));
    // Like the app: an ID has a digit (or is an email); a repeated heading isn't a teacher.
    if (!id || (!/\d/.test(id) && !id.includes("@")) || norm(id).includes("employee")) return note(index, id ? `"${id}" isn't an Employee ID` : "No Employee ID");
    if (result.has(id)) return note(index, `${id} is listed twice (the first row is used)`);
    if (kind === "roster") {
      const written = cell(row, "campus");
      const campus = written ? resolve(written) : null;
      const entry = { campus: campus?.name ?? written, employeeID: id, name: cell(row, "name") };
      if (campus && campus.name !== written) entry.campusWrittenAs = written;
      result.set(id, { id, entry, campusID: campus?.id ?? null, matched: !!campus || !written });
    } else if (kind === "tia") {
      const designation = tiaName(cell(row, "designation"));
      if (!designation) return note(index, `"${cell(row, "designation") || "blank"}" isn't a TIA designation`);
      result.set(id, { id, value: designation });
    } else if (kind === "doi") {
      if (columns.flag != null && !isYes(cell(row, "flag"))) return;
      result.set(id, { id, value: "" });
    } else {
      result.set(id, { id, value: "" });
    }
  });
  return { items: [...result.values()], skipped };
}

/// The rows `replace_teacher_rows` takes, with the app's row IDs.
async function rowsFor(kind, items, district) {
  const spec = kinds[kind];
  if (kind === "roster") {
    return Promise.all(items.map(async (item) => ({
      id: await rowID("teacher", district.id, item.id), campus_id: item.campusID, employee_id: item.id, payload: item.entry,
    })));
  }
  if (kind === "tiers") {
    const rows = [];
    for (const item of items) {
      for (const entry of item.entries) {
        const day = isoDay(entry.date);
        rows.push({ id: await rowID("tier", district.id, `${item.id}|${day}`), employee_id: item.id, effective_on: day, tier: entry.tier });
      }
    }
    return rows;
  }
  return Promise.all(items.map(async (item) => ({ id: await rowID("list", district.id, `${spec.list}|${item.id}`), employee_id: item.id, value: item.value })));
}

// MARK: The page

/// Column choices remembered per district (admin settings `websiteColumns`: kind → field →
/// the heading it was, normalized), so the next file with the same headings needs no changes.
/// The app keeps its own Match Columns; it ignores this key and never removes it.
async function savedColumns(supabase, district) {
  const { data } = await supabase.from("district_admin_settings").select("settings").eq("district_id", district.id);
  return data?.[0]?.settings?.websiteColumns ?? {};
}

async function rememberColumns(supabase, district, kind, rows, choice) {
  if (choice.header < 0) return;
  const headings = Object.fromEntries(Object.entries(choice.columns).filter(([, index]) => index != null)
    .map(([field, index]) => [field, norm(rows[choice.header][index])]).filter(([, heading]) => heading));
  const all = await savedColumns(supabase, district);
  all[kind] = headings;
  await supabase.rpc("save_district_settings", { p_district: district.id, p_set: { websiteColumns: all }, p_remove: [], p_admin: true });
}

/// The saved choices applied to a file whose heading row has those headings.
export function applySaved(choice, rows, saved) {
  if (!saved || choice.header < 0) return choice;
  const headings = rows[choice.header].map(norm);
  const columns = { ...choice.columns };
  for (const [field, heading] of Object.entries(saved)) {
    const index = headings.indexOf(heading);
    if (index >= 0) columns[field] = index;
  }
  return { ...choice, columns };
}

export function dataImportsPage({ supabase, district, data, changed, sample = false }) {
  const page = el("div");
  if (!district) {
    page.append(card("Data Imports", el("p", { className: "muted" }, "Choose one district in the sidebar to upload its files.")));
    return page;
  }
  const settings = data.settings;
  if (data.unreadableRecords > 0) {
    page.append(el("p", { className: "callout warning" }, `${data.unreadableRecords.toLocaleString()} ${data.unreadableRecords === 1 ? "record" : "records"} in Observation Hub couldn't be read and ${data.unreadableRecords === 1 ? "was" : "were"} skipped. Uploading the files again usually fixes it.`));
  }
  page.append(el("section", { className: "card" }, el("h3", {}, "Uploads"),
    el("p", { className: "muted" }, sample
      ? "Try uploading a teacher file: it's read in your browser and kept there until Reset Sample Data. In your district, each upload replaces that list for everyone, in the app at its next sync."
      : "Each upload replaces that list for everyone in the district; the app picks it up at its next sync. Files are read in your browser: CSV or Excel, with the columns in any order.")));

  const current = {
    roster: () => settings.roster.length ? `${settings.roster.length.toLocaleString()} teachers on the roster` : "No roster uploaded yet",
    tiers: () => { const n = Object.keys(settings.tierHistory).length; return n ? `Tiers for ${n.toLocaleString()} teachers` : "No tiers uploaded yet"; },
    new_teacher: () => settings.uploadedLists.has("newTeachers") ? `${settings.newTeacherIDs.size.toLocaleString()} new teachers` : "No list uploaded yet",
    tia: () => settings.uploadedLists.has("tia") ? `${Object.keys(settings.tia).length.toLocaleString()} TIA designations` : "No list uploaded yet",
    doi: () => settings.uploadedLists.has("doi") ? `${settings.doi.size.toLocaleString()} DOI teachers` : "No list uploaded yet",
  };
  // Observation exports first (the app's Data Imports order).
  page.append(observationExportsCard({ supabase, district, data, changed }));
  if (uploadsCycles(district)) page.append(cycleSheetCard({ supabase, district, data, changed }));
  page.append(uploadHistoryCard({ supabase, district, changed, sample }));
  const saved = savedColumns(supabase, district).catch(() => ({}));
  for (const kind of Object.keys(kinds)) page.append(fileCard(kind, current[kind](), { supabase, district, data, changed, saved }));
  page.append(visitTargetsCard(data, { supabase, district, changed }));
  page.append(tiersTable(data, { supabase, district, changed }));
  page.append(removedCard({ supabase, district, changed }));
  page.append(recentlyDeletedCard({ supabase, district, changed, sample }));
  page.append(activityCard({ supabase, district, changed, sample }));
  page.append(backupCard({ supabase, district, sample }));
  page.append(deleteDataCard({ supabase, district, data, changed, sample }));
  return page;
}

function fileCard(kind, status, { supabase, district, data, changed, saved }) {
  const spec = kinds[kind];
  const preview = el("div");
  const input = el("input", { type: "file", accept: ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hidden: true });
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    preview.replaceChildren(el("p", { className: "muted" }, `Reading ${file.name}…`));
    try {
      const rows = await fileRows(file);
      let campuses = [];
      if (kind === "roster") campuses = (await supabase.from("campuses").select("id, name, tea_number, included").eq("district_id", district.id)).data ?? [];
      showPreview(rows, file.name, campuses, (await saved)[kind]);
    } catch (error) {
      preview.replaceChildren(el("p", { className: "error" }, `Couldn't read ${file.name}: ${error.message ?? error}`));
    }
  });

  function showPreview(rows, fileName, campuses, remembered) {
    const choice = { ...applySaved(guess(kind, rows), rows, remembered), effective: null };
    const headings = (choice.header >= 0 ? rows[choice.header] : rows[0] ?? []).map((text, index) =>
      choice.header >= 0 && String(text ?? "").trim() ? `${letter(index)}: ${String(text).trim()}` : `Column ${letter(index)}`);
    const body = el("div");
    const draw = async () => {
      const result = read(kind, rows, choice, { campuses, campusMatches: data.settings.copies?.[0]?.campusMatches ?? {} });
      const count = result.items.length;
      const unmatched = kind === "roster" ? result.items.filter((i) => !i.matched).length : 0;
      const sampleRows = result.items.slice(0, 8).map((item) => ({
        cells: kind === "roster" ? [item.id, item.entry.name ? displayName(item.entry.name) : "–", item.entry.campus || "–"]
          : kind === "tiers" ? [item.id, item.entries.map((e) => `${e.tier} from ${displayDate(e.date)}`).join("; ")]
          : kind === "tia" ? [item.id, item.value] : [item.id],
      }));
      const columns = kind === "roster" ? [{ title: "Employee ID" }, { title: "Name" }, { title: "Campus" }]
        : kind === "tiers" ? [{ title: "Employee ID" }, { title: "Tiers" }] : kind === "tia" ? [{ title: "Employee ID" }, { title: "Designation" }] : [{ title: "Employee ID" }];
      const save = el("button", { type: "button", disabled: !count && kind !== "new_teacher" && kind !== "doi", onClick: async () => {
        if (!confirm(`Replace the ${spec.title} with ${count.toLocaleString()} ${spec.noun} from ${fileName}? This replaces the whole list for everyone in the district.`)) return;
        save.disabled = true;
        status.textContent = "Saving…";
        const error = await replace(kind, result.items, { supabase, district });
        if (error) { status.textContent = `Couldn't save: ${error.message ?? error}`; save.disabled = false; return; }
        // The columns chosen this time are used first next time.
        await rememberColumns(supabase, district, kind, rows, choice).catch(() => {});
        status.textContent = "";
        await changed();
      } }, `Replace ${spec.title}`);
      const status = el("p", { className: "muted", role: "status" });
      body.replaceChildren(...[
        el("p", {}, el("strong", {}, `${count.toLocaleString()} ${spec.noun}`), ` from ${fileName}`,
          kind === "tiers" && result.dates?.length ? `, effective ${result.dates.map((d) => displayDate(d)).join(", ")}` : "",
          unmatched ? `. ${unmatched} campus name${unmatched === 1 ? "" : "s"} didn't match a district campus and are kept as written.` : ""),
        count ? table(columns, sampleRows, { limit: null, csv: false }) : null,
        result.items.length > 8 ? el("p", { className: "muted small" }, `…and ${(result.items.length - 8).toLocaleString()} more.`) : null,
        result.skipped.length ? el("details", { className: "skipped" }, el("summary", {}, `${result.skipped.length.toLocaleString()} row${result.skipped.length === 1 ? "" : "s"} skipped`),
          el("ul", {}, result.skipped.slice(0, 50).map((s) => el("li", {}, `Row ${s.row}: ${s.why}`)))) : null,
        el("div", { className: "settings-add" }, save,
          el("button", { type: "button", className: "secondary", onClick: () => preview.replaceChildren() }, "Cancel")),
        status].filter(Boolean));
    };
    // Each field's column, changeable (the app's Match Columns, simplified).
    const pickers = spec.fields.map((field) => el("label", { className: "column-pick" }, field.title,
      el("select", { onChange: (e) => { choice.columns[field.key] = e.target.value === "" ? null : Number(e.target.value); draw(); } },
        field.optional || choice.columns[field.key] == null ? el("option", { value: "", selected: choice.columns[field.key] == null }, "None") : null,
        headings.map((title, index) => el("option", { value: index, selected: choice.columns[field.key] === index }, title)))));
    const dates = schoolYearDates();
    const effectiveProblem = el("span", { className: "small", role: "alert" });
    const dateInput = kind === "tiers" ? el("label", { className: "column-pick" }, "Effective date (with a Tier column)",
      el("input", { type: "date", min: dates.min, max: dates.max, onChange: (e) => {
        const [y, m, d] = e.target.value.split("-").map(Number);
        const problem = dateProblem(e.target.value, dates);
        effectiveProblem.textContent = problem ?? "";
        choice.effective = e.target.value && !problem ? new Date(y, m - 1, d) : null;
        draw();
      } }), effectiveProblem) : null;
    preview.replaceChildren(el("div", { className: "column-picks" }, pickers, dateInput), body);
    draw();
  }

  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, spec.title), info(spec.about)),
    el("p", { className: "muted" }, status),
    el("div", { className: "settings-add" }, input, el("button", { type: "button", className: "secondary", onClick: () => input.click() }, "Upload File…")),
    preview);
}

/// Saves the list (one step) and, for New Teachers, TIA, and DOI, marks it uploaded.
async function replace(kind, items, { supabase, district }) {
  const spec = kinds[kind];
  const rows = await rowsFor(kind, items, district);
  const { error } = await supabase.rpc("replace_teacher_rows", { p_district: district.id, p_kind: spec.list ? "list" : kind, p_rows: rows, p_list: spec.list ?? null });
  if (error) return error;
  if (!spec.flag) return null;
  const { data: found } = await supabase.from("district_settings").select("settings").eq("district_id", district.id);
  const uploaded = new Set(found?.[0]?.settings?.uploadedLists ?? []);
  if (uploaded.has(spec.flag)) return null;
  uploaded.add(spec.flag);
  const saved = await supabase.rpc("save_district_settings", { p_district: district.id, p_set: { uploadedLists: [...uploaded].sort() }, p_remove: [] });
  return saved.error ?? null;
}

/// Each teacher's tier today and their tier history (the app's Teacher Tiers page): open a teacher
/// to set a tier from a date, delete one entry, or remove their tiers; Add Teacher Tier… for a
/// teacher without one. Each change saves that one row (the app's row ID), not the whole list.
function tiersTable(data, { supabase, district, changed }) {
  const { settings } = data;
  const names = teacherNames(data);
  const today = new Date();
  const tierNow = (entries) => [...entries].sort((a, b) => a.effectiveDate - b.effectiveDate).filter((e) => e.effectiveDate <= today).at(-1)?.tier ?? "No Tier";
  const open = (id) => tierSheet(id, names.get(id) ?? `Employee ${id}`, settings.tierHistory[id] ?? [], { data, supabase, district, changed });
  const rows = Object.entries(settings.tierHistory).map(([id, entries]) => {
    const sorted = [...entries].sort((a, b) => a.effectiveDate - b.effectiveDate);
    const history = sorted.map((e) => `${e.tier} from ${displayDate(e.effectiveDate)}`).join("; ");
    const name = names.get(id) ?? `Employee ${id}`;
    return { cells: [name, id, tierNow(entries), history], sort: [name, id, tierNow(entries), history], onSelect: () => open(id), hint: "Change this teacher's tier" };
  }).sort((a, b) => a.sort[0].localeCompare(b.sort[0]));

  // Add Teacher Tier…: a teacher without tiers (observed or on the roster).
  const without = [...names].filter(([id]) => !settings.tierHistory[id]).sort((a, b) => a[1].localeCompare(b[1]));
  const listID = "tier-teachers";
  const chooser = el("input", { type: "text", list: listID, placeholder: "Teacher without a tier", "aria-label": "Teacher" });
  const add = el("button", { type: "button", className: "secondary", onClick: () => {
    const typed = chooser.value.trim();
    const match = without.find(([id, name]) => `${name} (${id})` === typed || id === typed);
    if (!match) { alert("Choose a teacher from the list."); return; }
    open(match[0]);
  } }, "Add Teacher Tier…");
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Teacher Tiers"),
      info("Each teacher's tier today and every tier on file with the date it took effect. Click a teacher to change their tier from a date, delete an entry, or remove their tiers.")),
    rows.length ? table([{ title: "Teacher" }, { title: "Employee ID" }, { title: "Tier Today" }, { title: "History" }], rows) : el("p", { className: "muted" }, "No tiers yet."),
    el("datalist", { id: listID }, without.map(([id, name]) => el("option", { value: `${name} (${id})` }))),
    el("div", { className: "settings-add" }, chooser, add));
}

/// Visit Targets (the app's Teacher Tiers › Visit Targets): how often each tier, new teachers, and
/// teachers without a tier should be observed, for This Week. Saved as the `visitTargets` setting,
/// read fresh and written through `save_district_settings` like every setting.
const weekChoices = [1, 2, 3, 4, 5, 6, 8, 9, 12];
function visitTargetsCard(data, { supabase, district, changed }) {
  const status = el("p", { className: "muted", role: "status" });
  const current = (data.settings.copies ?? []).find((c) => c?.visitTargets)?.visitTargets ?? {};
  const tiers = [...new Set(["Tier 1", "Tier 2", "Tier 3", ...Object.values(data.settings.tierHistory).flat().map((e) => e.tier),
    ...Object.keys(current.tierWeeks ?? {})])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  /// Reads the setting fresh, changes one part, and saves it (removing the key when nothing is set).
  async function save(change) {
    status.textContent = "Saving…";
    const { data: rows, error: readError } = await supabase.from("district_settings").select("settings").eq("district_id", district.id);
    if (readError) { status.textContent = `Couldn't read the settings: ${readError.message}`; return; }
    const next = structuredClone(rows?.[0]?.settings?.visitTargets ?? {});
    change(next);
    if (next.tierWeeks && !Object.keys(next.tierWeeks).length) delete next.tierWeeks;
    for (const key of ["newTeacherWeeks", "untieredWeeks"]) if (next[key] == null) delete next[key];
    const empty = !Object.keys(next).length;
    const { error } = await supabase.rpc("save_district_settings", empty
      ? { p_district: district.id, p_set: {}, p_remove: ["visitTargets"] }
      : { p_district: district.id, p_set: { visitTargets: next }, p_remove: [] });
    if (error) { status.textContent = `Couldn't save: ${error.message}`; return; }
    status.textContent = "Saved.";
    await changed();
  }
  const picker = (label, value, set) => el("div", { className: "settings-row" }, el("label", {}, label),
    el("div", { className: "settings-control" }, el("select", { "aria-label": `${label} visit target`, onChange: (e) => save((t) => set(t, e.target.value ? Number(e.target.value) : null)) },
      el("option", { value: "", selected: value == null }, "No Target"),
      weekChoices.map((n) => el("option", { value: String(n), selected: value === n }, weekLabel(n))))));
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Visit Targets"),
      info("How often teachers should be observed. When more than one applies (a new teacher in Tier 1), the most frequent wins. Any observation or T-TESS evaluation counts as a visit. Observers see who's due on This Week; teachers never see their targets.")),
    ...tiers.map((tier) => picker(tier, current.tierWeeks?.[tier] ?? null, (t, n) => {
      t.tierWeeks ??= {};
      if (n == null) delete t.tierWeeks[tier]; else t.tierWeeks[tier] = n;
    })),
    picker("New Teachers", current.newTeacherWeeks ?? null, (t, n) => { t.newTeacherWeeks = n; }),
    picker("Teachers Without a Tier", current.untieredWeeks ?? null, (t, n) => { t.untieredWeeks = n; }),
    status);
}

/// Teachers by Employee ID: names from observations, then the roster.
function teacherNames(data) {
  const names = new Map();
  for (const o of data.observations) if (o.employeeID && !names.has(o.employeeID)) names.set(o.employeeID, o.teacher);
  for (const r of data.settings.roster) if (!names.has(r.employeeID)) names.set(r.employeeID, r.name ? displayName(r.name) : `Employee ${r.employeeID}`);
  return names;
}

/// One teacher's tiers in the app's grouped sheet: Current Tier, set a tier from a date, the
/// history with Delete, and Remove This Teacher's Tiers.
function tierSheet(id, name, entries, { data, supabase, district, changed }) {
  const dialog = el("dialog", { className: "observation-sheet grouped", "aria-label": `${name}'s tiers` });
  const close = () => { dialog.close(); dialog.remove(); };
  const status = el("p", { className: "muted", role: "status" });
  const sorted = [...entries].sort((a, b) => b.effectiveDate - a.effectiveDate);
  const today = new Date();
  const current = sorted.find((e) => e.effectiveDate <= today)?.tier ?? "None";
  const options = [...new Set(["Tier 1", "Tier 2", "Tier 3", ...Object.values(data.settings.tierHistory).flat().map((e) => e.tier)])].sort();
  const tierSelect = el("select", { "aria-label": "Tier" }, options.map((t) => el("option", { value: t, selected: t === (current === "None" ? "Tier 1" : current) }, t)));
  const dates = schoolYearDates();
  const dateInput = el("input", { type: "date", min: dates.min, max: dates.max, value: isoDay(today), "aria-label": "Effective" });
  /// `verb`: what the note says happened.
  const done = async (work, verb) => {
    status.textContent = "Saving…";
    const error = await work();
    if (error) { status.textContent = `Couldn't save: ${error.message ?? error}`; return; }
    close();
    doneNote(verb === "removed" ? "Tiers" : "Tier", /[a-z]/i.test(name) ? firstLast(name) : "", verb);
    await changed();
  };
  const save = el("button", { type: "button", onClick: () => done(async () => {
    if (!dateInput.value) return { message: "Choose the date it takes effect." };
    const problem = dateProblem(dateInput.value, dates);
    if (problem) return { message: problem };
    const row = { id: await rowID("tier", district.id, `${id}|${dateInput.value}`), district_id: district.id, employee_id: id,
      effective_on: dateInput.value, tier: tierSelect.value, deleted_at: null };
    return (await supabase.from("teacher_tiers").upsert(row, { onConflict: "district_id,employee_id,effective_on" })).error;
  }, "saved") }, "Save Tier");
  const remove = (day) => supabase.from("teacher_tiers").update({ deleted_at: new Date().toISOString() })
    .eq("district_id", district.id).eq("employee_id", id).eq("effective_on", day);
  const history = sorted.map((e) => {
    const day = isoDay(e.effectiveDate);
    return el("div", { className: "group-row tier-row" }, el("span", {}, e.tier), el("span", { className: "muted" }, `from ${displayDate(e.effectiveDate)}`),
      el("button", { type: "button", className: "link destructive", onClick: () => {
        if (confirm(`Delete ${e.tier} from ${displayDate(e.effectiveDate)}?`)) done(async () => (await remove(day)).error, "deleted");
      } }, "Delete"));
  });
  dialog.append(
    el("header", { className: "sheet-header" }, el("h3", {}, name), el("button", { type: "button", onClick: close }, "Done")),
    el("div", { className: "observation-body" },
      el("dl", { className: "facts" }, el("dt", {}, "Employee ID"), el("dd", {}, id), el("dt", {}, "Current Tier"), el("dd", {}, current)),
      el("h4", {}, "Set Tier"),
      el("div", { className: "group" }, el("div", { className: "group-row settings-add tier-form" }, tierSelect, el("span", { className: "muted small" }, "from"), dateInput, save)),
      el("p", { className: "group-footer" }, "Observations from that date on use this tier; earlier ones keep the tier they had."),
      sorted.length ? el("h4", {}, "History") : null,
      sorted.length ? el("div", { className: "group" }, history) : null,
      sorted.length ? el("div", { className: "dialog-buttons" }, el("button", { type: "button", className: "secondary destructive", onClick: () => {
        if (confirm(`Remove every tier for ${name}? Their observations show No Tier.`)) {
          done(async () => (await supabase.from("teacher_tiers").update({ deleted_at: new Date().toISOString() }).eq("district_id", district.id).eq("employee_id", id)).error, "removed");
        }
      } }, "Remove This Teacher's Tiers…")) : null),
    status);
  dialog.addEventListener("cancel", close);
  document.body.append(dialog);
  dialog.showModal();
}
