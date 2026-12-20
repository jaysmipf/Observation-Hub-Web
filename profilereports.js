// Profile Reports (the app's Settings › Profile Reports): every Campus, Observer, or Teacher
// Profile this person can open, for the chosen dates, period, and campus, laid out one profile
// per printed page so the browser's print window saves them as one combined PDF. Each page's
// footer says Confidential (profiles can hold T-TESS ratings).

import { el } from "./ui.js";
import { filters, applyFilters, dateChoices, compareValues } from "./filters.js";
import { filteredTTESS } from "./ttess.js";
import { routinePeriods } from "./metrics.js";
import { observerAccess } from "./observerprofile.js";

/// The three kinds, by the profile page each one prints.
export const profileKinds = [
  { key: "campusProfile", title: "Campus Profiles", single: "Campus Profile", viewKey: "profileCampus",
    nouns: ["campus profile", "campus profiles"], summary: "Every campus's profile, one per page" },
  { key: "observerProfile", title: "Observer Profiles", single: "Observer Profile", viewKey: "profileObserver",
    nouns: ["observer profile", "observer profiles"], summary: "Every observer's profile, one per page" },
  { key: "teacherProfile", title: "Teacher Profiles", single: "Teacher Profile", viewKey: "profileTeacher",
    nouns: ["teacher profile", "teacher profiles"], summary: "Every teacher's profile, one per page" },
];

export const countText = (kind, count) => `${count.toLocaleString()} ${kind.nouns[count === 1 ? 0 : 1]}`;

const same = (a, b) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/// Runs `body` with the date filter set to `range`, then puts the person's own dates back
/// (never saved: the export's dates leave the pages' alone).
export function withRange(range, body) {
  const saved = filters.range;
  filters.range = range;
  try {
    return body();
  } finally {
    filters.range = saved;
  }
}

/// The profiles to print, by name: those with observations or T-TESS evaluations in the dates
/// (filters.range as set) and at the campus, when one is chosen. Ids are what each profile page
/// reads from the view (a campus, an observer's name, a teacher's employee ID).
export function profileSubjects(key, data, campus = "") {
  const observations = applyFilters(data.observations, data.settings, null, { datesOnly: true });
  const ttess = filteredTTESS(data, { datesOnly: true });
  const inScope = [...observations, ...ttess].filter((o) => !campus || o.school === campus);
  const byName = (a, b) => a.name.localeCompare(b.name);
  if (key === "campusProfile") {
    return [...new Set(inScope.map((o) => o.school).filter(Boolean))]
      .sort((a, b) => compareValues("campus", a, b)).map((name) => ({ id: name, name }));
  }
  if (key === "observerProfile") {
    const access = observerAccess(data);
    if (!access) return [];
    const names = [...new Set(inScope.map((o) => o.observer).filter(Boolean))];
    if (access.locked != null) return names.some((n) => same(n, access.locked)) ? [{ id: access.locked, name: access.locked }] : [];
    return names.map((name) => ({ id: name, name })).sort(byName);
  }
  // Teachers: by employee ID, named as on their newest observation or evaluation.
  const latest = new Map();
  for (const o of inScope) {
    if (!o.employeeID) continue;
    const known = latest.get(o.employeeID);
    if (!known || (o.date && (!known.date || o.date > known.date))) latest.set(o.employeeID, { id: o.employeeID, name: o.teacher, date: o.date });
  }
  return [...latest.values()].map(({ id, name }) => ({ id, name })).sort(byName);
}

/// Settings' Profile Reports card: a button for each kind this person can open.
export function profileReportsCard(kinds, onChoose) {
  if (!kinds.length) return null;
  return el("section", { className: "card" },
    el("h3", {}, "Profile Reports"),
    el("div", { className: "profile-report-buttons" }, kinds.map((kind) =>
      el("button", { type: "button", className: "secondary", onClick: () => onChoose(kind) }, `${kind.title}…`))),
    el("p", { className: "muted small" },
      "Every profile you can open, one per page, in one PDF: choose the dates, period, and campus, then choose Save as PDF in the print window. Only profiles with observations or T-TESS evaluations in the dates are included, and each page's footer says Confidential."));
}

/// The export window: dates, period, and campus, with how many profiles that makes.
/// `onMake({ range, grain, campus })` lays them out and opens the print window.
export function openProfileReportsDialog({ kind, data, view, onMake }) {
  const { settings } = data;
  const items = [...data.observations, ...data.ttess];
  const hidden = new Set(filters.hiddenCampuses);
  const campuses = [...new Set(items.map((o) => o.school).filter((c) => c && !hidden.has(c)))].sort((a, b) => compareValues("campus", a, b));
  const hasRoutines = routinePeriods(settings).length > 0;

  const dates = el("select", { "aria-label": "Dates" },
    dateChoices(settings, items).map((c) => el("option", { value: c.key, selected: c.key === filters.range.kind }, c.title)));
  const start = el("input", { type: "date", "aria-label": "From", value: filters.range.start ?? "" });
  const end = el("input", { type: "date", "aria-label": "To", value: filters.range.end ?? "" });
  const customRow = el("div", { className: "row" }, el("label", { className: "check" }, "From", start), el("label", { className: "check" }, "To", end));
  const grain = el("select", { "aria-label": "Period" },
    [["week", "Week"], ["month", "Month"], ...(hasRoutines || view.grain === "pmRoutine" ? [["pmRoutine", "PM Routine"]] : [])]
      .map(([key, title]) => el("option", { value: key, selected: key === view.grain }, title)));
  const campus = el("select", { "aria-label": "Campus" },
    el("option", { value: "" }, "All Campuses"), campuses.map((c) => el("option", { value: c }, c)));
  const count = el("p", { className: "muted small", role: "status" });

  const range = () => (dates.value === "custom" ? { kind: "custom", start: start.value, end: end.value } : { kind: dates.value });
  const subjects = () => withRange(range(), () => profileSubjects(kind.key, data, campus.value));
  const close = () => { dialog.close(); dialog.remove(); };
  const make = el("button", { type: "button", onClick: () => {
    const choice = { range: range(), grain: grain.value, campus: campus.value };
    close();
    onMake(choice);
  } }, "Make PDF…");
  const update = () => {
    customRow.hidden = dates.value !== "custom";
    const found = dates.value === "custom" && (!start.value || !end.value) ? [] : subjects();
    make.disabled = !found.length;
    count.textContent = found.length
      ? `${countText(kind, found.length)}: those with observations or T-TESS evaluations in these dates.`
      : `No ${kind.nouns[1]} have observations or T-TESS evaluations in these dates.`;
  };
  for (const control of [dates, start, end, campus]) control.addEventListener("change", update);

  const row = (label, control) => el("label", { className: "check" }, label, control);
  const dialog = el("dialog", { className: "observation-sheet grouped", "aria-label": `Export ${kind.title}` },
    el("header", { className: "sheet-header" },
      el("button", { type: "button", className: "secondary", onClick: close }, "Cancel"),
      el("h3", {}, `Export ${kind.title}`), make),
    el("div", { className: "observation-body" },
      el("div", { className: "profile-report-form" },
        row("Dates", dates), customRow, row("Period", grain), campuses.length > 1 ? row("Campus", campus) : null),
      el("p", { className: "muted small" }, `Like the profile pages: each profile covers every date chosen, and Average Over Time shows one point per period. The print window saves them as one PDF.`),
      count));
  dialog.addEventListener("cancel", close);
  document.body.append(dialog);
  update();
  dialog.showModal();
}

/// A profile page made ready for paper: its choosers and the Period control removed (the
/// export chose them), under a title like the app's PDFs ("Teacher Profile: Pat Lee").
export function printableProfile(kind, subject, node, displayName) {
  for (const control of node.querySelectorAll("select, input[type='search']")) (control.closest(".row, label") ?? control).remove();
  for (const bar of node.querySelectorAll(".period-bar")) bar.remove();
  return el("section", { className: "print-profile" },
    el("h2", { className: "print-profile-title" }, `${kind.single}: ${displayName(subject.name)}`), node);
}
