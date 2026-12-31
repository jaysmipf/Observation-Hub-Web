// Observations and Evaluations (the app's ObservationsView and EvaluationsView), and one
// observation's details (ObservationDetailView): every observation (or T-TESS evaluation) the
// person can see, with quick views by role; observers enter observations here. Opening an observation shows its
// scores, action step, feedback, and (for those the database lets read them) private notes;
// district admins, and an observer for their own, release it to the teacher here.

import { el, badge, cycleBadge, table, info, displayDate, doneNote } from "./ui.js";
import { format, lookFors, observationMetrics } from "./metrics.js";
import { documentState } from "./docstatus.js";
import { firstLast } from "./names.js";
import { showEntryForm } from "./entryform.js";
import { applyFilters } from "./filters.js";
import { holidayDays } from "./metrics.js";
import { cycleRecord, cycleStatus, assigneeName, personLabel } from "./cycles.js";
import { storage } from "./storage.js";
import { sameID } from "./helpers.js";

/// The observation open in the form (a new one, or the observer's draft or submitted one).
let editing = null;

/// Set by app.js: the database client, the signed-in person's ID, their access in the shown
/// district, and a refresh after a change.
let context = { supabase: null, personID: () => null, access: () => ({}), changed: async () => {} };

/// This Week's Observe: the next time Observations opens, it starts a new observation of this
/// teacher ({ employeeID, name, campus }).
export function startObservationOf(teacher) {
  editing = { record: null, privateNotes: "", teacher };
}

export function configureObservations(values) {
  context = { ...context, ...values };
}

/// The database client, person, access, and district, for the other observation pages.
export function observationContext() {
  return context;
}

const formTitles = { "Content Agnostic": "Content Agnostic", Math: "Math", Comprehension: "RLA: Comprehension", "Foundational Skills": "RLA: K-3 Foundational Skills" };
const day = (date) => (date ? displayDate(date) : "");
const fromSeconds = (seconds) => (seconds == null ? null : new Date(seconds * 1000));

/// Whether the teacher can see it (the app's isReleasedToTeacher).
export function isReleasedToTeacher(o) {
  if (o.entry) return o.entry.status === "released";
  return documentState(o) !== "notReleased";
}

// MARK: Observations

/// The quick views (the app's ObservationListScope): which a person has, and where they start.
const observationScopes = {
  all: ["All", "Every observation your roles let you see."],
  myCampus: ["My Campus", "Observations at your campuses."],
  mine: ["Mine", "Observations you did, with your drafts."],
  followUps: ["My Follow-Ups", "Observations whose feedback cycle is assigned to you and isn't complete."],
  notReleased: ["Not Released", "Observations the teacher can't see yet."],
  delayed: ["Delayed", "Observations whose feedback or follow-up is late."],
  classroom: ["Your Classroom", "Observations of your classroom, once released."],
};
const evaluationScopes = {
  all: ["All", "Every T-TESS evaluation your roles let you see."],
  myCampus: ["My Campus", "Evaluations at your campuses."],
  mine: ["Mine", "Evaluations you did as the appraiser."],
  notReleased: ["Not Released", "Evaluations the teacher can't see yet."],
  classroom: ["Your Classroom", "Evaluations of your classroom, once released."],
};

/// Whether people enter observations in this district, and whether it uses feedback cycles (its
/// setup, 0050; the sample has its own to try).
const entryOn = (access) => access.entersObservations !== false;
const cyclesOn = (access) => access.makesCycles !== false;

function availableScopes(access, evaluations = false) {
  if (access.isTeacherOnly) return ["classroom"];
  const scopes = ["all"];
  const campusOnly = access.seesCampuses && !access.seesWholeDistrict && (access.ownCampuses ?? []).length > 0;
  if (campusOnly) scopes.push("myCampus");
  if (access.isObserver) scopes.push("mine");
  scopes.push(...(evaluations ? ["notReleased"] : !cyclesOn(access) ? ["notReleased"] : ["followUps", "notReleased", "delayed"]));
  if (access.isTeacher) scopes.push("classroom");
  return scopes;
}

function defaultScope(access) {
  if (access.isTeacherOnly) return "classroom";
  if (access.seesWholeDistrict) return "all";
  if (access.seesCampuses && (access.ownCampuses ?? []).length) return "myCampus";
  if (access.isObserver) return "mine";
  return "all";
}

/// The chosen view (kept in this browser), if this person has it; else their role's default.
function chosenScope(key, access, evaluations = false) {
  const scopes = availableScopes(access, evaluations);
  const saved = storage.getItem(key);
  return scopes.includes(saved) ? saved : defaultScope(access);
}

let observationSearch = "";
let evaluationSearch = "";

/// Whether an observation is the signed-in person's: its owner, who entered it, or (in the sample) by name.
function isMineObservation(o, me) {
  if (sameID(o.ownerID, me) || sameID(o.entry?.observerPersonID, me)) return true;
  const name = context.personName?.();
  return !o.ownerID && !!name && firstLast(o.observer).toLowerCase() === firstLast(name).toLowerCase();
}

/// Observe › Observations: every observation the person can see, with quick views, a search,
/// and the filters; a row opens the observation. Observers start new ones here, and their drafts
/// sit at the top of Mine. Replaces My Observations.
export function observationsPage({ data, rerender }) {
  const access = context.access();
  const me = context.personID();
  const page = el("div");
  const district = context.district?.();
  // Where entering is off, the observer's submitted ones still open in the form; nothing new starts.
  const canEdit = !access.viewOnly && access.isObserver && district != null && me != null;
  const canEnter = canEdit && entryOn(access);
  if (editing && (editing.record ? canEdit : canEnter)) {
    showEntryForm(page, {
      data, supabase: context.supabase, district, personID: me, observer: context.personName?.() ?? "",
      existing: editing.record, privateNotes: editing.privateNotes, teacher: editing.teacher ?? null,
      done: async (changed) => {
        editing = null;
        if (changed) await context.changed(); else rerender();
      },
      // Releases the observation as the form just saved it; returns what went wrong, if anything.
      release: async (id, record) => {
        const error = await releaseObservation({ rowID: id, raw: record, entry: record.entry });
        if (error) return error;
        if (cyclesOn(access) && (record.actionSteps?.length || record.nextActionStep)) await askFeedbackGiven({ rowID: id });
        doneNote("Observation", firstLast([record.staffLastName, record.staffFirstName].filter(Boolean).join(", ")), "released");
        return null;
      },
    });
    return page;
  }
  editing = null;
  /// Opens an observation: the observer's own unreleased entry in the form, else its details.
  const open = async (o) => {
    if (!canEdit || !o.entry || o.entry.status === "released" || !sameID(o.entry.observerPersonID, me)) return openObservation(o);
    const { data: notes } = o.rowID
      ? await context.supabase.from("private_notes").select("body").eq("target_kind", "observation").eq("target_id", o.rowID).is("deleted_at", null)
      : { data: [] };
    const { notes: feedback, ...record } = o.raw ?? {};
    editing = { record: { ...record, notes: "" }, privateNotes: (notes ?? []).map((n) => n.body).join("\n\n") };
    rerender();
  };

  const scope = chosenScope("observationHubObservationsScope", access);
  const scopeMenu = el("select", { "aria-label": "Show", onChange: () => { storage.setItem("observationHubObservationsScope", scopeMenu.value); rerender(); } },
    availableScopes(access).map((key) => el("option", { value: key, selected: key === scope }, observationScopes[key][0])));
  const searchBox = el("input", { type: "search", placeholder: "Teacher, Campus, Observer, or Action Step", "aria-label": "Search Observations", value: observationSearch });
  const count = el("span", { className: "muted small" });
  const host = el("div");

  // Each observation's feedback cycle, status, and who it's assigned to.
  const holidays = holidayDays(data.settings);
  const today = new Date();
  const cycles = new Map();
  for (const raw of data.cycles ?? []) {
    if (!raw.cycle?.observationRowID) continue;
    const record = cycleRecord(raw, data.settings);
    record.status = cycleStatus(record, holidays, today);
    cycles.set(String(raw.cycle.observationRowID).toLowerCase(), record);
  }
  const classroom = new Set(access.teacherEmployeeIDs ?? []);
  const ownCampuses = new Set(access.ownCampuses ?? []);
  const filtered = applyFilters(data.observations, data.settings);
  const rowsFor = () => {
    const query = observationSearch.trim().toLowerCase();
    return filtered.flatMap((o) => {
      const cycle = o.rowID ? cycles.get(String(o.rowID).toLowerCase()) : null;
      const keep = {
        all: true,
        myCampus: ownCampuses.has(o.school),
        mine: isMineObservation(o, me),
        followUps: !!cycle && cycle.status !== "Complete" && sameID(cycle.cycle?.assignedTo, me),
        notReleased: !isReleasedToTeacher(o),
        delayed: !!cycle && /Delayed$/.test(cycle.status),
        classroom: classroom.has(o.employeeID) && isReleasedToTeacher(o),
      }[scope];
      if (!keep) return [];
      const step = o.actionSteps[0]?.name ?? o.nextActionStep ?? "";
      const assignee = cycle ? assigneeName(cycle, data) : "";
      if (query && ![o.teacher, o.school, o.observer, step, assignee,
        // "Me" is still found by name.
        cycle?.cycle?.assignedTo ? personLabel(cycle.cycle.assignedTo, data) : ""].some((v) => (v ?? "").toLowerCase().includes(query))) return [];
      return [{ o, cycle, step, assignee }];
    }).sort((a, b) => (b.o.date?.getTime() ?? 0) - (a.o.date?.getTime() ?? 0));
  };
  const fill = () => {
    const rows = rowsFor();
    count.textContent = `${rows.length.toLocaleString()} ${rows.length === 1 ? "Observation" : "Observations"}`;
    host.replaceChildren(rows.length
      ? table([{ title: "Date" }, { title: "Teacher" }, { title: "Campus" }, { title: "Observer" }, { title: "Average", numeric: true },
        { title: "Next Action Step" }, { title: "Released" }, ...(cyclesOn(access) ? [{ title: "Feedback Cycle" }, { title: "Assigned To" }] : [])],
        rows.map(({ o, cycle, step, assignee }) => {
          const average = observationMetrics([o]).average;
          return {
            cells: [day(o.date), o.teacher || "–", o.school, o.observer, format.score(average), step || "–",
              isReleasedToTeacher(o) ? badge("Released", "up") : badge("Not Released"), ...(cyclesOn(access) ? [cycleBadge(cycle?.status), assignee || "–"] : [])],
            sort: [o.date?.getTime() ?? 0, o.teacher, o.school, o.observer, average ?? -1, step, isReleasedToTeacher(o) ? 1 : 0, ...(cyclesOn(access) ? [cycle?.status ?? "", assignee] : [])],
            onSelect: () => open(o), hint: "Opens the observation",
          };
        }), { limit: 50 })
      : el("p", { className: "muted" }, observationSearch ? `No observations match “${observationSearch}”.` : {
        mine: !canEnter ? "Observations you do are listed here once they're uploaded." : "Observations you do are listed here. Drafts are saved as you go, and teachers see an observation only after you release it.",
        followUps: "No open feedback cycles are assigned to you.", notReleased: "Every observation in these filters has been released.",
        delayed: "Nothing is late.", classroom: "Observations of your classroom appear here after your observer releases them.",
      }[scope] ?? "No observations in these filters."));
  };
  searchBox.addEventListener("input", () => { observationSearch = searchBox.value; fill(); });
  fill();

  if (canEnter) {
    page.append(el("div", { className: "page-actions" },
      el("button", { type: "button", onClick: () => { editing = { record: null, privateNotes: "" }; rerender(); } }, "+ New Observation")));
  }
  // Drafts sit at the top of Mine.
  const drafts = scope === "mine" && canEnter ? data.drafts.filter((o) => o.entry && sameID(o.entry.observerPersonID, me)) : [];
  if (drafts.length) {
    page.append(el("section", { className: "card" }, el("h3", {}, "Drafts"),
      el("p", { className: "muted" }, "Only you and your district's admins see drafts, and they count nowhere until submitted."),
      table([{ title: "Teacher" }, { title: "Date" }, { title: "Campus" }], drafts.map((o) => ({
        cells: [o.teacher || "No Teacher Chosen", day(o.date), o.school], sort: [o.teacher, o.date?.getTime() ?? 0, o.school],
        onSelect: () => open(o), hint: "Opens the draft",
      })), { csv: false })));
  }
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, scopeMenu, el("span", { className: "muted small" }, scope === "mine" && !canEnter ? "Observations you did." : observationScopes[scope][1]), el("span", { className: "spacer" }), count),
    el("div", { className: "page-actions" }, searchBox),
    host));
  return page;
}

// MARK: Evaluations

/// Observe › Evaluations: every T-TESS evaluation the person can see, laid out like Observations;
/// a row opens its ratings. (Entering evaluations comes later.)
export function evaluationsPage({ data, rerender }) {
  const access = context.access();
  const me = context.personID();
  const page = el("div");
  const scope = chosenScope("observationHubEvaluationsScope", access, true);
  const scopeMenu = el("select", { "aria-label": "Show", onChange: () => { storage.setItem("observationHubEvaluationsScope", scopeMenu.value); rerender(); } },
    availableScopes(access, true).map((key) => el("option", { value: key, selected: key === scope }, evaluationScopes[key][0])));
  const searchBox = el("input", { type: "search", placeholder: "Teacher, Campus, or Appraiser", "aria-label": "Search Evaluations", value: evaluationSearch });
  const count = el("span", { className: "muted small" });
  const host = el("div");
  const classroom = new Set(access.teacherEmployeeIDs ?? []);
  const ownCampuses = new Set(access.ownCampuses ?? []);
  const rated = (t) => Object.values(t.ratings ?? {}).some((r) => r >= 1 && r <= 5);
  const filtered = applyFilters(data.ttess, data.settings, null, { rated });
  const average = (t) => {
    const values = Object.values(t.ratings ?? {}).filter((r) => r >= 1 && r <= 5);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };
  const fill = () => {
    const query = evaluationSearch.trim().toLowerCase();
    const rows = filtered.filter((t) => ({
      all: true, myCampus: ownCampuses.has(t.school), mine: isMineObservation(t, me),
      notReleased: !isReleasedToTeacher(t), classroom: classroom.has(t.employeeID) && isReleasedToTeacher(t),
    }[scope]) && (!query || [t.teacher, t.school, t.observer].some((v) => (v ?? "").toLowerCase().includes(query))))
      .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
    count.textContent = `${rows.length.toLocaleString()} ${rows.length === 1 ? "Evaluation" : "Evaluations"}`;
    host.replaceChildren(rows.length
      ? table([{ title: "Date" }, { title: "Teacher" }, { title: "Campus" }, { title: "Appraiser" }, { title: "Average Rating", numeric: true },
        { title: "Dimensions Rated", numeric: true }, { title: "Released" }],
        rows.map((t) => {
          const value = average(t);
          const ratedCount = Object.values(t.ratings ?? {}).filter((r) => r >= 1 && r <= 5).length;
          return {
            cells: [day(t.date), t.teacher || "–", t.school, t.observer, value == null ? "–" : format.score(value), String(ratedCount),
              isReleasedToTeacher(t) ? badge("Released", "up") : badge("Not Released")],
            sort: [t.date?.getTime() ?? 0, t.teacher, t.school, t.observer, value ?? -1, ratedCount, isReleasedToTeacher(t) ? 1 : 0],
            onSelect: () => openEvaluation(t), hint: "Opens the evaluation",
          };
        }), { limit: 50 })
      : el("p", { className: "muted" }, evaluationSearch ? `No evaluations match “${evaluationSearch}”.` : "No T-TESS evaluations in these filters."));
  };
  searchBox.addEventListener("input", () => { evaluationSearch = searchBox.value; fill(); });
  fill();
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, scopeMenu, el("span", { className: "muted small" }, evaluationScopes[scope][1]), el("span", { className: "spacer" }), count),
    el("div", { className: "page-actions" }, searchBox),
    host));
  return page;
}

const dimensionNames = {
  "1.1": "Standards & Alignment", "1.2": "Data & Assessment", "1.3": "Knowledge of Students", "1.4": "Activities",
  "2.1": "Achieving Expectations", "2.2": "Content Knowledge & Expertise", "2.3": "Communication", "2.4": "Differentiation", "2.5": "Monitor & Adjust",
  "3.1": "Classroom Environment, Routines & Procedures", "3.2": "Managing Student Behavior", "3.3": "Classroom Culture",
};
const domainNames = { 1: "Planning", 2: "Instruction", 3: "Learning Environment" };
const ratingNames = ["", "Improvement Needed", "Developing", "Proficient", "Accomplished", "Distinguished"];

/// The app's grouped sheet: a title bar with Done, then white rounded groups on gray (a SwiftUI
/// grouped Form). `facts` rows are a label and a value; `group` holds anything else.
export function sheet(titleText, id) {
  const dialog = el("dialog", { className: "observation-sheet grouped", "aria-labelledby": id });
  const close = () => { dialog.close(); dialog.remove(); };
  const header = el("header", { className: "sheet-header" },
    el("h3", { id }, titleText), el("button", { type: "button", onClick: close }, "Done"));
  dialog.addEventListener("cancel", close);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); });
  return { dialog, close, header };
}

export function factRows(rows, numeric = false) {
  return el("dl", { className: "facts" }, rows.flatMap(([title, value]) => [el("dt", {}, title), el("dd", { className: numeric ? "number" : null }, value)]));
}

/// A section heading, with an ⓘ explanation when given (the app's section header and InfoButton).
export function sectionTitle(text, explanation = null) {
  return el("h4", {}, text, explanation ? info(explanation) : null);
}

export const group = (...children) => el("div", { className: "group" }, ...children);

/// One T-TESS evaluation in a dialog: who, when, each dimension's rating by domain.
function openEvaluation(t) {
  const { dialog, header, close } = sheet(firstLast(t.teacher) || "Evaluation", "evaluation-title");
  const body = el("div", { className: "observation-body" });
  const facts = [["Teacher", t.teacher], ["Appraiser", t.observer], ["Campus", t.school], ["Date", t.date && displayDate(t.date)],
    ["Grade", t.grade], ["Subject", t.subject], ["Released to Teacher", isReleasedToTeacher(t) ? "Yes" : "Not Yet"],
    // Only where Document Status is known (files without that column say nothing about viewing).
    ["Viewed by Teacher", isReleasedToTeacher(t) && documentState(t) !== "unknown"
      ? (documentState(t) === "viewed" ? (String(t.documentStatus).replace(/^viewed on\s*/i, "") || "Yes") : "Not Yet") : null]].filter(([, v]) => v);
  body.append(factRows(facts));
  for (const domain of [1, 2, 3]) {
    const codes = Object.keys(dimensionNames).filter((code) => code.startsWith(`${domain}.`) && t.ratings?.[code] != null);
    if (!codes.length) continue;
    body.append(sectionTitle(domainNames[domain]), el("dl", { className: "facts" }, codes.flatMap((code) => {
      const rating = t.ratings[code];
      return [el("dt", {}, `${code} ${dimensionNames[code]}`), el("dd", { className: "number" }, `${rating} · ${ratingNames[rating] ?? ""}`)];
    })));
  }
  // District admins release an evaluation the export marked Not Viewable (the app's
  // store.releaseTTESS): `details.releasedInApp`, which later uploads keep.
  if (context.access().isAdmin && t.rowID && t.rawEvaluation && !isReleasedToTeacher(t)) {
    const status = el("p", { className: "muted small", role: "status" });
    const release = el("button", { type: "button", onClick: async () => {
      if (!confirm(`Release this evaluation to ${firstLast(t.teacher) || "the teacher"}? They'll see its ratings.`)) return;
      release.disabled = true;
      status.textContent = "Releasing…";
      const payload = structuredClone(t.rawEvaluation);
      payload.details = { ...payload.details, releasedInApp: Date.now() / 1000 };
      const { error } = await context.supabase.from("ttess_evaluations").update({ released: true, payload }).eq("id", t.rowID).select("id").single();
      if (error) {
        status.textContent = `Couldn't release it: ${error.message ?? error}`;
        release.disabled = false;
        return;
      }
      close();
      doneNote("Evaluation", firstLast(t.teacher), "released");
      await context.changed();
    } }, "Release to Teacher…");
    body.append(el("div", { className: "dialog-buttons" }, release), status);
  }
  dialog.append(header, body);
  document.body.append(dialog);
  dialog.showModal();
  recordTTESSViewIfTeacher(t);
}

/// The evaluation's teacher opening it after it's released counts as viewing it (0025
/// `mark_ttess_viewed`, which checks the same rules).
function recordTTESSViewIfTeacher(t) {
  if (context.access().viewOnly || !t.rowID || t.rawEvaluation?.details?.viewedInApp != null || !isReleasedToTeacher(t)) return;
  const id = String(t.employeeID ?? "").trim().toLowerCase();
  const mine = (context.access().teacherEmployeeIDs ?? []).some((e) => String(e).trim().toLowerCase() === id);
  if (!id || !mine || !context.supabase?.rpc) return;
  Promise.resolve(context.supabase.rpc("mark_ttess_viewed", { p_evaluation: t.rowID }))
    .then((result) => { if (result?.data && !result.error) context.changed?.(); })
    .catch(() => { /* Not recorded this time; opening it again tries again. */ });
}

// MARK: One observation

/// District admins release imported ones (and anyone's submitted entries); observers their own.
function canRelease(o) {
  const access = context.access();
  if (!o.rowID || access.viewOnly || isReleasedToTeacher(o)) return false;
  if (o.entry) return o.entry.status === "submitted" && (access.isAdmin || (access.isObserver && sameID(o.entry.observerPersonID, context.personID())));
  return !!access.isAdmin;
}

function releaseText(o) {
  if (o.entry) {
    if (o.entry.status === "draft") return "Draft";
    if (o.entry.status === "submitted") return "Not Yet";
    return day(fromSeconds(o.entry.releasedAt)) || "Yes";
  }
  if (o.releasedInApp != null) return `${day(fromSeconds(o.releasedInApp))} (in Observation Hub)`;
  return isReleasedToTeacher(o) ? "Yes" : "Not Yet";
}

/// "01:20:37 PM" → "1:20 PM".
function shortTime(text) {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)$/i.exec(String(text ?? "").trim());
  return match ? `${Number(match[1])}:${match[2]} ${match[3].toUpperCase()}` : text ?? "";
}

/// The teacher opening their released observation counts as viewing it (0022
/// `mark_observation_viewed`, which checks the same rules): its Document Status becomes Viewed.
function recordViewIfTeacher(o) {
  // An admin viewing as the teacher isn't the teacher opening it.
  if (context.access().viewOnly || !o.rowID || o.raw?.viewedInApp != null || !isReleasedToTeacher(o) || o.entry?.status === "draft") return;
  const id = String(o.employeeID ?? "").trim().toLowerCase();
  const mine = (context.access().teacherEmployeeIDs ?? []).some((e) => String(e).trim().toLowerCase() === id);
  if (!id || !mine || !context.supabase?.rpc) return;
  Promise.resolve(context.supabase.rpc("mark_observation_viewed", { p_observation: o.rowID }))
    .then((result) => { if (result?.data && !result.error) context.changed?.(); })
    .catch(() => { /* Not recorded this time; opening it again tries again. */ });
}

/// What a feedback cycle is, for the ⓘ beside its heading.
const cycleHelp = "An observation with a next action step starts a feedback cycle: someone gives the teacher feedback on the step, then follows up with another visit. Assigned To is who does both. The person assigned, the observer, and district admins can reassign it.";

/// Opens an observation in a dialog over the page.
export function openObservation(o) {
  const { dialog, close, header } = sheet(firstLast(o.teacher) || "Observation", "observation-title");
  const body = el("div", { className: "observation-body" });
  const details = [
    ["Teacher", o.teacher], ["Observer", o.observer], ["Campus", o.school], ["Date", o.date && displayDate(o.date)],
    ["Time", [o.beginTime, o.endTime].map(shortTime).filter(Boolean).join(" – ")], ["Grade", o.grade], ["Subject", o.subject],
    ["Form", formTitles[o.form] ?? o.form], ["Average", format.score(observationMetrics([o]).average)], ["Released to Teacher", releaseText(o)],
  ].filter(([, value]) => value);
  body.append(factRows(details));

  const categories = [...new Set(lookFors.map((l) => l.category))];
  for (const category of categories) {
    const scored = lookFors.filter((l) => l.category === category && o.scoreLabels?.[l.name] != null);
    if (!scored.length) continue;
    body.append(sectionTitle(category), factRows(scored.map((l) => [l.name, o.scoreLabels[l.name]]), true));
  }
  const steps = [...o.actionSteps.map((s) => s.name), ...(o.nextActionStep ? [o.nextActionStep] : [])];
  if (steps.length) {
    body.append(sectionTitle(steps.length === 1 ? "Next Action Step" : "Action Steps"), group(
      ...steps.map((s) => el("div", { className: "group-row" }, s)),
      o.entry?.stepHow && o.actionSteps.length
        ? el("div", { className: "group-row" }, el("span", { className: "muted" }, "How"), el("span", { className: "prewrap" }, o.entry.stepHow)) : null));
  }
  if (o.notes) body.append(sectionTitle("Feedback to Teacher"), group(el("div", { className: "group-row prewrap" }, o.notes)));

  // Private notes, only for those the database lets read them (the observer and the district's admins).
  const notes = el("div");
  body.append(notes);
  if (o.rowID && context.supabase) {
    context.supabase.from("private_notes").select("body").eq("target_kind", "observation").eq("target_id", o.rowID).is("deleted_at", null)
      .then(({ data }) => {
        const text = (data ?? []).map((n) => n.body).filter(Boolean).join("\n\n");
        if (text) notes.replaceChildren(sectionTitle("Observation Notes"), group(el("div", { className: "group-row prewrap" }, text)),
          el("p", { className: "group-footer" }, "🔒 Private: only the observer and the district's admins see these."));
      });
  }

  // The feedback cycle this observation started: who it's assigned to, where it stands, and a way to open it.
  const data = context.data?.();
  const rawCycle = o.rowID ? (data?.cycles ?? []).find((c) => sameID(c.cycle?.observationRowID, o.rowID)) : null;
  if (rawCycle && data) {
    const cycleHost = el("div");
    body.append(cycleHost);
    import("./cycles.js").then(({ cycleRecord, cycleStatus, assigneeName }) => import("./metrics.js").then(({ holidayDays }) => {
      const record = cycleRecord(rawCycle, data.settings);
      record.status = cycleStatus(record, holidayDays(data.settings), new Date());
      const facts = [["Assigned To", assigneeName(record, data)], ["Status", record.status],
        ["Feedback Given", record.feedbackDate ? [day(record.feedbackDate), { in_person: "In Person", email: "By Email" }[record.feedbackMethod]].filter(Boolean).join(" · ") : "Not Yet"], ["Follow-Up", record.followUpDate ? day(record.followUpDate) : "Not Yet"]];
      cycleHost.replaceChildren(sectionTitle("Feedback Cycle", cycleHelp),
        factRows(facts),
        group(el("button", { type: "button", className: "group-button", onClick: async () => {
          const { openCycle } = await import("./cycledetail.js");
          openCycle(record, { data, changed: context.changed });
        } }, "Open Feedback Cycle…")));
    }));
  }

  const status = el("p", { className: "muted", role: "status" });
  const buttons = el("div", { className: "dialog-buttons" });
  if (canRelease(o)) {
    const releaseStatus = el("p", { className: "group-footer", role: "status" });
    const footer = el("p", { className: "group-footer" }, o.entry
      ? "The teacher will see it after you release it. A released observation can't be changed."
      : "The observation system's export says this observation isn't viewable yet. Releasing it here shows it to the teacher in Observation Hub, and it stays released whatever later uploads say.");
    const release = el("button", { type: "button", onClick: async () => {
      if (!confirm(`Release this observation to ${firstLast(o.teacher) || "the teacher"}? They'll see the scores, action step, and feedback. Private notes stay private.`)) return;
      release.disabled = true;
      releaseStatus.textContent = "Releasing…";
      const error = await releaseObservation(o);
      if (error) {
        releaseStatus.textContent = `Couldn't release it: ${error.message ?? error}`;
        release.disabled = false;
        return;
      }
      close();
      // With an action step there's a feedback cycle: ask whether the feedback was given.
      if (cyclesOn(context.access()) && (o.actionSteps.length || o.nextActionStep)) await askFeedbackGiven(o);
      doneNote("Observation", firstLast(o.teacher), "released");
      await context.changed();
    } }, "Release to Teacher…");
    // At the top, so it isn't missed at the end of a long observation.
    body.prepend(el("div", { className: "release-top" }, el("h4", {}, "The teacher can't see this yet"), release, footer, releaseStatus));
  }
  // District admins delete any observation, even a released one; an observer deletes their own
  // until it's released.
  const ownUnreleased = !context.access().viewOnly && o.entry && o.entry.status !== "released" && sameID(o.entry.observerPersonID, context.personID());
  if (o.rowID && (context.access().isAdmin || ownUnreleased)) {
    const remove = el("button", { type: "button", className: "secondary destructive", onClick: async () => {
      const warning = o.entry
        ? "Delete this observation? It's deleted from Observation Hub for everyone, the teacher included, with its private notes. This can't be undone."
        : "Delete this observation? It's deleted from Observation Hub for everyone, the teacher included. If a later upload still includes it, it comes back.";
      if (!confirm(warning)) return;
      remove.disabled = true;
      status.textContent = "Deleting…";
      const error = await deleteObservation(o);
      if (error) {
        status.textContent = `Couldn't delete it: ${error.message ?? error}`;
        remove.disabled = false;
        return;
      }
      close();
      doneNote("Observation", firstLast(o.teacher), "deleted");
      await context.changed();
    } }, "Delete Observation…");
    buttons.prepend(remove);
  }
  dialog.append(header, body, status);
  if (buttons.childElementCount) dialog.append(buttons);
  document.body.append(dialog);
  recordViewIfTeacher(o);
  dialog.showModal();
}

/// "Viewable on 12/07/2026", as the exports write a released observation's status.
function viewableOn(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `Viewable on ${pad(date.getMonth() + 1)}/${pad(date.getDate())}/${date.getFullYear()}`;
}

/// Releases an observation in Observation Hub (the app's store.release): an entered one becomes
/// released and locked; an imported one gets `releasedInApp`, which later uploads keep.
async function releaseObservation(o) {
  const now = new Date();
  const seconds = now.getTime() / 1000;
  const { notes, ...payload } = o.raw ?? {};
  const changes = { released: true };
  if (o.entry) {
    payload.entry = { ...payload.entry, status: "released", releasedAt: seconds };
    payload.documentStatus = viewableOn(now);
    changes.entry_status = "released";
  } else {
    payload.releasedInApp = seconds;
  }
  changes.payload = payload;
  const { error } = await context.supabase.from("observations").update(changes).eq("id", o.rowID).select("id").single();
  return error;
}

/// Deletes an observation (district admins): its row and private notes are marked deleted, so
/// every device and browser drops them at their next update.
export async function deleteObservation(o) {
  const now = new Date().toISOString();
  const { error } = await context.supabase.from("observations").update({ deleted_at: now }).eq("id", o.rowID).select("id").single();
  if (error) return error;
  const notes = await context.supabase.from("private_notes").update({ deleted_at: now })
    .eq("target_kind", "observation").eq("target_id", o.rowID).is("deleted_at", null);
  return notes.error ?? null;
}

/// After releasing: "Have you given this feedback to the teacher?" In Person or By Email records
/// today as the cycle's Feedback Given date with how (unless one is there); Not Yet leaves it.
function askFeedbackGiven(o) {
  return new Promise((resolve) => {
    const node = el("dialog", { className: "welcome" });
    const finish = async (method) => {
      node.close();
      node.remove();
      if (method && o.rowID) {
        const pad = (n) => String(n).padStart(2, "0");
        const today = new Date();
        await context.supabase.from("feedback_cycles")
          .update({ feedback_on: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`, feedback_method: method })
          .eq("observation_id", o.rowID).is("feedback_on", null);
      }
      resolve();
    };
    node.append(
      el("h3", {}, "Have you given this feedback to the teacher?"),
      el("p", { className: "muted" }, "If you have, today is recorded as the feedback cycle's Feedback Given date, with how you gave it. If not, record it on Feedback Cycles when you do."),
      el("div", { className: "dialog-buttons" },
        el("button", { type: "button", className: "secondary", onClick: () => finish(null) }, "Not Yet"),
        el("button", { type: "button", onClick: () => finish("email") }, "Yes, By Email Today"),
        el("button", { type: "button", onClick: () => finish("in_person") }, "Yes, In Person Today")));
    node.addEventListener("cancel", () => finish(null));
    document.body.append(node);
    node.showModal();
  });
}
