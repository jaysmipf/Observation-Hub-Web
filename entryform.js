// Entering an observation on the website (the app's ObservationEntryView): TEA's form with the
// teacher, form, date and times, grade and subject, the teacher's previous action steps, each
// look-for scored N/A or 1–4 with the companion guide's descriptions, one optional next action
// step (from the form's guide, or written), feedback for the teacher, and private notes.
// Drafts save to Observation Hub as you go; Submit makes the observation count. Records are
// written exactly as the app writes them (same row IDs and JSON), so the app reads them too.

import { el, showNote, doneNote } from "./ui.js";
import { observationForms } from "./forms.js";
import { lookFors } from "./metrics.js";
import { compareValues } from "./filters.js";
import { firstLast, displayName } from "./names.js";
import { storage } from "./storage.js";
import { isMine } from "./cycledetail.js";
import { assigneeName, personLabel } from "./cycles.js";
import { observationContext } from "./observe.js";
import { schoolYearDates, dateProblem, isStandInName, fileTeacherNames } from "./helpers.js";

const guideKey = "observationHubShowsCompanionGuide";
const idPrefix = "APP-";
const processName = "Entered in Observation Hub";
const defaultMinutes = 15;
const typicalGrades = ["Pre-K", "Kindergarten", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth"];
const typicalSubjects = ["English Language Arts", "Reading", "Math", "Science", "Social Studies"];
const categories = ["Learning Environment", "Instructional Delivery", "Monitoring & Responding to Student Learning"];
const phases = ["Instructional Internalization", "Instructional Implementation", "Instructional Delivery"];

// MARK: Records as the app writes them

/// "01:20:37 PM", as the exports (and the app) write times.
export function timeText(date) {
  const pad = (n) => String(n).padStart(2, "0");
  const hour = date.getHours() % 12 || 12;
  return `${pad(hour)}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${date.getHours() < 12 ? "AM" : "PM"}`;
}

/// "01:20:37 PM" → "13:20" for a time input; "" when unreadable.
export function inputTime(text) {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)$/i.exec(String(text ?? "").trim());
  if (!match) return "";
  let hour = Number(match[1]) % 12;
  if (match[3].toUpperCase() === "PM") hour += 12;
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

/// "13:20" → "01:20:00 PM".
export function fromInputTime(value) {
  const [hour, minute] = value.split(":").map(Number);
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return timeText(date);
}

/// A new observation (the app's ClassroomObservation.newEntry): today, starting now and ending
/// 15 minutes later, as a draft by this observer ("Last, First").
export function newEntry({ observer, personID, now = new Date() }) {
  const [last = "", first = ""] = String(observer ?? "").split(",").map((part) => part.trim());
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  return {
    id: idPrefix + crypto.randomUUID().toUpperCase(),
    form: "Content Agnostic", processName, formType: "Walkthrough",
    staffFirstName: "", staffLastName: "", employeeID: "", subject: "", gradeLevel: "", additionalInfo: "",
    date: day.getTime() / 1000, beginTime: timeText(now), endTime: timeText(new Date(now.getTime() + defaultMinutes * 60000)),
    documentStatus: "", evaluatorFirstName: first, evaluatorLastName: last, evaluatorTitle: "", school: "",
    scores: {}, actionSteps: [], notes: "",
    entry: { status: "draft", observerPersonID: personID ? String(personID).toUpperCase() : undefined, praise: "", areaOfGrowth: "" },
  };
}

/// The app's RemoteRows.rowID: a v5-style UUID from SHA-256 of "kind|district|key", the same
/// on every device, so the app and the website write the same row.
export async function rowID(kind, district, key) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${kind}|${String(district).toLowerCase()}|${key}`)));
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/// Notes are about the teacher's practice; a student's name would make them student records.
const studentNamesHint = () => el("p", { className: "muted small" }, "Leave out students' names. Describe them instead, like “a student at the back table.”");

/// "Praise: …\n\nArea of Growth: …", the feedback the teacher sees.
export function feedbackToTeacher(entry) {
  return [["Praise", entry.praise], ["Area of Growth", entry.areaOfGrowth]]
    .map(([title, text]) => [title, String(text ?? "").trim()]).filter(([, text]) => text)
    .map(([title, text]) => `${title}: ${text}`).join("\n\n");
}

/// "What How: how", a written next action step.
export function writtenStepText(entry) {
  const what = String(entry.writtenStep?.what ?? "").trim();
  const how = String(entry.writtenStep?.how ?? "").trim();
  if (!what) return null;
  return how ? `${what} How: ${how}` : what;
}

/// The form's look-fors still without an answer: each needs N/A or 1–4 before submitting (the app's
/// `unanswered`). `saved`: a submitted observation being changed keeps the blanks it already had.
export function unansweredLookFors(record, names, saved = null) {
  const keepsBlanks = saved != null && saved.form === record.form;
  return names.filter((name) => record.scores?.[name] == null && (!keepsBlanks || saved.scores?.[name] != null));
}

/// "Choose N/A or 1–4 for Routines and Pacing.", or how many are left when there are more than three.
export function answersNeeded(names) {
  if (!names.length) return null;
  if (names.length > 3) return `Choose N/A or 1–4 for every look-for. ${names.length} still need an answer.`;
  const list = names.length < 3 ? names.join(" and ") : `${names[0]}, ${names[1]}, and ${names[2]}`;
  return `Choose N/A or 1–4 for ${list}.`;
}

const scoreNeeded = "at least one look-for score";

/// What's still needed before submitting, besides an answer for each look-for (a next action step is optional).
export function missingForSubmit(record) {
  const missing = [];
  if (!record.employeeID) missing.push("a teacher");
  if (!Object.values(record.scores ?? {}).some((score) => score?.rating?._0 != null)) missing.push(scoreNeeded);
  return missing;
}

/// The submitted record (the app's store.submit).
export function submitted(record, now = new Date()) {
  const entry = { ...record.entry, status: "submitted", submittedAt: record.entry.submittedAt ?? now.getTime() / 1000 };
  const result = { ...record, entry, documentStatus: "Not Viewable" };
  const step = writtenStepText(entry);
  if (step) result.nextActionStep = step; else delete result.nextActionStep;
  return result;
}

function dayString(seconds) {
  const date = new Date(seconds * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/// Saves the record (and its private notes) to Observation Hub, as the app's sync would.
async function saveRecord(supabase, { record, privateNotes, district, personID, campusID }) {
  const id = await rowID("observation", district.id, record.id);
  const { notes, ...rest } = record;
  const payload = { ...rest, notes: "" };
  const feedback = record.entry.status === "draft" ? "" : feedbackToTeacher(record.entry);
  const { error } = await supabase.from("observations").upsert({
    id, district_id: district.id, deleted_at: null, campus_id: campusID ?? null, source: "app", external_id: record.id,
    teacher_employee_id: record.employeeID, observed_on: record.date != null ? dayString(record.date) : null,
    released: record.entry.status === "released", removed_on: null, feedback_to_teacher: feedback, payload,
    entry_status: record.entry.status, created_by: personID, observer_person_id: personID,
  }, { onConflict: "id" });
  if (error) return error;
  const noteID = await rowID("observation-note", district.id, record.id);
  const body = String(privateNotes ?? "").trim();
  const note = body
    ? await supabase.from("private_notes").upsert({ id: noteID, district_id: district.id, deleted_at: null, target_kind: "observation", target_id: id, author_id: personID, body }, { onConflict: "id" })
    : await supabase.from("private_notes").update({ deleted_at: new Date().toISOString() }).eq("id", noteID).is("deleted_at", null);
  return note.error ?? null;
}

/// Right after submitting: the teacher can't see it yet, so releasing is offered (the app's
/// Observation Submitted alert). True for Release to Teacher.
function offerRelease(name) {
  return new Promise((resolve) => {
    const node = el("dialog", { className: "welcome", "aria-labelledby": "offer-release-title" });
    const finish = (releases) => { node.close(); node.remove(); resolve(releases); };
    node.append(
      el("h3", { id: "offer-release-title" }, "Observation Submitted"),
      el("p", { className: "muted" }, `${name || "The teacher"} can't see it yet. Release it now, or open it later and choose Release to Teacher at the top. A released observation can't be changed.`),
      el("div", { className: "dialog-buttons" },
        el("button", { type: "button", className: "secondary", onClick: () => finish(false) }, "Not Now"),
        el("button", { type: "button", onClick: () => finish(true) }, "Release to Teacher")));
    node.addEventListener("cancel", (event) => { event.preventDefault(); finish(false); });
    document.body.append(node);
    node.showModal();
  });
}

// MARK: The form

/// The teachers to choose from: everyone observed and on the roster, by name.
function teachers(data) {
  const byID = new Map();
  for (const o of data.observations) {
    if (!o.employeeID || byID.has(o.employeeID)) continue;
    const raw = o.raw ? [o.raw.staffLastName, o.raw.staffFirstName].filter(Boolean).join(", ") : o.teacher;
    byID.set(o.employeeID, { employeeID: o.employeeID, name: raw, campus: o.school });
  }
  for (const entry of data.settings.roster ?? []) {
    if (!entry.employeeID || byID.has(entry.employeeID)) continue;
    byID.set(entry.employeeID, { employeeID: entry.employeeID, name: entry.name || entry.employeeID, campus: entry.campus });
  }
  // Someone with only an ID so far takes the name any file gives them.
  const unnamed = [...byID.values()].filter((t) => isStandInName(t.name, t.employeeID));
  if (unnamed.length) {
    const newest = (list) => [...list].sort((a, b) => (b.date ?? 0) - (a.date ?? 0)).map((o) => ({ employeeID: o.employeeID, name: o.teacher }));
    const names = fileTeacherNames(data.settings.roster ?? [], newest(data.observations.filter((o) => !o.raw?.entry)), newest(data.ttess ?? []));
    for (const t of unnamed) t.name = names.get(t.employeeID) ?? t.employeeID;
  }
  return [...byID.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/// The teacher's open cycles this person can complete with a follow-up observation.
function openCycles(data, employeeID, personID, ownID) {
  return data.cycles.filter((raw) => raw.cycle && raw.cycle.teacherEmployeeID === employeeID
    && !raw.cycle.followUpOn && raw.cycle.observationID !== ownID && isMine(raw.cycle, personID))
    .sort((a, b) => (b.observationDate ?? 0) - (a.observationDate ?? 0)).map((raw) => raw.cycle);
}

const dayOf = (value) => (typeof value === "string" ? new Date(`${value}T00:00:00`) : value == null ? null : new Date(value * 1000));
const sameDay = (a, b) => (a && b ? a.toDateString() === b.toDateString() : !a && !b);
const sameText = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();

/// The previous steps grouped into observations (same day and observer), each with its feedback
/// cycle (same day and step); open cycles of this person's are listed even when older than the
/// newest steps. Newest first, like the app's PreviousActionSteps.visits.
function previousVisits(steps, records, keepsUnmatched) {
  const visits = [];
  for (const step of steps) {
    const visit = visits.find((v) => sameDay(v.date, step.date) && sameText(v.observer, step.observer));
    if (!visit) visits.push({ date: step.date, observer: step.observer, steps: [step.name], record: null });
    else if (!visit.steps.some((name) => sameText(name, step.name))) visit.steps.push(step.name);
  }
  const ordered = [...records].sort((a, b) => Number(keepsUnmatched(b.cycle)) - Number(keepsUnmatched(a.cycle)));
  for (const record of ordered) {
    const date = dayOf(record.cycle.observedOn ?? record.observationDate);
    const visit = visits.find((v) => !v.record && sameDay(v.date, date) && v.steps.some((name) => sameText(name, record.cycle.actionStep)));
    if (visit) visit.record = record;
    else if (keepsUnmatched(record.cycle)) {
      visits.push({ date, observer: record.observer ? displayName(record.observer) : "", steps: [record.cycle.actionStep], record });
    }
  }
  return visits.map((visit, index) => ({ visit, index }))
    .sort((a, b) => ((b.visit.date?.getTime() ?? 0) - (a.visit.date?.getTime() ?? 0)) || a.index - b.index)
    .map(({ visit }) => visit);
}

function latestOf(data, employeeID) {
  return data.observations.filter((o) => o.employeeID === employeeID).sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))[0] ?? null;
}

function choices(values, typical, current, key) {
  const found = new Set(values.map((v) => String(v ?? "").trim()).filter(Boolean));
  const all = found.size ? found : new Set(typical);
  if (current) all.add(current);
  return [...all].sort((a, b) => compareValues(key, a, b));
}

/// The form's look-fors in order; Classroom Culture after the other Learning Environment ones
/// when the district uses it.
function formLookFors(form, withCulture) {
  const list = [...(observationForms.forms.find((f) => f.form === form)?.lookFors ?? [])];
  const culture = observationForms.optionalLookFors.find((l) => l.lookFor === "Classroom Culture");
  if (withCulture && culture) {
    const category = (name) => lookFors.find((l) => l.name === name)?.category;
    let after = -1;
    list.forEach((l, index) => { if (category(l.lookFor) === "Learning Environment") after = index; });
    list.splice(after + 1, 0, culture);
  }
  return list;
}

/// Shows the form in `host`, for a new observation or one of the observer's drafts or
/// submitted ones. `done` returns to Observations (after a refresh when something saved).
/// `teacher` ({ employeeID, name, campus }): a new observation starts with this teacher chosen (This Week's Observe).
export function showEntryForm(host, { data, supabase, district, personID, observer, existing = null, privateNotes = "", teacher = null, done, release }) {
  let record = existing ? structuredClone(existing) : null;
  let notesText = privateNotes;
  let saved = record ? JSON.stringify([record, notesText]) : "";
  let changed = false;
  let campuses = null;
  let saveTimer = null;
  let saving = Promise.resolve();
  /// Look-fors left blank when submitting: marked until they're answered.
  let unanswered = [];
  const lookForRows = new Map();
  const status = el("p", { className: "muted", role: "status" });
  const withCulture = (data.settings.copies ?? []).some((copy) => copy.classroomCulture === true);
  const teacherList = teachers(data);
  const grades = choices(data.observations.map((o) => o.grade), typicalGrades, record?.gradeLevel, "grade");
  const subjects = choices(data.observations.map((o) => o.subject), typicalSubjects, record?.subject, "subject");

  if (!record) {
    record = newEntry({ observer, personID });
  }
  const isDraft = () => record.entry.status === "draft";

  async function campusID(name) {
    if (!name) return null;
    campuses ??= (await supabase.from("campuses").select("id, name").eq("district_id", district.id)).data ?? [];
    return campuses.find((c) => c.name === name)?.id ?? null;
  }

  function save() {
    const snapshot = JSON.stringify([record, notesText]);
    if (snapshot === saved) return saving;
    // Not sent until it has a teacher (an observer's role may cover only some campuses or teachers).
    if (!record.employeeID) { status.textContent = "Choose a teacher to save this draft."; return saving; }
    saving = saving.then(async () => {
      status.textContent = "Saving…";
      const error = await saveRecord(supabase, { record, privateNotes: notesText, district, personID, campusID: await campusID(record.school) });
      if (error) {
        status.textContent = `Couldn't save: ${error.message ?? error}`;
        return error;
      }
      saved = snapshot;
      changed = true;
      status.textContent = isDraft() ? `Draft saved ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Saved";
      return null;
    });
    return saving;
  }

  /// Drafts save a moment after each change.
  function edited() {
    if (!isDraft()) { status.textContent = "Unsaved changes"; return; }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 1500);
  }

  async function leave() {
    clearTimeout(saveTimer);
    if (isDraft()) await save();
    done(changed);
  }

  // Teacher, form, date, times, grade, subject
  const teacherInput = el("input", { type: "search", list: "entry-teachers", placeholder: "Search by name, campus, or employee ID", "aria-label": "Teacher",
    value: record.employeeID ? `${record.staffLastName}${record.staffFirstName ? ", " + record.staffFirstName : ""} · ${record.school} · ${record.employeeID}` : "" });
  const teacherOptions = el("datalist", { id: "entry-teachers" }, teacherList.map((t) => el("option", { value: `${t.name} · ${t.campus} · ${t.employeeID}` })));
  const formSelect = el("select", { "aria-label": "Form" }, observationForms.forms.map((f) => el("option", { value: f.form, selected: f.form === record.form }, f.title)));
  const option = (value, current) => el("option", { value, selected: value === current }, value || "Not Set");
  const gradeSelect = el("select", { "aria-label": "Grade" }, ["", ...grades].map((g) => option(g, record.gradeLevel)));
  const subjectSelect = el("select", { "aria-label": "Subject" }, ["", ...subjects].map((s) => option(s, record.subject)));
  // In the current school year; a submitted observation keeps the date it has.
  const dates = schoolYearDates();
  const savedDay = existing && !isDraft() && existing.date != null ? dayString(existing.date) : null;
  const dayProblem = () => dateProblem(dateInput.value, dates, savedDay);
  const dateNote = el("span", { className: "small", role: "alert" });
  const dateInput = el("input", { type: "date", min: dates.min, max: dates.max, "aria-label": "Date", value: record.date != null ? dayString(record.date) : "" });
  const startInput = el("input", { type: "time", "aria-label": "Start Time", value: inputTime(record.beginTime) });
  const endInput = el("input", { type: "time", "aria-label": "End Time", value: inputTime(record.endTime) });

  teacherInput.addEventListener("change", () => {
    const id = teacherInput.value.split(" · ").pop();
    const teacher = teacherList.find((t) => t.employeeID === id);
    if (!teacher) return;
    const [last = "", first = ""] = teacher.name.split(",").map((part) => part.trim());
    record.employeeID = teacher.employeeID;
    record.staffLastName = last;
    record.staffFirstName = first;
    const latest = latestOf(data, teacher.employeeID);
    record.school = teacher.campus || latest?.school || record.school;
    if (latest) {
      if (!record.gradeLevel && latest.grade) { record.gradeLevel = latest.grade; ensureOption(gradeSelect, latest.grade); }
      if (!record.subject && latest.subject) { record.subject = latest.subject; ensureOption(subjectSelect, latest.subject); }
      if (observationForms.forms.some((f) => f.form === latest.form)) { record.form = latest.form; formSelect.value = latest.form; renderLookFors(); renderSteps(); }
    }
    gradeSelect.value = record.gradeLevel;
    subjectSelect.value = record.subject;
    title.textContent = firstLast(displayName(teacher.name)) || "New Observation";
    // A new observation of a teacher with an open cycle of yours follows up on the newest one, unless unchecked.
    const open = openCycles(data, teacher.employeeID, personID, record.id);
    if (open.length) record.entry.followUpCycleID = open[0].id; else delete record.entry.followUpCycleID;
    loadPreviousSteps();
    edited();
  });
  function ensureOption(select, value) {
    if (![...select.options].some((o) => o.value === value)) select.append(el("option", { value }, value));
  }
  formSelect.addEventListener("change", () => { record.form = formSelect.value; renderLookFors(); renderSteps(); edited(); });
  gradeSelect.addEventListener("change", () => { record.gradeLevel = gradeSelect.value; edited(); });
  subjectSelect.addEventListener("change", () => { record.subject = subjectSelect.value; edited(); });
  dateInput.addEventListener("change", () => {
    dateNote.textContent = dayProblem() ?? "";
    if (!dateInput.value || dayProblem()) return;
    record.date = new Date(`${dateInput.value}T00:00:00`).getTime() / 1000;
    edited();
  });
  startInput.addEventListener("change", () => {
    if (!startInput.value) return;
    // An end time still 15 minutes after the start moves with it.
    const minutes = (value) => { const [h, m] = value.split(":").map(Number); return h * 60 + m; };
    const oldStart = inputTime(record.beginTime);
    if (!endInput.value || (oldStart && minutes(endInput.value) - minutes(oldStart) === defaultMinutes)) {
      const end = minutes(startInput.value) + defaultMinutes;
      endInput.value = `${String(Math.floor(end / 60) % 24).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
      record.endTime = fromInputTime(endInput.value);
    }
    record.beginTime = fromInputTime(startInput.value);
    edited();
  });
  endInput.addEventListener("change", () => { if (endInput.value) { record.endTime = fromInputTime(endInput.value); edited(); } });

  const field = (label, control) => el("label", { className: "entry-field" }, el("span", {}, label), control);
  const title = el("h3", {}, record.employeeID ? firstLast(displayName([record.staffLastName, record.staffFirstName].filter(Boolean).join(", "))) : "New Observation");
  const header = el("section", { className: "card" }, title,
    el("div", { className: "entry-grid" },
      field("Teacher", el("span", {}, teacherInput, teacherOptions)), field("Form", formSelect), field("Date", el("span", {}, dateInput, dateNote)),
      field("Start Time", startInput), field("End Time", endInput), field("Grade", gradeSelect), field("Subject", subjectSelect)));

  // Previous action steps
  const previous = el("section", { className: "card", hidden: true });
  async function loadPreviousSteps() {
    if (!record.employeeID) { previous.hidden = true; return; }
    const employeeID = record.employeeID;
    const local = data.observations.filter((o) => o.employeeID === employeeID && o.id !== record.id)
      .flatMap((o) => [...o.actionSteps.map((s) => ({ date: o.date, name: s.name, observer: o.observer })),
        ...(o.actionSteps.length === 0 && o.nextActionStep ? [{ date: o.date, name: o.nextActionStep, observer: o.observer }] : [])]);
    const { data: rows } = await supabase.rpc("previous_action_steps", { p_district: district.id, p_employee: employeeID, p_limit: 5 });
    if (record.employeeID !== employeeID) return;
    const remote = (rows ?? []).flatMap((row) => {
      const date = row.observed_on ? new Date(`${row.observed_on}T00:00:00`) : null;
      const observer = row.observer ? displayName(row.observer) : "";
      const steps = (row.action_steps ?? []).map((s) => ({ date, name: s.name, observer }));
      return steps.length ? steps : row.next_action_step ? [{ date, name: row.next_action_step, observer }] : [];
    });
    const seen = new Set();
    const steps = [...local, ...remote].sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))
      .filter((s) => { const key = `${s.date?.toDateString()}|${s.name}`; return !seen.has(key) && seen.add(key); }).slice(0, 5);
    previous.hidden = false;
    const records = data.cycles.filter((raw) => raw.cycle && raw.cycle.teacherEmployeeID === employeeID && raw.cycle.observationID !== record.id);
    const canFollowUp = (cycle) => !cycle.followUpOn && isMine(cycle, personID);
    const visits = previousVisits(steps, records, canFollowUp);
    const medium = (date) => date?.toLocaleDateString(undefined, { dateStyle: "medium" }) ?? "No Date";
    const status = (raw) => {
      const cycle = raw.cycle;
      const parts = [record.entry.followUpCycleID === cycle.id ? "This observation is its follow-up"
        : cycle.followUpOn ? `Followed up ${medium(dayOf(cycle.followUpOn))}`
        : cycle.feedbackOn ? `Feedback given ${medium(dayOf(cycle.feedbackOn))}, waiting on follow-up`
        : "Feedback not given yet"];
      if (!cycle.followUpOn) parts.push(isMine({ assignedTo: cycle.assignedTo }, personID) ? "Assigned to you" : `Assigned to ${assigneeName(raw, data)}`);
      return parts.join(" · ");
    };
    const details = (visit) => el("div", { className: "previous-visit" },
      el("div", {}, el("strong", {}, medium(visit.date)), visit.observer ? el("span", { className: "muted" }, ` ${visit.observer}`) : null),
      ...visit.steps.map((name) => el("div", {}, name)),
      visit.record ? el("div", { className: "muted small" }, status(visit.record)) : null);
    const row = (visit) => {
      const cycle = visit.record?.cycle;
      if (!cycle || !canFollowUp(cycle)) return el("li", {}, details(visit));
      return el("li", {}, el("label", { className: "check follow-up-toggle" },
        details(visit),
        el("span", { className: "follow-up-switch" },
          el("input", { type: "checkbox", checked: record.entry.followUpCycleID === cycle.id, "aria-label": "This observation is the follow-up", onChange: (event) => {
            if (event.target.checked) record.entry.followUpCycleID = cycle.id;
            else if (record.entry.followUpCycleID === cycle.id) delete record.entry.followUpCycleID;
            loadPreviousSteps();
            edited();
          } }), "Follow-Up")));
    };
    const followable = visits.some((visit) => visit.record && canFollowUp(visit.record.cycle));
    previous.replaceChildren(el("h3", {}, "Previous Action Steps"),
      visits.length ? el("ul", { className: "previous-steps" }, visits.map(row)) : el("p", { className: "muted" }, "No action steps yet."),
      el("p", { className: "muted" }, followable
        ? "The teacher's latest observations with action steps. If this observation follows up on one, check its Follow-Up box; that completes its feedback cycle when you submit."
        : "The teacher's latest observations with action steps, for reference."));
  }

  // Look-fors
  let showsGuide = storage.getItem(guideKey) !== "0";
  const guideToggle = el("label", { className: "check" },
    el("input", { type: "checkbox", checked: showsGuide, onChange: (event) => {
      showsGuide = event.target.checked;
      storage.setItem(guideKey, showsGuide ? "1" : "0");
      renderLookFors();
    } }), "Show the companion guide");
  const lookForHost = el("div");
  function scoreValue(name) {
    const score = record.scores[name];
    if (!score) return null;
    return score.rating?._0 ?? 0;
  }
  function renderLookFors() {
    const list = formLookFors(record.form, withCulture);
    const category = (name) => lookFors.find((l) => l.name === name)?.category;
    lookForHost.replaceChildren(...categories.map((name) => {
      const items = list.filter((l) => category(l.lookFor) === name);
      if (!items.length) return null;
      return el("section", { className: "card" }, el("h3", {}, name), items.map((guide) => lookForRow(guide)));
    }));
  }
  /// A look-for's score: with the companion guide shown, the guide's 1–4 boxes (and N/A) are
  /// the choices; hidden, a plain N/A 1–4 control. Choosing the chosen box again clears it.
  function lookForRow(guide) {
    const needed = el("p", { className: "error small" }, "Choose N/A or 1–4.");
    const group = `score-${guide.lookFor.replace(/\W+/g, "-")}`;
    const host = el("div", { className: "score-choices" });
    const choose = (value) => {
      const current = scoreValue(guide.lookFor);
      if (current === value && showsGuide) delete record.scores[guide.lookFor];
      else record.scores[guide.lookFor] = value === 0 ? { notObserved: {} } : { rating: { _0: value } };
      fill();
      edited();
    };
    function fill() {
      const chosen = scoreValue(guide.lookFor);
      needed.hidden = chosen != null || !unanswered.includes(guide.lookFor);
      if (showsGuide) {
        host.replaceChildren(el("div", { className: "guide-levels", role: "radiogroup", "aria-label": `${guide.lookFor} score` },
          [0, 1, 2, 3, 4].map((value) => el("button", {
            type: "button", role: "radio", "aria-checked": String(chosen === value),
            className: `guide-level${value === 0 ? " not-observed" : ""}${chosen === value ? " chosen" : ""}`,
            onClick: () => choose(value),
          }, el("strong", {}, value === 0 ? "N/A" : String(value)),
            value === 0 ? null : el("ul", {}, (guide.levels[value - 1] ?? []).map((line) => el("li", {}, line)))))));
      } else {
        host.replaceChildren(el("div", { className: "segmented", role: "radiogroup", "aria-label": `${guide.lookFor} score` },
          [["N/A", 0], ["1", 1], ["2", 2], ["3", 3], ["4", 4]].map(([label, value]) => el("label", {},
            el("input", { type: "radio", name: group, value: String(value), checked: chosen === value, onChange: () => choose(value) }),
            el("span", {}, label)))));
      }
      host.classList.remove("appear");
      void host.offsetWidth;
      host.classList.add("appear");
    }
    fill();
    const row = el("div", { className: "look-for" }, el("h4", {}, guide.lookFor), el("p", { className: "muted" }, guide.description), needed, host);
    lookForRows.set(guide.lookFor, row);
    return row;
  }

  // Next action step
  const stepHost = el("section", { className: "card" });
  function stepsOfForm() { return observationForms.forms.find((f) => f.form === record.form)?.actionSteps ?? []; }
  function renderSteps() {
    const written = record.entry.writtenStep != null;
    const mode = el("div", { className: "segmented", role: "radiogroup", "aria-label": "Next action step" },
      [["From the Guide", false], ["Write My Own", true]].map(([label, value]) => el("label", {},
        el("input", { type: "radio", name: "step-mode", checked: written === value, onChange: () => {
          if (value) { record.actionSteps = []; record.entry.writtenStep ??= { what: "", how: "" }; } else { delete record.entry.writtenStep; }
          renderSteps();
          edited();
        } }), el("span", {}, label))));
    const body = [];
    if (!written) {
      const chosen = record.actionSteps[0]?.name ?? "";
      const select = el("select", { "aria-label": "Action Step", onChange: () => {
        const step = stepsOfForm().find((s) => s.name === select.value);
        record.actionSteps = step ? [{ phase: step.phase, name: step.name }] : [];
        if (!step) delete record.entry.stepHow;
        renderSteps();
        edited();
      } }, el("option", { value: "" }, "No Action Step"),
        categories.flatMap((category) => phases.map((phase) => {
          const steps = stepsOfForm().filter((s) => s.category === category && s.phase === phase);
          return steps.length ? el("optgroup", { label: `${category} · ${phase.replace("Instructional ", "")}` },
            steps.map((s) => el("option", { value: s.name, selected: s.name === chosen }, s.name))) : null;
        })));
      body.push(select);
      const step = stepsOfForm().find((s) => s.name === chosen) ?? observationForms.forms.flatMap((f) => f.actionSteps).find((s) => s.name === chosen);
      if (step) {
        // The how the teacher sees, written by the observer; the guide's bullets are a reference.
        const howArea = textArea("How (for the Teacher)", record.entry.stepHow ?? "", (v) => { if (v) record.entry.stepHow = v; else delete record.entry.stepHow; }, 4);
        body.push(howArea, el("details", { className: "step-how" }, el("summary", {}, "The Guide's How"),
          el("ul", {}, step.how.map((line) => el("li", {}, line))),
          el("button", { type: "button", className: "link", onClick: () => {
            record.entry.stepHow = step.how.map((line) => `• ${line}`).join("\n");
            howArea.querySelector("textarea").value = record.entry.stepHow;
            edited();
          } }, "Use the Guide's How")));
      }
    } else {
      body.push(textArea("What", record.entry.writtenStep.what, (v) => { record.entry.writtenStep.what = v; }, 2),
        textArea("How", record.entry.writtenStep.how, (v) => { record.entry.writtenStep.how = v; }, 4));
    }
    stepHost.replaceChildren(el("h3", {}, "Next Action Step"), mode, ...body,
      el("p", { className: "muted" }, "Optional: one action step from this form's action step guide with how to do it, or write your own as what to do and how. The teacher sees the step and your how after release."));
  }

  function textArea(label, value, set, rows = 4) {
    const area = el("textarea", { rows, value: value ?? "", "aria-label": label });
    area.addEventListener("input", () => { set(area.value); edited(); });
    return el("label", { className: "entry-text" }, el("span", {}, label), area);
  }

  // Follow-Up By: Me, None (no feedback cycle), or an observer or instructional coach.
  const followUpBy = el("select", { "aria-label": "Follow-Up By" },
    el("option", { value: "me", selected: !record.entry.noFollowUp && !record.entry.followUpPersonID }, "Me"),
    el("option", { value: "none", selected: !!record.entry.noFollowUp }, "None"));
  if (record.entry.followUpPersonID) followUpBy.append(el("option", { value: record.entry.followUpPersonID, selected: true }, personLabel(record.entry.followUpPersonID, data)));
  supabase.rpc("follow_up_people", { p_district: district.id }).then(({ data: people }) => {
    for (const person of people ?? []) {
      if (String(person.person_id).toLowerCase() === String(personID).toLowerCase()) continue;
      const value = String(person.person_id).toUpperCase();
      const existing = [...followUpBy.options].find((o) => o.value.toUpperCase() === value);
      if (existing) { existing.textContent = displayName(person.name); continue; }
      followUpBy.append(el("option", { value, selected: record.entry.followUpPersonID?.toUpperCase() === value }, displayName(person.name)));
    }
  });
  const followUpNote = el("p", { className: "muted" });
  const syncFollowUpNote = () => {
    followUpNote.textContent = record.entry.noFollowUp
      ? "No feedback cycle: this observation won't appear on Feedback Cycles."
      : "Who follows up on this observation's action step: you, an observer or instructional coach, or None for no feedback cycle.";
  };
  followUpBy.addEventListener("change", () => {
    delete record.entry.noFollowUp;
    delete record.entry.followUpPersonID;
    if (followUpBy.value === "none") record.entry.noFollowUp = true;
    else if (followUpBy.value !== "me") record.entry.followUpPersonID = followUpBy.value.toUpperCase();
    syncFollowUpNote();
    edited();
  });
  syncFollowUpNote();
  // Only where the district's feedback cycles are made from observations (its setup, 0050).
  const cyclesOn = observationContext().access().makesCycles !== false;
  const followUpCard = el("section", { className: "card" }, el("h3", {}, "Follow-Up"),
    el("label", { className: "entry-field" }, el("span", {}, "Follow-Up By"), followUpBy), followUpNote);

  const feedback = el("section", { className: "card" }, el("h3", {}, "Feedback to Teacher"),
    textArea("Praise", record.entry.praise, (v) => { record.entry.praise = v; }),
    textArea("Area of Growth", record.entry.areaOfGrowth, (v) => { record.entry.areaOfGrowth = v; }),
    el("p", { className: "muted" }, "The teacher sees these, with the scores and the action step, after you release the observation."),
    studentNamesHint());
  const notes = el("section", { className: "card" }, el("h3", {}, "Observation Notes"),
    textArea("Observation Notes", notesText, (v) => { notesText = v; }, 6),
    el("p", { className: "muted" }, "🔒 Private: only you and your district's admins see these."),
    studentNamesHint());

  // Actions
  const teacherName = () => firstLast([record.staffLastName, record.staffFirstName].filter(Boolean).join(", "));
  /// Whether the form can be submitted, saved, or released; otherwise says what's missing (in `place`) and shows the first blank look-for.
  function isComplete(place, action) {
    unanswered = unansweredLookFors(record, formLookFors(record.form, withCulture).map((l) => l.lookFor), isDraft() ? null : existing);
    // Once every look-for has an answer, at least one has to be a score.
    const missing = missingForSubmit(record).filter((item) => !unanswered.length || item !== scoreNeeded);
    if (missing.length || unanswered.length) {
      place.textContent = [missing.length ? `Before you ${action}, add ${missing.join(" and ")}.` : null, answersNeeded(unanswered)]
        .filter(Boolean).join(" ");
      if (unanswered.length) renderLookFors();
      // To the first blank look-for (the message is out of sight then, so the row says what it needs).
      if (!missing.length) {
        const row = lookForRows.get(unanswered[0]);
        row?.scrollIntoView({ block: "center" });
        row?.querySelector("button, input")?.focus({ preventScroll: true });
      }
      return false;
    }
    const problem = dayProblem();
    if (problem) { place.textContent = problem; dateNote.textContent = problem; dateInput.focus(); return false; }
    return true;
  }
  /// Saves a submitted observation's changes, with its next action step as the exports write it.
  async function saveChanges() {
    const step = writtenStepText(record.entry);
    if (step) record.nextActionStep = step; else delete record.nextActionStep;
    return save();
  }
  const releaseSubmitted = async () => release(await rowID("observation", district.id, record.id), record);

  const submitButton = el("button", { type: "button", onClick: async () => {
    if (!isComplete(status, isDraft() ? "submit" : "save")) return;
    clearTimeout(saveTimer);
    const previousRecord = record;
    const submits = isDraft();
    submitButton.disabled = true;
    if (submits) record = submitted(record);
    const error = submits ? await save() : await saveChanges();
    submitButton.disabled = false;
    if (error) { record = previousRecord; return; }
    const name = teacherName();
    if (submits) {
      if (release && await offerRelease(isStandInName(name, record.employeeID) ? "" : name)) {
        const problem = await releaseSubmitted();
        if (problem) showNote(`Submitted, but it couldn't be released: ${problem.message ?? problem}`);
      } else doneNote("Observation", name, "submitted");
    } else showNote(name ? `Changes to ${name}'s observation saved` : "Changes to the observation saved", { done: true });
    done(true);
  } }, isDraft() ? "Submit" : "Save Changes");
  const discard = isDraft() ? el("button", { type: "button", className: "secondary destructive", onClick: async () => {
    if (!confirm("Discard this draft?")) return;
    clearTimeout(saveTimer);
    if (saved) {
      const id = await rowID("observation", district.id, record.id);
      const { error } = await supabase.from("observations").update({ deleted_at: new Date().toISOString() }).eq("id", id);
      if (error) { status.textContent = `Couldn't discard it: ${error.message}`; return; }
    }
    showNote("Draft discarded", { done: true });
    done(true);
  } }, "Discard Draft") : null;
  // A submitted (not released) observation can still be deleted by the observer who entered it.
  const remove = !isDraft() ? el("button", { type: "button", className: "secondary destructive", onClick: async () => {
    if (!confirm("Delete this observation? It's deleted from Observation Hub, with its " + (cyclesOn ? "feedback cycle and " : "") + "private notes. This can't be undone.")) return;
    clearTimeout(saveTimer);
    const id = await rowID("observation", district.id, record.id);
    const now = new Date().toISOString();
    const { error } = await supabase.from("observations").update({ deleted_at: now }).eq("id", id);
    if (error) { status.textContent = `Couldn't delete it: ${error.message}`; return; }
    await supabase.from("private_notes").update({ deleted_at: now }).eq("target_kind", "observation").eq("target_id", id).is("deleted_at", null);
    doneNote("Observation", teacherName(), "deleted");
    done(true);
  } }, "Delete Observation") : null;
  // Reopened before it's released: Release is at the top, not at the end of a long form.
  const releaseStatus = el("p", { className: "muted small", role: "status" });
  const releaseCard = !isDraft() && release ? el("section", { className: "card release-card" },
    el("h4", {}, "The teacher can't see this yet"),
    el("button", { type: "button", onClick: async (event) => {
      if (!isComplete(releaseStatus, "release it")) return;
      if (!confirm(`Release this observation to ${teacherName() || "the teacher"}? They'll see the scores, action step, and feedback. Private notes stay private.`)) return;
      const button = event.currentTarget ?? releaseCard.querySelector("button");
      button.disabled = true;
      releaseStatus.textContent = "Releasing…";
      const problem = await saveChanges() ?? await releaseSubmitted();
      if (problem) {
        releaseStatus.textContent = `Couldn't release it: ${problem.message ?? problem}`;
        button.disabled = false;
        return;
      }
      done(true);
    } }, "Release to Teacher…"),
    el("p", { className: "muted small" }, "It counts on the dashboards. Once released, it can't be changed."), releaseStatus) : null;
  const back = el("button", { type: "button", className: "secondary", onClick: leave }, "‹ Observations");
  const actions = el("section", { className: "card entry-actions" },
    el("p", { className: "muted" }, isDraft()
      ? "Drafts save as you go. Only you and your district's admins see them, and they count nowhere until you submit."
      : "This observation counts on the dashboards. Release it at the top when you're ready for the teacher to see it. Until then you can delete it."),
    status, el("div", { className: "dialog-buttons" }, discard, remove, back, submitButton));

  renderLookFors();
  renderSteps();
  loadPreviousSteps();
  host.replaceChildren(el("div", { className: "entry-form" },
    el("div", { className: "entry-top" }, back.cloneNode(true), el("span", { className: "spacer" }), guideToggle),
    ...(releaseCard ? [releaseCard] : []), header, previous, lookForHost, stepHost, ...(cyclesOn ? [followUpCard] : []), feedback, notes, actions));
  // The top "Observations" button is a copy; give it the same action.
  host.querySelector(".entry-top button").addEventListener("click", leave);
  // This Week's Observe: choose the teacher as if picked from the list.
  if (teacher && !existing && !record.employeeID) {
    if (!teacherList.some((t) => t.employeeID === teacher.employeeID)) teacherList.push(teacher);
    teacherInput.value = `${teacher.name} · ${teacher.campus} · ${teacher.employeeID}`;
    teacherInput.dispatchEvent(new Event("change"));
  }
}
