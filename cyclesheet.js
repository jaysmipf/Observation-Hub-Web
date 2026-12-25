// Data Imports › Feedback Cycles (district admins and super admins, where the district's setup says
// its feedback cycles are Uploaded; 0051): the district's feedback cycle tracker sheet, uploaded as
// the app does. The sheet's columns are matched once and saved with the app's other file matches
// (`fileMappings`, the app's FileMapping as JSON). Reading (FileMapping.guess, MappedFileReader
// .feedbackCycles), each row's steady ID, and which teacher it is (CycleSheet) are the app's rules
// again here; WebsiteCycleSheetTests compares the two.

import { el, info, table, displayDate } from "./ui.js";
import { fileRows } from "./userlist.js";
import { rowID } from "./entryform.js";
import { parseDate } from "./teacherfiles.js";
import { displayName } from "./names.js";
import { clean, campusMatcher, sha256Hex } from "./exportreader.js";
import { headingKey, shortLabel, campusColumn } from "./columnmapping.js";

const batchSize = 500;
const pad = (n) => String(n).padStart(2, "0");
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const text = (value) => String(value ?? "");
const isBlank = (value) => !text(value).trim();

// MARK: Matching the columns

/// The sheet's fields with the headings each is known by (the app's FileField.names), in screen order.
const fields = [
  ["observationDate", "Observation Date", ["observation date", "initial observation date", "date"]],
  ["feedbackDate", "Feedback Date", ["feedback date", "coaching conversation date"]],
  ["followUpDate", "Follow-Up Date", ["follow up live", "follow-up observation", "follow up observation", "follow up date", "follow-up date"]],
  ["grade", "Grade", ["grade level", "grade"]],
  ["classPeriod", "Class Period", ["class period", "period"]],
  ["subject", "Subject", ["subject", "content area"]],
  ["actionStepCategory", "Action Step Category", ["action step category", "action step area", "category"]],
  ["actionStep", "Action Step", ["action step specific", "action step"]],
  ["progress", "Action Step Progress", ["action step progress", "action step status", "progress"]],
];
const noteHeadings = ["notes", "specific action step", "follow-up/monitoring plan", "action step status notes", "comments"];

/// CoachingTrackerImporter.normalizedHeader: "Action Step - Specific:" → "action step specific".
export function normalizedHeader(heading) {
  return text(heading).toLowerCase().replace(/[()[\]{}:*]/g, "").split(/\s+/).filter((part) => part && part !== "-" && part !== "–").join(" ");
}

/// The heading row: the one of the first ten with the most filled cells.
export function sheetHeader(rows) {
  let best = -1, most = 0;
  rows.slice(0, 10).forEach((row, index) => {
    const count = row.filter((cell) => !isBlank(cell)).length;
    if (count > most) { most = count; best = index; }
  });
  return best;
}

const emptyName = () => ({ order: "As Written" });
const nameColumns = (source) => [source?.full, source?.first, source?.last].filter((c) => c != null);

/// The best first guess for a sheet (FileMapping.guess for feedback cycles), in the app's JSON.
export function guessSheet(rows) {
  const header = sheetHeader(rows);
  const mapping = {
    id: crypto.randomUUID().toUpperCase(), kind: "feedbackCycles", hasHeadingRow: true, fieldColumns: {}, teacher: emptyName(), observer: emptyName(),
    notes: [], tiersByDateColumns: true, ratings: {},
  };
  if (header < 0) return mapping;
  const columns = rows[header].map((cell) => text(cell).trim()).filter(Boolean).map((heading) => ({ heading, key: normalizedHeader(heading) }));
  const used = new Set();
  const find = (names, excluding = []) => {
    for (const name of names) {
      const match = columns.find((c) => c.key === name && !used.has(c.heading));
      if (match) return match.heading;
    }
    for (const name of names.filter((n) => n.length > 3)) {
      const match = columns.find((c) => c.key.startsWith(name) && !used.has(c.heading) && !excluding.some((word) => c.key.includes(word)));
      if (match) return match.heading;
    }
    return null;
  };
  for (const [key, , names] of fields) {
    const heading = find(names, key === "actionStep" ? ["category", "area", "progress", "status"] : []);
    if (heading != null) { mapping.fieldColumns[key] = heading; used.add(heading); }
  }
  const campus = find(["campus", "school", "campus name", "school name"]);
  if (campus != null) { mapping.campus = { column: { _0: campus } }; used.add(campus); }
  const person = (firsts, lasts, names, excluding) => {
    const first = find(firsts), last = first != null ? find(lasts) : null;
    if (first != null && last != null) { used.add(first).add(last); return { first, last, order: "Decide by Comma" }; }
    const full = find(names, excluding);
    if (full == null) return emptyName();
    used.add(full);
    return { full, order: "As Written" };
  };
  mapping.teacher = person(["staff first name", "teacher first name", "first name"], ["staff last name", "teacher last name", "last name"],
    ["teacher name", "teacher", "staff name", "name"], ["email", "id"]);
  mapping.observer = person(["evaluator first name", "observer first name"], ["evaluator last name", "observer last name"],
    ["observer name", "observer", "evaluator name", "evaluator", "coach", "appraiser"], ["email", "title"]);
  mapping.notes = columns.filter((c) => !used.has(c.heading) && noteHeadings.some((name) => c.key.startsWith(name))).map((c) => c.heading);
  return mapping;
}

/// Whether a saved match can read this sheet (FileMapping.fits).
export function fitsSheet(mapping, rows) {
  const header = mapping.hasHeadingRow === false ? -1 : sheetHeader(rows);
  if (header < 0) return false;
  const available = new Set(rows[header].map(headingKey));
  const wanted = [...Object.values(mapping.fieldColumns ?? {}), ...nameColumns(mapping.teacher), ...nameColumns(mapping.observer),
    ...(campusColumn(mapping) != null ? [campusColumn(mapping)] : []), ...(mapping.notes ?? [])];
  return wanted.length > 0 && wanted.every((column) => available.has(headingKey(column)));
}

/// What must be chosen before uploading.
function missingChoices(mapping) {
  return [mapping.fieldColumns.observationDate == null ? "Observation Date" : null, nameColumns(mapping.teacher).length ? null : "Teacher",
    mapping.campus ? null : "Campus"].filter(Boolean);
}

// MARK: Reading the sheet

const splitLastFirst = (name) => {
  const at = name.indexOf(",");
  return at < 0 ? [name, ""] : [name.slice(0, at).trim(), name.slice(at + 1).trim()];
};
const splitFirstLast = (name) => {
  const trimmed = name.trim();
  const at = trimmed.lastIndexOf(" ");
  return at < 0 ? [trimmed, ""] : [trimmed.slice(at + 1), trimmed.slice(0, at)];
};

/// The sheet's records in the app's CoachingRecord JSON (without IDs), and how many dates couldn't
/// be read (MappedFileReader.feedbackCycles).
export function readSheet(rows, mapping, districtName = "") {
  const header = sheetHeader(rows);
  const index = new Map();
  (rows[header] ?? []).forEach((heading, column) => { if (!index.has(headingKey(heading))) index.set(headingKey(heading), column); });
  let unreadableDates = 0;
  const records = [];
  for (const row of rows.slice(header + 1)) {
    if (!row.some((cell) => !isBlank(cell))) continue;
    const value = (heading) => (heading == null || !index.has(headingKey(heading)) ? "" : clean(row[index.get(headingKey(heading))]));
    const field = (key) => value(mapping.fieldColumns?.[key]);
    const name = (source) => {
      let parts;
      if (source?.first != null || source?.last != null) parts = [value(source.last), value(source.first)];
      else {
        const full = value(source?.full);
        parts = source?.order === "As Written" ? [full, ""]
          : source?.order === "Last, First" || (source?.order === "Decide by Comma" && full.includes(",")) ? splitLastFirst(full) : splitFirstLast(full);
      }
      return parts[0] && parts[1] ? `${parts[0]}, ${parts[1]}` : parts[0] || parts[1];
    };
    const campus = mapping.campus?.fixed ? mapping.campus.fixed._0 || districtName
      : mapping.campus?.lookup ? mapping.campus.lookup.table?.[value(mapping.campus.lookup.column)] ?? value(mapping.campus.lookup.column)
      : value(mapping.campus?.column?._0);
    const teacher = name(mapping.teacher), observer = name(mapping.observer);
    if (campus.startsWith("#") || [teacher, field("observationDate"), observer, campus, field("actionStep")].every((v) => !v)) continue;
    const dates = {};
    for (const key of ["observationDate", "feedbackDate", "followUpDate"]) {
      const written = field(key);
      const date = parseDate(written);
      if (date) dates[key] = Math.round(date.getTime() / 1000);
      else if (/^\s*\d{1,4}[/.-]\d{1,2}[/.-]\d{1,5}/.test(written)) unreadableDates += 1;
    }
    const notes = (mapping.notes ?? []).map((heading) => [heading, value(heading)]).filter(([, note]) => note)
      .map(([heading, note]) => (mapping.notes.length > 1 ? `${shortLabel(heading)}: ${note}` : note)).join("\n");
    const category = field("actionStepCategory");
    const dash = category.lastIndexOf(" - ");
    records.push({
      campus, teacher, gradeLevel: field("grade"), classPeriod: field("classPeriod"), subject: field("subject"), observer,
      actionStepCategory: dash < 0 ? category : category.slice(dash + 3).trim(), actionStep: field("actionStep"), progress: field("progress"), notes, ...dates,
    });
  }
  return { records, unreadableDates };
}

/// Campuses under their TEA names, keeping what the sheet wrote (the app's matchedCampus).
export function matchCampuses(records, campus) {
  return records.map((record) => {
    const match = record.campus ? campus(record.campus) : null;
    return match && match.name !== record.campus ? { ...record, campus: match.name, campusWrittenAs: record.campus } : record;
  });
}

// MARK: Who and which (the app's CycleSheet)

const normalized = (value) => text(value).normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean).join(" ");
const day = (seconds) => {
  if (seconds == null) return "";
  const date = new Date(seconds * 1000);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/// Each row's steady ID, from what doesn't change as its cycle moves along.
export async function externalIDs(records, hash = sha256Hex) {
  const seen = new Map();
  const keys = records.map((r) => {
    const key = [r.campusWrittenAs ?? r.campus, r.teacher, r.observer, day(r.observationDate), r.actionStep].map(normalized).join("|");
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return `${key}|${seen.get(key)}`;
  });
  return Promise.all(keys.map(async (key) => `FC-${(await hash(key)).slice(0, 20)}`));
}

const nameParts = (name) => (name.includes(",") ? splitLastFirst(name) : splitFirstLast(name)).map(normalized);

/// Teachers in the observations, T-TESS evaluations, and roster, by last name.
export function knownTeachers(people) {
  const byLast = new Map();
  for (const { employeeID, last, first, campus } of people) {
    const person = { employeeID, last: normalized(last), first: normalized(first), campus: normalized(campus) };
    if (!employeeID || !person.last || !person.first) continue;
    if (!byLast.has(person.last)) byLast.set(person.last, []);
    byLast.get(person.last).push(person);
  }
  return byLast;
}

/// The one teacher at the campus the sheet's name can only mean, else null.
export function certainTeacherID(record, matched, known) {
  const [last, first] = nameParts(matched ?? record.teacher);
  if (!last || !first) return null;
  const campus = normalized(record.campus);
  const ids = new Set((known.get(last) ?? []).filter((p) => p.campus === campus
    && (p.first === first || p.first.startsWith(`${first} `) || first.startsWith(`${p.first} `))).map((p) => p.employeeID));
  return ids.size === 1 ? [...ids][0] : null;
}

/// Every teacher in the district's data, by last name. `campus` gives a campus its current name.
function districtTeachers(data, campus = (name) => name) {
  const person = (o) => ({ employeeID: o?.employeeID, last: o?.staffLastName, first: o?.staffFirstName, campus: campus(o?.school ?? "") });
  return knownTeachers([
    ...data.observations.map((o) => person(o.raw)), ...data.ttess.map((e) => person(e.rawEvaluation?.details)),
    ...(data.settings.roster ?? []).map((entry) => { const [last, first] = nameParts(entry.name ?? ""); return { employeeID: entry.employeeID, last, first, campus: campus(entry.campus ?? "") }; }),
  ]);
}

const aliasKey = (campus, teacher) => `${campus}|${text(teacher).trim().toLowerCase()}`;
const shownObserver = (settings, name) => settings.observerAliases?.[text(name).trim().toLowerCase()] ?? displayName(name);

/// The rows the database takes, the same as the app's (ExportUpload), and each one's date.
export async function sheetRows(records, { district, data, campuses }) {
  const settings = data.settings;
  const campusIDs = new Map(campuses.map((c) => [c.name, c.id]));
  const known = districtTeachers(data);
  const ids = await externalIDs(records);
  return Promise.all(records.map(async (record, index) => {
    const id = await rowID("cycle", district.id, ids[index]);
    const matched = settings.teacherAliases?.[aliasKey(record.campus, record.teacher)];
    return {
      id, external_id: ids[index], campus_id: campusIDs.get(record.campus) ?? null, teacher_employee_id: certainTeacherID(record, matched, known),
      observer: shownObserver(settings, record.observer),
      observed_on: day(record.observationDate) || null,
      // IDs in capitals, as the app writes them, so a row either one uploaded reads as unchanged.
      payload: { ...record, id: id.toUpperCase(), notes: "" }, notes: record.notes,
    };
  }));
}

// MARK: Data Quality (the app's DataQualityView, FeedbackTeacherMatching, FeedbackObserverMatching)

const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/// Each record missing a needed field: "Lee, Pat · Sample HS · Oct 2, 2026 — Missing action step".
export function missingInformation(records, settings) {
  return records.flatMap((r) => {
    const missing = [[r.observationDate == null, "observation date"], [isBlank(r.observer), "observer"], [isBlank(r.teacher), "teacher"],
      [isBlank(r.campus), "campus"], [isBlank(r.actionStep), "action step"]].filter(([is]) => is).map(([, name]) => name);
    if (!missing.length) return [];
    const matched = settings.teacherAliases?.[aliasKey(r.campus, r.teacher)];
    const described = [isBlank(r.teacher) ? "No teacher" : displayName(matched ?? r.teacher), isBlank(r.campus) ? "No campus" : r.campus,
      isBlank(r.observer) ? null : shownObserver(settings, r.observer), r.observationDate == null ? null : displayDate(new Date(r.observationDate * 1000))];
    const list = missing.length < 3 ? missing.join(" and ") : `${missing.slice(0, -1).join(", ")}, and ${missing.at(-1)}`;
    return [`${described.filter(Boolean).join(" · ")} — Missing ${list}`];
  }).sort(byName);
}

/// Sheet teachers whose name doesn't clearly mean one teacher at the campus, and aren't matched:
/// that teacher can't see those cycles.
export function uncertainTeachers(records, data) {
  const known = districtTeachers(data);
  const found = new Map();
  for (const r of records) {
    const key = aliasKey(r.campus, r.teacher);
    if (isBlank(r.teacher) || data.settings.teacherAliases?.[key] || certainTeacherID(r, null, known)) continue;
    const item = found.get(key) ?? { key, campus: r.campus, name: r.teacher.trim(), count: 0 };
    item.count += 1;
    found.set(key, item);
  }
  return [...found.values()].sort((a, b) => byName(a.campus, b.campus) || byName(a.name, b.name));
}

/// Teachers' names as imported ("Last, First") by campus: observed, evaluated, and rostered.
export function teachersByCampus(data) {
  const names = new Map();
  const add = (campus, name) => { if (!names.has(campus)) names.set(campus, new Set()); names.get(campus).add(name); };
  for (const o of [...data.observations.map((x) => x.raw), ...data.ttess.map((e) => e.rawEvaluation?.details)]) {
    if (o) add(o.school ?? "", [o.staffLastName, o.staffFirstName].filter(Boolean).join(", "));
  }
  for (const entry of data.settings.roster ?? []) if (entry.employeeID && (entry.name ?? "").includes(",")) add(entry.campus, entry.name);
  return new Map([...names].map(([campus, set]) => [campus, [...set].filter(Boolean).sort(byName)]));
}

/// 1 − edit distance ÷ the longer length (the app's TextSimilarity.ratio).
export function similarity(a, b) {
  if (a === b) return 1;
  const m = a.length, n = b.length;
  if (!m || !n) return 0;
  let previous = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const current = [i];
    for (let j = 1; j <= n; j++) current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return 1 - previous[n] / Math.max(m, n);
}

/// The teacher whose name is closest to the sheet's, when it's close enough.
export function suggestedTeacher(name, teachers) {
  const plain = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  let last, first;
  if (name.includes(",")) {
    [last, first] = [name.slice(0, name.indexOf(",")), name.slice(name.indexOf(",") + 1)].map(plain);
    first = first.split(" ").filter(Boolean)[0] ?? null;
  } else {
    const words = plain(name).split(" ").filter(Boolean);
    last = words.at(-1) ?? "";
    first = words.length > 1 ? words[0] : null;
  }
  let best = null;
  for (const teacher of teachers) {
    const [theirLast, theirFirst = ""] = teacher.split(",").map((part) => part.trim().toLowerCase());
    let score = similarity(last, theirLast);
    if (first) score = score * 0.7 + similarity(first, theirFirst.slice(0, first.length)) * 0.3;
    if (!best || score >= best.score) best = { teacher, score };
  }
  return best && best.score >= 0.7 ? best.teacher : null;
}

/// Sheet observers who match no observer in the data, with where each appears.
export function unmatchedObservers(records, data) {
  const known = new Set(districtObservers(data).map((n) => n.toLowerCase()));
  const found = new Map();
  for (const r of records) {
    const name = text(r.observer).trim();
    if (!name || known.has(shownObserver(data.settings, name).toLowerCase())) continue;
    const item = found.get(name) ?? { name, count: 0, campuses: new Map() };
    item.count += 1;
    if (r.campus) item.campuses.set(r.campus, (item.campuses.get(r.campus) ?? 0) + 1);
    found.set(name, item);
  }
  return [...found.values()].map((item) => ({ ...item, campuses: [...item.campuses].sort((a, b) => b[1] - a[1] || byName(a[0], b[0])).map(([campus]) => campus) }))
    .sort((a, b) => byName(a.name, b.name));
}
export const districtObservers = (data) => [...new Set([...data.observations, ...data.ttess].map((o) => o.observer).filter(Boolean))].sort(byName);

/// "Jordan Ellis" → "Ellis, Jordan", or a single last name (at the name's campuses first).
export function suggestedObserver(name, observers, local = []) {
  const parts = name.split(" ").filter(Boolean);
  if (parts.length >= 2 && !name.includes(",")) {
    const flipped = `${parts.at(-1)}, ${parts.slice(0, -1).join(" ")}`.toLowerCase();
    const match = observers.find((o) => o.toLowerCase() === flipped);
    if (match) return match;
  }
  const last = name.split(",")[0].trim().toLowerCase();
  const byLast = observers.filter((o) => o.toLowerCase().startsWith(`${last},`));
  if (byLast.length === 1) return byLast[0];
  const near = byLast.filter((o) => local.includes(o));
  return near.length === 1 ? near[0] : null;
}

/// Each uploaded cycle's campus, teacher, and observer as `settings` match them now (the app's
/// CycleSheet.matches), for `rematch_uploaded_cycles`.
export function cycleMatches(records, { data, settings, campuses, campus }) {
  const campusIDs = new Map(campuses.map((c) => [c.name, c.id]));
  const named = (name) => (name ? campus(name)?.name ?? name : "");
  const known = districtTeachers(data, named);
  return records.map((r) => {
    const written = r.campusWrittenAs ?? r.campus;
    const record = { ...r, campus: named(written) };
    // A match made under the campus's earlier name still counts.
    const matched = settings.teacherAliases?.[aliasKey(record.campus, r.teacher)] ?? settings.teacherAliases?.[aliasKey(r.campus, r.teacher)];
    return { id: r.id, campus_id: campusIDs.get(record.campus) ?? null, campus: record.campus, campus_written_as: record.campus === written ? null : written,
      teacher_employee_id: certainTeacherID(record, matched, known), observer: shownObserver(settings, r.observer) };
  });
}

/// Sends the cycles' matches after one changed, so the right people see them at once. Returns an
/// error, or null.
export async function rematchCycles({ supabase, district, data, settings }) {
  const { data: campuses, error } = await supabase.from("campuses").select("id, name, tea_number").eq("district_id", district.id);
  if (error) return error;
  const rows = cycleMatches(data.cycles, { data, settings, campuses: campuses ?? [], campus: campusMatcher(campuses ?? [], settings.campusMatches ?? {}) });
  for (let start = 0; start < rows.length; start += batchSize) {
    const { error: failed } = await supabase.rpc("rematch_uploaded_cycles", { p_district: district.id, p_rows: rows.slice(start, start + batchSize) });
    if (failed) return failed;
  }
  return null;
}

// MARK: Saved matches

async function savedMatches(supabase, district) {
  const { data, error } = await supabase.from("district_admin_settings").select("settings").eq("district_id", district.id);
  if (error) throw error;
  return data?.[0]?.settings?.fileMappings ?? [];
}

/// Saves the sheet's match or removes one, changing only `fileMappings` (the app's other kinds stay).
async function storeMatch(supabase, district, { save = null, removeID = null }) {
  let list = await savedMatches(supabase, district);
  list = list.filter((m) => m.id !== (save?.id ?? removeID));
  if (save) list.push(save);
  const { error } = await supabase.rpc("save_district_settings", {
    p_district: district.id, p_set: list.length ? { fileMappings: list } : {}, p_remove: list.length ? [] : ["fileMappings"], p_admin: true,
  });
  if (error) throw error;
}

// MARK: The card

export function cycleSheetCard({ supabase, district, data, changed }) {
  const preview = el("div");
  const saved = el("div");
  let editing = false;
  const input = el("input", { type: "file", accept: ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hidden: true });
  const fail = (message) => preview.replaceChildren(el("p", { className: "error", role: "alert" }, message));
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    preview.replaceChildren(el("p", { className: "muted" }, `Reading ${file.name}…`));
    try {
      const [rows, campusList, matches] = await Promise.all([
        fileRows(file), supabase.from("campuses").select("id, name, tea_number, included").eq("district_id", district.id), savedMatches(supabase, district)]);
      if (campusList.error) throw campusList.error;
      if (sheetHeader(rows) < 0) throw new Error("it's empty");
      const match = [...matches].reverse().find((m) => m.kind === "feedbackCycles" && fitsSheet(m, rows)) ?? null;
      show(rows, file.name, campusList.data ?? [], match);
    } catch (error) {
      fail(`Couldn't read ${file.name}: ${error.message ?? error}`);
    }
  });

  function show(rows, fileName, campuses, match) {
    const mapping = match ? structuredClone(match) : guessSheet(rows);
    let columnsChanged = !match;
    const headings = [...new Set(rows[sheetHeader(rows)].map((h) => text(h).trim()).filter(Boolean))];
    const body = el("div");
    const picker = (title, value, choose, optional = true) => el("label", { className: "column-pick" }, title,
      el("select", { onChange: (e) => { choose(e.target.value || null); columnsChanged = true; draw(); } },
        optional || value == null ? el("option", { value: "", selected: value == null }, "None") : null,
        headings.map((h) => el("option", { value: h, selected: value != null && headingKey(h) === headingKey(value) }, shortLabel(h)))));
    const set = (object, key) => (value) => { if (value == null) delete object[key]; else object[key] = value; };
    const person = (title, key) => (mapping[key].first != null || mapping[key].last != null
      ? [picker(`${title} First Name`, mapping[key].first ?? null, set(mapping[key], "first")), picker(`${title} Last Name`, mapping[key].last ?? null, set(mapping[key], "last"))]
      : [picker(title, mapping[key].full ?? null, set(mapping[key], "full"), key === "observer")]);
    const pickers = el("details", { open: !match || editing },
      el("summary", {}, "Columns"),
      el("div", { className: "column-picks" },
        // A match made in the app can give every row one campus, which has no column to choose.
        mapping.campus?.fixed ? null : picker("Campus", campusColumn(mapping), (value) => { if (value == null) delete mapping.campus; else mapping.campus = { column: { _0: value } }; }, false),
        person("Teacher", "teacher"), person("Observer", "observer"),
        fields.map(([key, title]) => picker(title, mapping.fieldColumns[key] ?? null, set(mapping.fieldColumns, key), key !== "observationDate"))),
      el("fieldset", { className: "match-checklist" }, el("legend", {}, "Notes (seen only by the district's admins)"),
        headings.map((h) => el("label", { className: "check" }, el("input", { type: "checkbox", checked: mapping.notes.includes(h), onChange: (e) => {
          mapping.notes = headings.filter((x) => (x === h ? e.target.checked : mapping.notes.includes(x)));
          columnsChanged = true;
          draw();
        } }), ` ${shortLabel(h)}`))));
    editing = false;
    let ticket = 0;
    const draw = async () => {
      const mine = ++ticket;
      const missing = missingChoices(mapping);
      if (missing.length) { body.replaceChildren(el("p", { className: "warning-text" }, `Choose the column for ${missing.join(", ")}.`)); return; }
      const read = readSheet(rows, mapping, district.name ?? "");
      if (!read.records.length) { body.replaceChildren(el("p", { className: "warning-text" }, "No feedback cycles were found with these columns.")); return; }
      body.replaceChildren(el("p", { className: "muted" }, "Checking what's changed…"));
      try {
        const records = matchCampuses(read.records, campusMatcher(campuses, data.settings.copies?.[0]?.campusMatches ?? {}));
        const made = await sheetRows(records, { district, data, campuses });
        const scope = { p_ids: made.map((r) => r.external_id), p_dates: records.map((r) => day(r.observationDate)) };
        const { data: check, error } = await supabase.rpc("finish_cycle_upload", { p_district: district.id, ...scope, p_dry_run: true });
        if (error) throw error;
        if (mine === ticket) ready({ records, made, scope, check, unreadableDates: read.unreadableDates });
      } catch (error) {
        if (mine === ticket) body.replaceChildren(el("p", { className: "error", role: "alert" }, `Couldn't check the sheet: ${error.message ?? error}`));
      }
    };

    function ready({ records, made, scope, check, unreadableDates }) {
      const missing = check?.missing ?? 0;
      const remove = el("input", { type: "checkbox" });
      const incomplete = records.filter((r) => r.observationDate == null || [r.observer, r.teacher, r.campus, r.actionStep].some((v) => !v.trim())).length;
      const status = el("p", { className: "muted", role: "status" });
      const progress = el("progress", { max: made.length, value: 0, hidden: true, "aria-label": "Upload progress" });
      // This upload's record: every change it makes is tagged with it, so it can be undone.
      const uploadID = crypto.randomUUID();
      const call = async (name, params) => {
        const { data: result, error } = await supabase.rpc(name, params);
        if (error) throw error;
        return result;
      };
      const upload = el("button", { type: "button", onClick: async () => {
        upload.disabled = true;
        progress.hidden = false;
        progress.value = 0;
        const totals = { added: 0, updated: 0, restored: 0 };
        try {
          if (columnsChanged) { await storeMatch(supabase, district, { save: mapping }); columnsChanged = false; }
          await call("start_upload", { p_district: district.id, p_upload: uploadID, p_files: { [fileName]: made.length } });
          for (let start = 0; start < made.length; start += batchSize) {
            status.textContent = `Saving ${Math.min(start + batchSize, made.length).toLocaleString()} of ${plural(made.length, "feedback cycle")}…`;
            const result = await call("upload_merge", { p_upload: uploadID, p_district: district.id, p_kind: "cycles", p_rows: made.slice(start, start + batchSize) });
            for (const key of Object.keys(totals)) totals[key] += result?.[key] ?? 0;
            progress.value = Math.min(start + batchSize, made.length);
          }
          const finished = await call("upload_finish", {
            p_upload: uploadID, p_district: district.id, p_kind: "cycles", p_ids: scope.p_ids, p_whole_files: [], p_forms: scope.p_dates, p_confirm: remove.checked });
          await call("end_upload", { p_upload: uploadID });
          const kept = finished?.needsReview && !remove.checked ? ` (${finished.missing.toLocaleString()} missing ones kept)` : "";
          alert(`Done. Feedback cycles: ${totals.added.toLocaleString()} added, ${totals.updated.toLocaleString()} updated, ${totals.restored.toLocaleString()} restored, ${(finished?.removed ?? 0).toLocaleString()} removed${kept}.`);
          await changed();
        } catch (error) {
          status.textContent = `Couldn't finish: ${error.message ?? error}. What was saved stays; upload the sheet again to finish.`;
          upload.disabled = false;
        }
      } }, "Upload");
      body.replaceChildren(...[
        el("p", {}, el("strong", {}, plural(records.length, "feedback cycle")), ` from ${fileName}.`),
        table([{ title: "Campus" }, { title: "Teacher" }, { title: "Observer" }, { title: "Observed" }, { title: "Action Step" }],
          records.slice(0, 5).map((r) => ({ cells: [r.campus || "–", r.teacher || "–", r.observer || "–", r.observationDate == null ? "–" : displayDate(new Date(r.observationDate * 1000)), r.actionStep || "–"] })),
          { limit: null, csv: false }),
        records.length > 5 ? el("p", { className: "muted small" }, `…and ${(records.length - 5).toLocaleString()} more.`) : null,
        unreadableDates ? el("p", { className: "warning-text" }, `${plural(unreadableDates, "date")} couldn't be read (a typo such as 10/26/20206, or a year before 2000) and will be left blank.`) : null,
        incomplete ? el("p", { className: "warning-text" }, `${plural(incomplete, "row")} ${incomplete === 1 ? "is" : "are"} missing an observation date, observer, teacher, campus, or action step.`) : null,
        !missing ? el("p", { className: "muted" }, "No feedback cycles would be removed.")
          : check.needsReview ? el("div", { className: "callout warning" },
            el("p", {}, el("strong", {}, `${missing.toLocaleString()} of the district's feedback cycles aren't in this sheet.`), " They may have been deleted from it, or its campuses, names, or action steps were rewritten. If the sheet was filtered, keep them."),
            el("label", { className: "check" }, remove, " Remove them"))
          : el("p", { className: "muted" }, `${plural(missing, "feedback cycle")} no longer in the sheet will be removed.`),
        el("div", { className: "settings-add" }, upload, el("button", { type: "button", className: "secondary", onClick: () => preview.replaceChildren() }, "Cancel")),
        progress, status].filter(Boolean));
    }

    preview.replaceChildren(pickers, body);
    draw();
  }

  async function refreshSaved() {
    const matches = (await savedMatches(supabase, district).catch(() => [])).filter((m) => m.kind === "feedbackCycles");
    saved.replaceChildren(...matches.map((match) => el("p", { className: "muted small" }, "Columns are matched. ",
      el("button", { type: "button", className: "link", onClick: () => { editing = true; input.click(); } }, "Edit…"), " ",
      el("button", { type: "button", className: "link destructive", onClick: async () => {
        if (!confirm("Remove the sheet's column match? Feedback cycles already uploaded stay; the next upload asks for its columns again.")) return;
        try { await storeMatch(supabase, district, { removeID: match.id }); } catch (error) { alert(`Couldn't remove it: ${error.message ?? error}`); }
        refreshSaved();
      } }, "Remove"))));
  }
  refreshSaved();

  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Feedback Cycles"),
      info("The district's feedback cycle tracker sheet, as a CSV or Excel file. Match its columns the first time. Each upload adds new cycles, updates ones that changed, and removes ones no longer in the sheet (a large number waits for you to confirm). Cycles from school years the sheet doesn't have stay. The sheet's notes are seen only by the district's admins. For a name that isn't certain, match it on Data Quality, and that teacher or observer sees the cycles.")),
    el("p", { className: "muted" }, data.cycles.length ? plural(data.cycles.length, "feedback cycle") : "No feedback cycles uploaded yet"),
    el("div", { className: "settings-add" }, input, el("button", { type: "button", className: "secondary", onClick: () => { editing = false; input.click(); } }, "Upload Tracker Sheet…")),
    preview, saved);
}
