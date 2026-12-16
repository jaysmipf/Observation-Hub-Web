// Reading observation exports in the browser, exactly as the app does, so the website can upload
// them (Data Imports › Observation Exports). Ports of the app's EduphoriaImporter (the standard
// export), LookFor(header:), LookForScore(cell:), ActionStep(header:) and recognize, and
// ObservationForm(fileName:processName:); then the corrections the app makes before merging:
// action steps under the guide's exact name (ActionStepCategoryMap.correcting) and campus names
// matched to the district's campuses (CampusMatcher). Records are the app's ClassroomObservation
// JSON: every non-optional key, optional ones left out when empty, dates in seconds.

import { lookFors } from "./metrics.js";
import { guideSteps, guidePhases, aliases } from "./guides.js";
import { normalize } from "./actionsteps.js";
import { parseDate } from "./teacherfiles.js";
import { comparable } from "./userlist.js";

// MARK: Look-fors and scores

/// "Routines: …", or a Google Form grid's "Question … [Routines: …]" → "Routines"; null otherwise.
export function lookForFromHeader(header) {
  const text = String(header ?? "");
  const open = text.indexOf("[");
  if (open > 0) {
    const inside = text.slice(open + 1).split("]")[0];
    const match = lookForFromHeader(inside);
    if (match) return match;
  }
  const key = text.split(":")[0].trim().toLowerCase();
  return lookFors.find((l) => l.name.toLowerCase() === key)?.name ?? null;
}

/// "3", "3 - Frequently", "Frequently/Almost Always (3)" → 3; "N/A", "Not Observed", other words →
/// "N/A" (not observed); blank → null.
export function scoreFromCell(cell) {
  const text = String(cell ?? "").trim();
  if (!text) return null;
  const lower = text.toLowerCase();
  if (lower.startsWith("n/a") || lower === "na" || lower.startsWith("not observed")) return "N/A";
  const first = Number(text[0]);
  if (Number.isInteger(first) && first >= 1 && first <= 4) return first;
  const number = Number(text);
  if (text !== "" && !isNaN(number) && number >= 1 && number <= 4) return Math.round(number);
  const paren = /\(\s*([1-4])\s*\)/.exec(text);
  if (paren) return Number(paren[1]);
  return "N/A";
}

/// The app's LookForScore JSON.
const scoreJSON = (score) => (score === "N/A" ? { notObserved: {} } : { rating: { _0: score } });

// MARK: Action steps

const phaseFromPrefix = (prefix) => ({
  internalization: "Instructional Internalization", implementation: "Instructional Implementation",
  delivery: "Instructional Delivery", instructional: "Instructional Delivery",
})[String(prefix).toLowerCase()] ?? null;

const guideNames = new Map(guideSteps.map(([name]) => [normalize(name), name]));
const candidates = [...guideNames.keys(), ...Object.keys(aliases)];
const defaultPhase = (key) => guidePhases[guideNames.get(key)] ?? guidePhases[guideNames.get(aliases[key])] ?? null;

/// "Internalization: Plan Critical Routines and Procedures" → { phase, name }; null for other headings.
export function stepFromHeader(header) {
  const text = String(header ?? "");
  const colon = text.indexOf(":");
  if (colon < 0) return null;
  const phase = phaseFromPrefix(text.slice(0, colon).trim());
  const name = text.slice(colon + 1).trim();
  return phase && name ? { phase, name } : null;
}

/// A guide step named anywhere in a heading or cell (the app's ActionStep.recognize): the longest
/// guide name (or known misspelling) found; the phase from the text when it names one, else the guide's.
export function recognizeStep(text) {
  const direct = stepFromHeader(text);
  if (direct) return direct;
  const key = normalize(String(text ?? ""));
  if (!key) return null;
  const padded = ` ${key} `;
  const match = candidates.filter((c) => padded.includes(` ${c} `)).sort((a, b) => b.length - a.length)[0];
  if (!match) return null;
  const guideKey = aliases[match] ?? match;
  const before = padded.slice(0, padded.indexOf(` ${match} `)).split(" ").map(phaseFromPrefix).filter(Boolean);
  return { phase: before.at(-1) ?? defaultPhase(guideKey) ?? "Instructional Delivery", name: guideNames.get(guideKey) ?? String(text).trim() };
}

/// The step under the guide's exact name (ActionStepCategoryMap.correcting): a guide step, a known
/// misspelling, or one matched in Data Quality (`stepMatches`); the written name kept in `writtenAs`.
export function correctStep(step, stepMatches = {}) {
  const written = step.writtenAs ?? step.name;
  const key = normalize(written);
  const target = stepMatches[key] ?? (guideNames.has(key) ? key : aliases[key]);
  const official = target ? guideNames.get(target) : null;
  const result = { phase: step.phase, name: official ?? written };
  if (official && official !== written) result.writtenAs = written;
  return result;
}

// MARK: Forms and cells

/// The form, from the file name and process name (ObservationForm(fileName:processName:)).
export function formFrom(fileName, processName) {
  const text = `${fileName} ${processName}`.toLowerCase();
  if (text.includes("agnostic")) return "Content Agnostic";
  if (text.includes("comprehension")) return "Comprehension";
  if (text.includes("foundation")) return "Foundational Skills";
  if (text.includes("math")) return "Math";
  return "Other";
}

/// A cell without surrounding spaces, blank for spreadsheet errors ("#NAME?", "#REF!", …).
const clean = (cell) => {
  const text = String(cell ?? "").trim();
  return ["#name?", "#ref!", "#value!", "#div/0!", "#error!"].includes(text.toLowerCase()) ? "" : text;
};
/// Any non-empty cell selects an action step, except explicit no's.
const isSelected = (cell) => { const v = clean(cell).toLowerCase(); return !!v && !["no", "false", "0", "n", "unchecked"].includes(v); };
const otherNoteColumns = ["observation notes", "praise", "area of growth", "glow", "grow"];

// MARK: The standard export

/// Whether rows are a standard export: "Evaluation ID" in column A within the first 10 rows.
export function isStandardExport(rows) {
  return headerIndex(rows) >= 0;
}
const headerIndex = (rows) => rows.slice(0, 10).findIndex((row) => String(row[0] ?? "").trim().toLowerCase() === "evaluation id");

/// The export's observations (the app's EduphoriaImporter).
export function readStandardExport(rows, fileName) {
  const header = headerIndex(rows);
  if (header < 0) throw new Error(`${fileName} isn't an observation export: no "Evaluation ID" column.`);
  const headers = rows[header].map((h) => String(h ?? "").trim());
  const groups = header > 0 ? rows[header - 1] : [];
  const named = new Map(), lookForColumns = [], stepColumns = [], noteColumns = [];
  let group = "";
  headers.forEach((heading, index) => {
    const label = String(groups[index] ?? "").trim();
    if (label) group = label.toLowerCase();
    const key = heading.toLowerCase();
    if (!named.has(key)) named.set(key, index);
    if (key.startsWith("action step: notes")) noteColumns.push({ index, label: null });
    else if (otherNoteColumns.includes(key)) noteColumns.push({ index, label: heading });
    else {
      const lookFor = lookForFromHeader(heading);
      if (lookFor && !lookForColumns.some((c) => c.lookFor === lookFor)) lookForColumns.push({ index, lookFor });
      else if (!lookFor) {
        const step = recognizeStep(heading);
        if (step && !group.includes("previous action step")) stepColumns.push({ index, step });
      }
    }
  });
  const value = (row, name) => { const index = named.get(name.toLowerCase()); return index == null ? "" : clean(row[index]); };

  const observations = [];
  for (const row of rows.slice(header + 1)) {
    const id = value(row, "Evaluation ID");
    if (!id) continue;
    const scores = {};
    for (const { index, lookFor } of lookForColumns) {
      const score = scoreFromCell(row[index]);
      if (score != null) scores[lookFor] = scoreJSON(score);
    }
    const steps = [];
    for (const { index, step } of stepColumns) {
      if (isSelected(row[index]) && !steps.some((s) => s.phase === step.phase && s.name === step.name)) steps.push({ ...step });
    }
    const notes = noteColumns.map(({ index, label }) => { const text = clean(row[index]); return text ? (label ? `${label}: ${text}` : text) : null; })
      .filter(Boolean).join("\n");
    const processName = value(row, "Process Name");
    const date = parseDate(value(row, "Date"));
    const observation = {
      id, form: formFrom(fileName, processName), processName,
      staffFirstName: value(row, "Staff First Name"), staffLastName: value(row, "Staff Last Name"), employeeID: value(row, "Employee ID"),
      subject: value(row, "Subject"), gradeLevel: value(row, "Grade Level"), additionalInfo: value(row, "Additional Info"), formType: value(row, "Form Type"),
      beginTime: value(row, "Begin Time"), endTime: value(row, "End Time"), documentStatus: value(row, "Document Status"),
      evaluatorFirstName: value(row, "Evaluator First Name"), evaluatorLastName: value(row, "Evaluator Last Name"), evaluatorTitle: value(row, "Evaluator Title"),
      school: value(row, "School"), scores, actionSteps: steps, notes,
    };
    if (date) observation.date = Math.round(date.getTime() / 1000);
    observations.push(observation);
  }
  return observations;
}

// MARK: Before merging

/// Campus names matched to the district's campuses (CampusMatcher): an admin's match (TEA number,
/// or "" to leave it as written) first, else the one campus whose `comparable` name is the same.
export function campusMatcher(campuses, campusMatches = {}) {
  const byNumber = new Map(campuses.filter((c) => c.tea_number).map((c) => [c.tea_number, c]));
  const byComparable = new Map(), ambiguous = new Set();
  for (const c of campuses) {
    const key = comparable(c.name);
    if (byComparable.has(key)) ambiguous.add(key); else byComparable.set(key, c);
  }
  for (const key of ambiguous) byComparable.delete(key);
  return (written) => {
    const key = String(written).toLowerCase().split(/\s+/).filter(Boolean).join(" ");
    if (key in campusMatches) return campusMatches[key] ? byNumber.get(campusMatches[key]) ?? null : null;
    return byComparable.get(comparable(written)) ?? null;
  };
}

/// The app's corrections before a merge: action steps under the guide's names (two spellings of a
/// step in one observation count once) and campuses under their official names, keeping what the
/// file wrote (`writtenAs`, `schoolWrittenAs`).
export function correctObservation(observation, { stepMatches = {}, campus = null } = {}) {
  const copy = { ...observation };
  const seen = new Set();
  copy.actionSteps = observation.actionSteps.map((s) => correctStep(s, stepMatches)).filter((s) => {
    const id = `${s.phase}|${s.name}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  if (campus) {
    const written = observation.schoolWrittenAs ?? observation.school;
    const match = written ? campus(written) : null;
    copy.school = match?.name ?? written;
    if (match && match.name !== written) copy.schoolWrittenAs = written; else delete copy.schoolWrittenAs;
  }
  return copy;
}
