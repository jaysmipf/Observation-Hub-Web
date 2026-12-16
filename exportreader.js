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
export const scoreJSON = (score) => (score === "N/A" ? { notObserved: {} } : { rating: { _0: score } });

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
export const clean = (cell) => {
  const text = String(cell ?? "").trim();
  return ["#name?", "#ref!", "#value!", "#div/0!", "#error!"].includes(text.toLowerCase()) ? "" : text;
};
/// Any non-empty cell selects an action step, except explicit no's.
export const isSelected = (cell) => { const v = clean(cell).toLowerCase(); return !!v && !["no", "false", "0", "n", "unchecked"].includes(v); };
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

// MARK: T-TESS exports

const dimensionCodes = ["1.1", "1.2", "1.3", "1.4", "2.1", "2.2", "2.3", "2.4", "2.5", "3.1", "3.2", "3.3"];

/// "DIMENSION 2.1 Achieving Expectations: …" → "2.1" (TTESSImporter.dimensionCode).
export function dimensionInHeading(heading) {
  const text = String(heading ?? "").trim();
  if (!text.toUpperCase().startsWith("DIMENSION ")) return null;
  const code = /^[\d.]*/.exec(text.slice("DIMENSION ".length))[0];
  return dimensionCodes.includes(code) ? code : null;
}

/// "Distinguished" … "Improvement Needed" (or "Needs Improvement") → 5 … 1 (TTESSRating(cell:)).
export function ratingFromCell(cell) {
  return ({ distinguished: 5, accomplished: 4, proficient: 3, developing: 2, "improvement needed": 1, "needs improvement": 1 })[String(cell ?? "").trim().toLowerCase()] ?? null;
}

const ttessHeader = (rows) => rows.slice(0, 10).findIndex((row) =>
  String(row[0] ?? "").trim().toLowerCase() === "evaluation id" && row.some((cell) => dimensionInHeading(cell)));

/// Whether rows are a T-TESS Observation export.
export function isTTESSExport(rows) { return ttessHeader(rows) >= 0; }

/// The retired T-TESS walkthrough form ("2.1 Achieving Expectations" headings), which the app refuses.
export function isRetiredTTESSForm(rows) {
  return rows.slice(0, 10).some((row) => String(row[0] ?? "").trim().toLowerCase() === "evaluation id"
    && row.some((cell) => dimensionCodes.includes(String(cell ?? "").trim().split(" ")[0])) && !row.some((cell) => dimensionInHeading(cell)));
}

/// The export's evaluations (TTESSImporter): the app's TTESSObservation JSON, `details` + `ratings`.
export function readTTESSExport(rows) {
  const header = ttessHeader(rows);
  if (header < 0) throw new Error("This isn't a T-TESS Observation export.");
  const headers = rows[header].map((h) => String(h ?? "").trim());
  const named = new Map();
  headers.forEach((h, index) => { if (!named.has(h.toLowerCase())) named.set(h.toLowerCase(), index); });
  // Each dimension: the cells after its heading, up to the next heading (at most 3).
  const headings = headers.map((h, index) => ({ index, code: dimensionInHeading(h) })).filter((h) => h.code);
  const columns = headings.map((h, position) => {
    const end = position + 1 < headings.length ? headings[position + 1].index : Math.min(h.index + 4, headers.length);
    return { code: h.code, from: h.index + 1, to: Math.min(end, h.index + 4) };
  });
  const evaluations = [];
  for (const row of rows.slice(header + 1)) {
    const value = (name) => { const index = named.get(name.toLowerCase()); return index == null ? "" : String(row[index] ?? "").trim(); };
    const id = value("Evaluation ID");
    if (!id) continue;
    const ratings = {};
    for (const { code, from, to } of columns) {
      for (let index = from; index < to && index < row.length; index++) {
        const rating = ratingFromCell(row[index]);
        if (rating) { ratings[code] = rating; break; }
      }
    }
    const date = parseDate(value("Date"));
    const details = {
      id, form: "Other", processName: value("Process Name"), staffFirstName: value("Staff First Name"), staffLastName: value("Staff Last Name"),
      employeeID: value("Employee ID"), subject: value("Subject"), gradeLevel: value("Grade Level"), additionalInfo: value("Additional Info"),
      formType: value("Form Type"), beginTime: value("Begin Time"), endTime: value("End Time"), documentStatus: value("Document Status"),
      evaluatorFirstName: value("Evaluator First Name"), evaluatorLastName: value("Evaluator Last Name"), evaluatorTitle: value("Evaluator Title"),
      school: value("School"), scores: {}, actionSteps: [], notes: "",
    };
    if (date) details.date = Math.round(date.getTime() / 1000);
    evaluations.push({ details, ratings });
  }
  return evaluations;
}

// MARK: Google Form walkthroughs

const walkthroughHeader = (rows) => rows.slice(0, 10).findIndex((row) => {
  const headings = new Set(row.map((c) => String(c ?? "").trim().toLowerCase()));
  return headings.has("teacher email address") && headings.has("observation date");
});

/// Whether rows are a Google Form walkthrough export (Teacher Email Address + Observation Date).
export function isWalkthroughForm(rows) { return walkthroughHeader(rows) >= 0; }

const gradeWords = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth"];
/// "3rd Grade" → "Third", "K" → "Kindergarten" (GradeName.eduphoria, after dropping "grade").
export function gradeName(text) {
  const trimmed = String(text ?? "").replace(/grade/gi, "").trim();
  const name = trimmed.toLowerCase();
  if (["k", "kg", "kinder", "kindergarten"].includes(name)) return "Kindergarten";
  if (["pk", "pre-k", "prek", "pre-kindergarten", "prekindergarten"].includes(name)) return "Pre-K";
  const digits = name.replace(/\D/g, "");
  const rest = name.replace(/\d/g, "").replace("grade", "").trim();
  const number = Number(digits);
  if (digits && number >= 1 && number <= 12 && ["", "st", "nd", "rd", "th"].includes(rest)) return gradeWords[number - 1];
  return trimmed;
}

/// SHA-256 of text as hex, with the browser's crypto (tests pass their own).
export async function sha256Hex(text) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const writtenText = (text) => { const t = String(text ?? "").trim(); return !t || ["n/a", "na", "none"].includes(t.toLowerCase()) ? null : t; };

/// The export's walkthroughs (WalkthroughFormImporter): the teacher's email as their ID, the
/// observer "First Last" → "Last, First", a stable `WF-` ID from the submission, and the written
/// next step and comments as notes.
export async function readWalkthroughForm(rows, { hash = sha256Hex } = {}) {
  const header = walkthroughHeader(rows);
  if (header < 0) throw new Error("This isn't a walkthrough form export (no Teacher Email Address column).");
  const headers = rows[header].map((h) => String(h ?? "").trim());
  const named = new Map();
  const lookForColumns = [];
  headers.forEach((h, index) => {
    if (!named.has(h.toLowerCase())) named.set(h.toLowerCase(), index);
    const lookFor = lookForFromHeader(h);
    if (lookFor && !lookForColumns.some((c) => c.lookFor === lookFor)) lookForColumns.push({ index, lookFor });
  });
  const observations = [];
  for (const row of rows.slice(header + 1)) {
    const value = (name) => { const index = named.get(name.toLowerCase()); return index == null ? "" : String(row[index] ?? "").trim(); };
    const email = value("Teacher Email Address").toLowerCase();
    const timestamp = value("Timestamp");
    const teacher = value("Teacher Name");
    if (!teacher && !email) continue;
    const scores = {};
    for (const { index, lookFor } of lookForColumns) {
      const score = scoreFromCell(row[index]);
      if (score != null) scores[lookFor] = scoreJSON(score);
    }
    const comma = teacher.indexOf(",");
    const [teacherLast, teacherFirst] = comma >= 0 ? [teacher.slice(0, comma).trim(), teacher.slice(comma + 1).trim()] : [teacher, ""];
    const observer = value("Observer Name");
    const space = observer.lastIndexOf(" ");
    const [observerLast, observerFirst] = space >= 0 ? [observer.slice(space + 1), observer.slice(0, space)] : [observer, ""];
    const subject = value("Subject");
    const next = writtenText(value("Next Action Step"));
    const notes = [["Previous Action Step", value("Previous Action Step")], ["Glow", value("Glow")], ["Grow", value("Grow")], ["Next Action Step", value("Next Action Step")]]
      .map(([label, text]) => { const t = writtenText(text); return t ? `${label}: ${t}` : null; }).filter(Boolean).join("\n");
    const key = [timestamp, email || teacher.toLowerCase(), value("Observation Date")].join("|");
    const id = `WF-${(await hash(key)).slice(0, 20)}`;
    const date = parseDate(value("Observation Date")) ?? parseDate(timestamp);
    const observation = {
      id, form: formFrom("", subject), processName: "Walkthrough Form", staffFirstName: teacherFirst, staffLastName: teacherLast, employeeID: email,
      subject, gradeLevel: gradeName(value("Grade")), additionalInfo: "", formType: "Walkthrough", beginTime: "", endTime: "", documentStatus: "",
      evaluatorFirstName: observerFirst, evaluatorLastName: observerLast, evaluatorTitle: "", school: value("Campus"), scores, actionSteps: [], notes,
    };
    if (date) observation.date = Math.round(date.getTime() / 1000);
    if (next) observation.nextActionStep = next;
    observations.push(observation);
  }
  return observations;
}
