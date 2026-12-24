// Match Columns on the website: other districts' observation files (Google Forms, other systems),
// read through a column match chosen once and saved with the district, exactly as the app's
// ColumnMapping and MappedObservationImporter (App/Import/ColumnMapping.swift). Matches are the
// app's own JSON (admin settings `columnMappings`), so one made on the website works in the app and
// the other way around. Columns are remembered by their headings, so a later file with its columns
// in another order still matches.

import { el, displayDate } from "./ui.js";
import { lookFors, fixed } from "./metrics.js";
import { normalize } from "./actionsteps.js";
import { parseDate } from "./teacherfiles.js";
import { displayName, firstLast } from "./names.js";
import {
  lookForFromHeader, scoreFromCell, scoreJSON, stepFromHeader, recognizeStep, formFrom, clean, isSelected, sha256Hex,
} from "./exportreader.js";

export const processPrefix = "Matched Columns: ";
export const isMappedProcess = (processName) => String(processName ?? "").startsWith(processPrefix);
export const headingKey = (heading) => String(heading ?? "").trim().toLowerCase();
const blank = (text) => !String(text ?? "").trim();

// MARK: The match

const nameColumns = (source) => [source?.full, source?.first, source?.last].filter((c) => c != null);
const nameIsSet = (source) => source?.full != null || source?.first != null || source?.last != null;
export const campusColumn = (mapping) => mapping.campus?.column?._0 ?? mapping.campus?.lookup?.column ?? null;
const campusTable = (mapping) => mapping.campus?.lookup?.table ?? {};
const stepsKind = (mapping) => Object.keys(mapping.steps ?? { none: {} })[0];
const stepColumns = (mapping) => mapping.steps?.names?._0 ?? [];

/// The headings a match reads (ColumnMapping.columns).
export function mappingColumns(mapping) {
  const all = new Set([mapping.observationID, mapping.date, mapping.time, mapping.teacherID, mapping.grade, mapping.subject, mapping.documentStatus].filter((c) => c != null));
  for (const c of [...nameColumns(mapping.teacher), ...nameColumns(mapping.observer)]) all.add(c);
  if (campusColumn(mapping) != null) all.add(campusColumn(mapping));
  for (const c of Object.values(mapping.lookFors ?? {})) all.add(c);
  for (const c of stepColumns(mapping)) all.add(c);
  for (const c of mapping.notes ?? []) all.add(c);
  return all;
}

/// What must be chosen before uploading.
export function missingChoices(mapping) {
  const list = [];
  if (mapping.date == null) list.push("Date");
  if (!nameIsSet(mapping.teacher)) list.push("Teacher");
  if (mapping.campus == null) list.push("Campus");
  if (!Object.keys(mapping.lookFors ?? {}).length) list.push("at least one look-for");
  return list;
}

/// Whether a match can read a file with these headings.
export function fits(mapping, headers) {
  const available = new Set(headers.map(headingKey));
  const columns = [...mappingColumns(mapping)];
  return columns.length > 0 && columns.every((c) => available.has(headingKey(c)));
}

/// The row with the headings: among the first 10, the one with the most non-empty cells (at least 3).
export function headingRow(rows) {
  let best = -1, most = -1;
  rows.slice(0, 10).forEach((row, index) => {
    const count = row.filter((c) => !blank(c)).length;
    if (count > most) { most = count; best = index; }
  });
  return most >= 3 ? best : null;
}

/// The saved match for a file: the most recent one whose columns it has.
export function matchFor(mappings, rows) {
  const header = headingRow(rows);
  if (header == null) return null;
  return [...mappings].reverse().find((m) => fits(m, rows[header])) ?? null;
}

/// "Math Classroom Observation Tool (Responses) - Form Responses 1.csv" → "Math Classroom Observation Tool".
export function nameForFile(fileName) {
  let name = String(fileName ?? "").replace(/\.[^./]*$/, "");
  for (const cut of [" (Responses)", " - Form Responses"]) {
    const at = name.indexOf(cut);
    if (at >= 0) name = name.slice(0, at);
  }
  return name.trim();
}

/// A short label for a heading: a Google Form grid's bracketed part, at most 70 characters.
export function shortLabel(heading) {
  let text = String(heading ?? "").trim();
  const open = text.indexOf("["), close = text.lastIndexOf("]");
  if (open >= 0 && close > open) text = text.slice(open + 1, close);
  text = text.replaceAll("\n", " ");
  return text.length > 70 ? `${text.slice(0, 69)}…` : text;
}

const isStepColumnHeading = (heading) => !headingKey(heading).startsWith("action step") && recognizeStep(heading) != null;

/// An empty match in the app's shape.
export function emptyMapping(name = "") {
  return { id: crypto.randomUUID().toUpperCase(), name, teacher: { order: "Decide by Comma" }, observer: { order: "Decide by Comma" }, lookFors: {}, steps: { none: {} }, notes: [] };
}

/// The best first guess for a file's headings (ColumnMapping.guess).
export function guessMapping(headers, fileName = "") {
  const mapping = emptyMapping(nameForFile(fileName));
  const named = headers.filter((h) => !blank(h));
  const find = (names, excluding = []) => {
    for (const name of names) { const match = named.find((h) => headingKey(h) === name); if (match != null) return match; }
    for (const name of names) {
      const match = named.find((h) => { const k = headingKey(h); return k.includes(name) && !excluding.some((x) => k.includes(x)) && k.length < 60; });
      if (match != null) return match;
    }
    return null;
  };
  const set = (key, value) => { if (value != null) mapping[key] = value; };
  set("observationID", find(["evaluation id", "observation id"]));
  set("date", find(["observation date", "date of observation", "date", "observed on"], ["pre-conference", "viewed"]) ?? find(["timestamp"]));
  set("time", find(["begin time", "start time", "time in"]));
  const teacherFirst = find(["staff first name", "teacher first name"]), teacherLast = find(["staff last name", "teacher last name"]);
  if (teacherFirst != null && teacherLast != null) mapping.teacher = { first: teacherFirst, last: teacherLast, order: "Decide by Comma" };
  else { const full = find(["teacher name", "teacher", "staff name", "staff"], ["email", "id"]); if (full != null) mapping.teacher = { full, order: "Decide by Comma" }; }
  set("teacherID", find(["employee id", "teacher id", "staff id", "teacher email address", "teacher email"]));
  const observerFirst = find(["evaluator first name", "observer first name"]), observerLast = find(["evaluator last name", "observer last name"]);
  if (observerFirst != null && observerLast != null) mapping.observer = { first: observerFirst, last: observerLast, order: "Decide by Comma" };
  else { const full = find(["observer name", "observer", "evaluator name", "evaluator", "coach"], ["email", "title"]); if (full != null) mapping.observer = { full, order: "Decide by Comma" }; }
  const campus = find(["school", "campus", "school name", "campus name"]);
  if (campus != null) mapping.campus = { column: { _0: campus } };
  set("grade", find(["grade level", "grade"]));
  set("subject", find(["subject", "content area", "content"]));
  set("documentStatus", find(["document status"]));
  for (const heading of named) {
    const lookFor = lookForFromHeader(heading);
    if (lookFor && mapping.lookFors[lookFor] == null) mapping.lookFors[lookFor] = heading;
  }
  if (named.some((h) => stepFromHeader(h) != null || isStepColumnHeading(h))) mapping.steps = { yesColumns: {} };
  else {
    const columns = named.filter((h) => { const k = headingKey(h); return k.includes("action step") && !["detail", "note", "previous"].some((x) => k.includes(x)); });
    mapping.steps = columns.length ? { names: { _0: columns } } : { none: {} };
  }
  mapping.notes = named.filter((h) => {
    const k = headingKey(h);
    return ["observation notes", "notes", "praise", "area of growth", "glow", "grow", "feedback", "action step details", "action step: notes"].includes(k)
      || (k.includes("notes") && k.length < 40);
  });
  return mapping;
}

// MARK: Reading a file

const splitLastFirst = (name) => {
  const comma = name.indexOf(",");
  return comma >= 0 ? [name.slice(0, comma).trim(), name.slice(comma + 1).trim()] : [name, ""];
};
const splitFirstLast = (name) => {
  const trimmed = name.trim();
  const space = trimmed.lastIndexOf(" ");
  return space < 0 ? [trimmed, ""] : [trimmed.slice(space + 1), trimmed.slice(0, space)];
};

const ordinalGrades = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth"];
/// GradeName.eduphoria: "9", "9th", "Grade 9" → "Ninth"; K and Pre-K; anything else as written.
export function eduphoriaGrade(grade) {
  const trimmed = String(grade ?? "").trim();
  const name = trimmed.toLowerCase();
  if (["k", "kg", "kinder", "kindergarten"].includes(name)) return "Kindergarten";
  if (["pk", "pre-k", "prek", "pre-kindergarten", "prekindergarten"].includes(name)) return "Pre-K";
  const digits = name.replace(/\D/g, "");
  const rest = name.replace(/\d/g, "").replaceAll("grade", "").trim();
  const number = Number(digits);
  if (digits && Number.isInteger(number) && number >= 1 && number <= 12 && ["", "st", "nd", "rd", "th"].includes(rest)) return ordinalGrades[number - 1];
  return trimmed;
}

/// Step names in a cell: one, or several separated by commas, semicolons, or line breaks; a whole
/// cell naming one step stays whole, in case a name has a comma.
export function stepNames(cell) {
  const text = String(cell ?? "").trim();
  if (!text || ["n/a", "na", "none", "no"].includes(text.toLowerCase())) return [];
  const parts = text.split(/[,;\n]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1 && parts.some((p) => recognizeStep(p) == null) && recognizeStep(text) != null) return [text];
  return parts;
}

/// The roster's names, for an Employee ID when a file has only names (RosterNames): the same campus
/// first; anywhere in the district only when one teacher has that name.
function rosterNames(roster) {
  const byName = new Map();
  const key = (last, first) => `${normalize(last)}|${normalize(first)}`;
  for (const entry of roster ?? []) {
    if (blank(entry.name) || !entry.employeeID) continue;
    const [last, first] = entry.name.includes(",") ? splitLastFirst(entry.name) : splitFirstLast(entry.name);
    const k = key(last, first);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push({ campus: entry.campus ?? "", id: entry.employeeID });
  }
  return (last, first, campus) => {
    const matches = byName.get(key(last, first));
    if (!matches) return null;
    const here = matches.find((m) => m.campus.toLowerCase() === campus.toLowerCase());
    if (here) return here.id;
    const ids = new Set(matches.map((m) => m.id));
    return ids.size === 1 ? [...ids][0] : null;
  };
}

const teacherKey = (last, first, campus) => "name:" + [last, first, campus].map((p) => p.trim().toLowerCase()).join("|");
const dayKey = (date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

/// An observation file read through a match (MappedObservationImporter.read): its observations in
/// the app's ClassroomObservation JSON, and a report of what was skipped or guessed.
export async function readMapped(rows, mapping, { fileName = "", districtName = "", roster = [], hash = sha256Hex } = {}) {
  const header = headingRow(rows);
  if (header == null) throw new Error(`${fileName} has no row of column headings.`);
  const headers = rows[header];
  const index = new Map();
  headers.forEach((h, column) => { const k = headingKey(h); if (!index.has(k)) index.set(k, column); });
  // The standard "Yes" columns, skipping a set the title row marks "Previous Action Step".
  const yesColumns = [];
  if (stepsKind(mapping) === "yesColumns") {
    const groups = header > 0 ? rows[header - 1] : [];
    let group = "";
    headers.forEach((heading, column) => {
      if (column < groups.length && !blank(groups[column])) group = String(groups[column]).toLowerCase();
      if (group.includes("previous action step") || lookForFromHeader(heading)) return;
      const step = recognizeStep(heading);
      if (step) yesColumns.push({ column, step });
    });
  }
  const report = { skippedRows: 0, unreadableDates: 0, unknownSteps: {}, builtIDs: 0, teachersWithoutID: 0, rosterMatches: 0 };
  const rosterID = rosterNames(roster);
  const seenIDs = new Map();
  const processName = processPrefix + mapping.name;
  const observations = [];
  for (const row of rows.slice(header + 1)) {
    const value = (heading) => { if (heading == null) return ""; const column = index.get(headingKey(heading)); return column == null || column >= row.length ? "" : clean(row[column]); };
    if (!row.some((c) => !blank(c))) continue;
    const name = (source) => {
      if (source?.first != null || source?.last != null) return [value(source.last), value(source.first)];
      const full = value(source?.full);
      if (source?.order === "Last, First") return splitLastFirst(full);
      if (source?.order === "First Last") return splitFirstLast(full);
      return full.includes(",") ? splitLastFirst(full) : splitFirstLast(full);
    };
    const [teacherLast, teacherFirst] = name(mapping.teacher);
    const dateText = value(mapping.date);
    if ((!teacherLast && !teacherFirst) || !dateText) { report.skippedRows += 1; continue; }
    const date = parseDate(dateText);
    if (!date) report.unreadableDates += 1;
    const [observerLast, observerFirst] = name(mapping.observer);
    let campus = "";
    if (mapping.campus?.column) campus = value(mapping.campus.column._0);
    else if (mapping.campus?.fixed) campus = mapping.campus.fixed._0 || districtName;
    else if (mapping.campus?.lookup) { const v = value(mapping.campus.lookup.column); campus = mapping.campus.lookup.table?.[v] ?? v; }

    const scores = {};
    for (const [lookFor, heading] of Object.entries(mapping.lookFors ?? {})) {
      const score = scoreFromCell(value(heading));
      if (score != null && lookFors.some((l) => l.name === lookFor)) scores[lookFor] = scoreJSON(score);
    }
    const steps = [];
    const add = (step) => { if (!steps.some((s) => s.phase === step.phase && s.name === step.name)) steps.push({ phase: step.phase, name: step.name }); };
    if (stepsKind(mapping) === "yesColumns") {
      for (const { column, step } of yesColumns) if (column < row.length && isSelected(clean(row[column]))) add(step);
    } else if (stepsKind(mapping) === "names") {
      for (const column of stepColumns(mapping)) {
        for (const part of stepNames(value(column))) {
          const step = recognizeStep(part);
          if (step) add(step);
          else report.unknownSteps[part] = (report.unknownSteps[part] ?? 0) + 1;
        }
      }
    }
    const notes = (mapping.notes ?? []).map((heading) => {
      const text = value(heading);
      return !text || ["n/a", "na", "none"].includes(text.toLowerCase()) ? null : `${shortLabel(heading)}: ${text}`;
    }).filter(Boolean).join("\n");

    // Teachers without an ID get it from the roster by name, or are told apart by name and campus.
    let employeeID = value(mapping.teacherID);
    if (employeeID.includes("@")) employeeID = employeeID.toLowerCase();
    if (!employeeID) {
      const id = rosterID(teacherLast, teacherFirst, campus);
      if (id) { employeeID = id; report.rosterMatches += 1; }
    }
    if (!employeeID) { report.teachersWithoutID += 1; employeeID = teacherKey(teacherLast, teacherFirst, campus); }

    let id = value(mapping.observationID);
    if (!id) {
      const key = [date ? dayKey(date) : dateText, value(mapping.time), employeeID, `${observerLast}, ${observerFirst}`.toLowerCase(), campus.toLowerCase()].join("|");
      const base = `MC-${(await hash(key)).slice(0, 20)}`;
      const count = seenIDs.get(base) ?? 0;
      seenIDs.set(base, count + 1);
      id = count === 0 ? base : `${base}-${count + 1}`;
      report.builtIDs += 1;
    }
    const subject = value(mapping.subject);
    let form = formFrom(fileName, subject);
    if (form === "Other") form = "Content Agnostic";
    const observation = {
      id, form, processName, staffFirstName: teacherFirst, staffLastName: teacherLast, employeeID,
      subject, gradeLevel: eduphoriaGrade(value(mapping.grade)), additionalInfo: "", formType: "Walkthrough",
      beginTime: value(mapping.time), endTime: "", documentStatus: value(mapping.documentStatus),
      evaluatorFirstName: observerFirst, evaluatorLastName: observerLast, evaluatorTitle: "", school: campus, scores, actionSteps: steps, notes,
    };
    if (date) observation.date = Math.round(date.getTime() / 1000);
    observations.push(observation);
  }
  return { observations, report };
}

/// Sentences about a read, for the preview and the upload (Report.notes).
export function reportNotes(report) {
  const list = [];
  if (report.skippedRows > 0) list.push(`${report.skippedRows} ${report.skippedRows === 1 ? "row was" : "rows were"} skipped (no teacher or date).`);
  if (report.unreadableDates > 0) list.push(`${report.unreadableDates} ${report.unreadableDates === 1 ? "date" : "dates"} couldn't be read.`);
  const unknown = Object.keys(report.unknownSteps).sort();
  if (unknown.length) {
    const names = unknown.slice(0, 3).map((n) => `“${n}”`);
    const listed = names.length > 1 ? `${names.slice(0, -1).join(", ")}${names.length > 2 ? "," : ""} and ${names.at(-1)}` : names[0];
    list.push(`Action steps not in the Action Step Guides were left out: ${listed}${unknown.length > 3 ? ` and ${unknown.length - 3} more` : ""}.`);
  }
  return list;
}

/// Two reports added together.
export function addReports(a, b) {
  if (!a) return b;
  const unknownSteps = { ...a.unknownSteps };
  for (const [k, n] of Object.entries(b.unknownSteps)) unknownSteps[k] = (unknownSteps[k] ?? 0) + n;
  return {
    skippedRows: a.skippedRows + b.skippedRows, unreadableDates: a.unreadableDates + b.unreadableDates, unknownSteps,
    builtIDs: a.builtIDs + b.builtIDs, teachersWithoutID: a.teachersWithoutID + b.teachersWithoutID, rosterMatches: a.rosterMatches + b.rosterMatches,
  };
}

/// A match without its empty choices, as the app encodes it (optional keys left out).
export function cleanedMapping(mapping) {
  const copy = structuredClone(mapping);
  for (const key of ["observationID", "date", "time", "teacherID", "grade", "subject", "documentStatus", "campus"]) if (copy[key] == null) delete copy[key];
  for (const source of [copy.teacher, copy.observer]) for (const key of ["full", "first", "last"]) if (source[key] == null) delete source[key];
  if (copy.campus?.lookup && !Object.keys(copy.campus.lookup.table ?? {}).length) copy.campus = { column: { _0: copy.campus.lookup.column } };
  return copy;
}

// MARK: Saved matches

/// The district's saved matches, read fresh from its admin settings.
export async function savedMappings(supabase, district) {
  const { data, error } = await supabase.from("district_admin_settings").select("settings").eq("district_id", district.id);
  if (error) throw error;
  return data?.[0]?.settings?.columnMappings ?? [];
}

/// Saves a match (replacing one with its ID or name), or removes one, changing only `columnMappings`.
export async function storeMapping(supabase, district, { save = null, removeID = null }) {
  let list = await savedMappings(supabase, district);
  if (save) list = [...list.filter((m) => m.id !== save.id && m.name !== save.name), cleanedMapping(save)];
  if (removeID) list = list.filter((m) => m.id !== removeID);
  const { error } = await supabase.rpc("save_district_settings", {
    p_district: district.id, p_set: list.length ? { columnMappings: list } : {}, p_remove: list.length ? [] : ["columnMappings"], p_admin: true,
  });
  if (error) throw error;
}

// MARK: The Match Columns window

/// Lets the admin match a file's columns (the app's MatchColumnsSheet). Resolves with the match to
/// save, or null when cancelled.
export function matchColumnsSheet({ rows, fileName, mapping = null, districtName = "", roster = [], campusNames = [] }) {
  return new Promise((resolve) => {
    const header = headingRow(rows);
    const headers = rows[header].map((h) => String(h ?? "")).filter((h) => !blank(h));
    const editing = mapping != null;
    let current = editing ? { ...structuredClone(mapping), lookFors: { ...(mapping.lookFors ?? {}) } } : guessMapping(rows[header], fileName);
    const twoColumns = Object.fromEntries(["teacher", "observer"].map((k) => [k, current[k].full == null && (current[k].first != null || current[k].last != null)]));
    const dialog = el("dialog", { className: "observation-sheet grouped match-columns", "aria-label": "Match Columns" });
    const body = el("div", { className: "observation-body" });
    const previewBox = el("div", { className: "group" });
    const finish = (result) => { dialog.close(); dialog.remove(); resolve(result); };
    const saveButton = el("button", { type: "button", onClick: () => {
      if (blank(current.name)) current.name = nameForFile(fileName);
      finish(cleanedMapping(current));
    } }, "Save and Upload");
    const listID = `campus-names-${Math.random().toString(36).slice(2)}`;
    const campusList = el("datalist", { id: listID }, campusNames.map((n) => el("option", { value: n })));

    const columnSelect = (label, value, change) => el("select", { "aria-label": label, onChange: (e) => { change(e.target.value || null); render(); } },
      el("option", { value: "", selected: value == null }, "Not in This File"),
      headers.map((h) => el("option", { value: h, selected: h === value, title: h }, shortLabel(h))));
    const row = (label, control) => el("label", { className: "group-row match-row" }, el("span", {}, label), control);
    const section = (title, rowsInside, footer) => [el("h4", {}, title), el("div", { className: "group" }, rowsInside), footer ? el("p", { className: "group-footer" }, footer) : null].filter(Boolean);
    const column = (label, key) => row(label, columnSelect(label, current[key] ?? null, (v) => { current[key] = v; }));
    const checklist = (selection, change) => el("div", { className: "group-row match-checklist" },
      headers.map((h) => el("label", { className: "check", title: h },
        el("input", { type: "checkbox", checked: selection.includes(h), onChange: (e) => {
          change(e.target.checked ? [...selection, h] : selection.filter((s) => s !== h));
          render();
        } }), ` ${shortLabel(h)}`)));

    const nameSection = (title, key, extra, footer) => {
      const source = current[key];
      const two = twoColumns[key];
      const kind = el("select", { "aria-label": `${title} name`, onChange: (e) => {
        twoColumns[key] = e.target.value === "two";
        current[key] = twoColumns[key] ? { order: source.order, first: null, last: null } : { order: source.order, full: null };
        render();
      } }, el("option", { value: "one", selected: !two }, "One Column"), el("option", { value: "two", selected: two }, "First and Last Columns"));
      const rowsInside = [row("Name", kind)];
      if (two) {
        rowsInside.push(row("First Name", columnSelect("First Name", source.first ?? null, (v) => { source.first = v; })));
        rowsInside.push(row("Last Name", columnSelect("Last Name", source.last ?? null, (v) => { source.last = v; })));
      } else {
        rowsInside.push(row(`${title} Name`, columnSelect(`${title} Name`, source.full ?? null, (v) => { source.full = v; })));
        rowsInside.push(row("Written As", el("select", { "aria-label": "Written As", onChange: (e) => { source.order = e.target.value; render(); } },
          ["Decide by Comma", "Last, First", "First Last"].map((o) => el("option", { value: o, selected: source.order === o }, o)))));
      }
      if (extra) rowsInside.push(extra);
      return section(title, rowsInside, footer);
    };

    const campusSection = () => {
      const fixed = current.campus?.fixed != null;
      const chosen = campusColumn(current);
      const table = campusTable(current);
      const setColumn = (col, newTable) => {
        current.campus = col == null ? null : Object.keys(newTable).length ? { lookup: { column: col, table: newTable } } : { column: { _0: col } };
      };
      const rowsInside = [row("Campus Comes From", el("select", { "aria-label": "Campus Comes From", onChange: (e) => {
        current.campus = e.target.value === "fixed" ? { fixed: { _0: "" } } : null;
        render();
      } }, el("option", { value: "column", selected: !fixed }, "A Column"), el("option", { value: "fixed", selected: fixed }, "Same for Every Row")))];
      if (fixed) {
        rowsInside.push(row("Campus", el("input", { type: "text", list: listID, value: current.campus.fixed._0, placeholder: "Campus name, or leave blank for the district's name",
          onInput: (e) => { current.campus = { fixed: { _0: e.target.value } }; refreshPreview(); } })));
      } else {
        rowsInside.push(row("Campus Column", columnSelect("Campus Column", chosen, (v) => setColumn(v, {}))));
        if (chosen != null) {
          const at = rows[header].findIndex((h) => headingKey(h) === headingKey(chosen));
          const values = [...new Set(rows.slice(header + 1).map((r) => String(r[at] ?? "").trim()).filter(Boolean))]
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(0, 40);
          const k = headingKey(chosen);
          const open = Object.keys(table).length > 0 || (!k.includes("campus") && !k.includes("school"));
          rowsInside.push(el("details", { className: "group-row match-values", open },
            el("summary", {}, Object.keys(table).length ? `Campus Names for Each Value (${Object.keys(table).length} set)` : "Campus Names for Each Value"),
            values.map((v) => row(v, el("input", { type: "text", list: listID, value: table[v] ?? "", placeholder: `Same as “${v}”`, onInput: (e) => {
              const updated = { ...campusTable(current) };
              if (blank(e.target.value)) delete updated[v]; else updated[v] = e.target.value;
              setColumn(chosen, updated);
              refreshPreview();
            } })))));
        }
      }
      return section("Campus", rowsInside,
        "Choose the file's campus column. If it has none, choose a column such as Grade Level and type the campus for each value, or use the same campus (or the district's name) for every row. A value left blank keeps its own text.");
    };

    const stepsSection = () => {
      const kind = stepsKind(current);
      const rowsInside = [row("Action Steps", el("select", { "aria-label": "Action Steps", onChange: (e) => {
        current.steps = e.target.value === "yesColumns" ? { yesColumns: {} }
          : e.target.value === "names" ? { names: { _0: headers.filter((h) => headingKey(h).includes("action step") && !headingKey(h).includes("detail")) } } : { none: {} };
        render();
      } }, [["none", "Not in This File"], ["yesColumns", "One Column per Step, Marked “Yes”"], ["names", "Columns with Step Names"]]
        .map(([value, title]) => el("option", { value, selected: kind === value }, title))))];
      if (kind === "names") rowsInside.push(checklist(stepColumns(current), (list) => { current.steps = { names: { _0: list } }; }));
      return section("Action Steps", rowsInside,
        "Step names are matched to the Action Step Guides; several in one cell can be separated by commas. A phase written in the cell is used, otherwise the guides'.");
    };

    let previewTicket = 0;
    async function refreshPreview() {
      const missing = missingChoices(current);
      saveButton.disabled = missing.length > 0;
      const ticket = ++previewTicket;
      if (missing.length) {
        const list = missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}` : missing[0];
        previewBox.replaceChildren(el("p", { className: "group-row warning-text" }, `Choose ${list} to see a preview.`));
        return;
      }
      try {
        const { observations, report } = await readMapped(rows, { ...current, name: current.name || nameForFile(fileName) }, { fileName, districtName, roster });
        if (ticket !== previewTicket) return;
        const items = observations.slice(0, 5).map((o) => {
          const scored = Object.values(o.scores).filter((s) => s.rating).map((s) => s.rating._0);
          const average = scored.length ? fixed(scored.reduce((a, b) => a + b, 0) / scored.length) : "Not Set";
          const teacher = firstLast(displayName(`${o.staffLastName}, ${o.staffFirstName}`));
          const observer = o.evaluatorLastName ? `Observed by ${firstLast(displayName(`${o.evaluatorLastName}, ${o.evaluatorFirstName}`))}` : "No observer";
          return el("div", { className: "group-row match-preview" },
            el("strong", {}, `${teacher} · ${o.school || "No campus"}`),
            el("span", { className: "muted small" }, [o.date ? displayDate(new Date(o.date * 1000)) : "Date not read", observer, o.gradeLevel, o.subject].filter(Boolean).join(" · ")),
            el("span", { className: "muted small" }, `${scored.length} scored look-fors · average ${average}${o.actionSteps.length ? ` · ${o.actionSteps.map((s) => s.name).join("; ")}` : ""}`));
        });
        const notes = reportNotes(report).map((n) => el("p", { className: "group-row warning-text" }, n));
        if (report.rosterMatches > 0) notes.push(el("p", { className: "group-row muted" }, `${report.rosterMatches.toLocaleString()} observations' teachers were found on the Teacher Roster by name.`));
        if (report.teachersWithoutID > 0) notes.push(el("p", { className: "group-row muted" }, roster.length
          ? `${report.teachersWithoutID.toLocaleString()} observations' teachers aren't on the Teacher Roster by that name, so they're told apart by name and campus.`
          : "No Teacher ID: teachers are told apart by name and campus. Upload a Teacher Roster with names to match them to Employee IDs."));
        previewBox.replaceChildren(el("p", { className: "group-row" }, `${observations.length.toLocaleString()} observations will be read.`), ...items, ...notes);
      } catch (error) {
        if (ticket === previewTicket) previewBox.replaceChildren(el("p", { className: "group-row muted" }, `The file couldn't be read with these choices. ${error.message ?? ""}`));
      }
    }

    function render() {
      const scroll = body.scrollTop;
      body.replaceChildren(
        el("p", { className: "muted" }, editing
          ? `Change how ${fileName}'s columns match. Saving uploads this file with the new choices.`
          : `${fileName} isn't in the standard layout. Match its columns once; later uploads of this kind of file are read by themselves.`),
        el("div", { className: "group" }, row("Name", editing
          ? el("span", {}, current.name)
          : el("input", { type: "text", value: current.name, placeholder: "Name for this kind of file", onInput: (e) => { current.name = e.target.value; } }))),
        el("p", { className: "group-footer" }, editing
          ? "The name can't change, since it marks the observations uploaded with this match."
          : "T-TESS evaluations in another layout are uploaded in the app for now."),
        ...section("Observation", [column("Date", "date"), column("Time", "time"), column("Observation ID", "observationID"),
          column("Grade", "grade"), column("Subject", "subject"), column("Document Status", "documentStatus")],
          "Without an Observation ID, each observation's ID is built from its date, time, teacher, observer, and campus."),
        ...nameSection("Teacher", "teacher", column("Teacher ID", "teacherID"),
          "Without a Teacher ID (an Employee ID or email), teachers are told apart by name and campus, and tiers and the roster can't attach to them."),
        ...nameSection("Observer", "observer"),
        ...campusSection(),
        ...section("Look-Fors", lookFors.map((l) => row(l.name, columnSelect(l.name, current.lookFors[l.name] ?? null, (v) => {
          if (v == null) delete current.lookFors[l.name]; else current.lookFors[l.name] = v;
        }))), "Scores 1–4; N/A and blanks are left out of averages. Leave a look-for as Not in This File when the form doesn't have it (often Classroom Culture)."),
        ...stepsSection(),
        ...section("Notes", [checklist(current.notes ?? [], (list) => { current.notes = list; })],
          "Chosen columns are kept together as the observation's notes, each with its column's name; teachers see them once the observation is released."),
        el("h4", {}, "Preview"), previewBox,
        campusList);
      body.scrollTop = scroll;
      refreshPreview();
    }

    dialog.append(
      el("header", { className: "sheet-header" },
        el("button", { type: "button", className: "secondary", onClick: () => finish(null) }, "Cancel"),
        el("h3", {}, "Match Columns"), saveButton),
      body);
    dialog.addEventListener("cancel", (e) => { e.preventDefault(); finish(null); });
    document.body.append(dialog);
    render();
    dialog.showModal();
  });
}
