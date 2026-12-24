// The filters shared by every page, like the app's filter bar: Campus, Observer, Grade,
// Subject, Teacher, Teacher Tier, New Teacher, Grade Band, Day of Week, and Document Status
// (each list narrowed by the others), a date range, and the Display settings (Hide Unscored,
// Hide Unreleased, Shown Campuses). Saved in this browser, so they're still set next visit.

import { hasNoScores } from "./data.js";
import { tierFor, gradeBand, routinePeriods, newTeacherStatus, tiaStatus, doiStatus, hasTeacherList, compareTeacherGroups } from "./metrics.js";
import { storage } from "./storage.js";

const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/// "Viewed on …" → Viewed, "Viewable on …" → Released, Not Viewed, "Not Viewable" → Not Released.
export function documentStatusName(item) {
  const value = (item.documentStatus ?? "").trim().toLowerCase();
  if (value.startsWith("viewed")) return "Viewed";
  if (value.startsWith("viewable")) return "Released, Not Viewed";
  if (value.startsWith("not viewable")) return "Not Released";
  return "";
}

/// Each filter in the app's order. `shown` says whether this person's data has it: tiers and
/// new-teacher status only when they were shared, Document Status only when the exports have it.
export const dimensions = [
  // All Districts only: each campus's district.
  { key: "district", title: "District", value: (o, s) => s.districtByCampus?.[o.school] ?? "", shown: (data) => data.isAllDistricts },
  { key: "campus", title: "Campus", value: (o) => o.school },
  { key: "observer", title: "Observer", value: (o) => o.observer },
  { key: "grade", title: "Grade", value: (o) => o.grade },
  { key: "subject", title: "Subject", value: (o) => o.subject },
  { key: "teacher", title: "Teacher", value: (o) => o.teacher, shown: (data) => !data.settings.anonymousTeachers },
  { key: "tier", title: "Teacher Tier", value: (o, s) => tierFor(o, s), shown: (data) => Object.keys(data.settings.tierHistory).length > 0 },
  { key: "newTeacher", title: "New Teacher", value: (o, s) => newTeacherStatus(o, s), shown: (data) => hasTeacherList(data.settings, "newTeachers") },
  { key: "tia", title: "TIA Designation", value: (o, s) => tiaStatus(o, s), shown: (data) => hasTeacherList(data.settings, "tia") && !data.settings.anonymousTeachers },
  { key: "doi", title: "DOI", value: (o, s) => doiStatus(o, s), shown: (data) => hasTeacherList(data.settings, "doi") && !data.settings.anonymousTeachers },
  { key: "gradeBand", title: "Grade Band", value: (o, s) => gradeBand(o.school, s) },
  { key: "weekday", title: "Day of Week", value: (o) => (o.date ? weekdayNames[o.date.getDay()] : ""),
    order: (a, b) => ((weekdayNames.indexOf(a) + 6) % 7) - ((weekdayNames.indexOf(b) + 6) % 7) },
  { key: "documentStatus", title: "Document Status", value: (o) => documentStatusName(o),
    shown: (data) => data.observations.some((o) => o.documentStatus) || data.ttess.some((t) => t.documentStatus) },
];

export const notSet = "Not Set";

export const rangeChoices = [
  { key: "all", title: "All Dates" },
  { key: "schoolYear", title: "This School Year" },
  { key: "month", title: "This Month" },
  { key: "last30", title: "Last 30 Days" },
  { key: "custom", title: "Custom Dates…" },
];

/// The date menu: the fixed choices, each school year in the data (July 1 – June 30, newest
/// first), and each PM Routine, like the app's date menu.
export function dateChoices(settings, items) {
  const years = [...new Set(items.filter((o) => o.date).map((o) => (o.date.getMonth() >= 6 ? o.date.getFullYear() : o.date.getFullYear() - 1)))]
    .sort((a, b) => b - a)
    .map((year) => ({ key: `year:${year}`, title: `${year}–${String(year + 1).slice(2)} School Year` }));
  const routines = routinePeriods(settings).map((p) => ({ key: `routine:${p.label}`, title: p.label }));
  return [...rangeChoices.slice(0, 4), ...years, ...routines, rangeChoices[4]];
}

export function rangeTitle(settings, items) {
  return dateChoices(settings, items).find((c) => c.key === filters.range.kind)?.title ?? "Custom Dates";
}

const storageKey = "observationHubFilters";

/// selections: dimension key → array of kept values (no entry = everything).
export const filters = load();

function load() {
  try {
    const saved = JSON.parse(storage.getItem(storageKey));
    if (saved) {
      return {
        selections: saved.selections ?? {}, range: saved.range ?? { kind: "all" }, hideUnscored: saved.hideUnscored ?? true,
        hideUnreleased: saved.hideUnreleased ?? false, hiddenCampuses: saved.hiddenCampuses ?? [],
      };
    }
  } catch { /* start fresh */ }
  return { selections: {}, range: { kind: "all" }, hideUnscored: true, hideUnreleased: false, hiddenCampuses: [] };
}

export function save() {
  storage.setItem(storageKey, JSON.stringify(filters));
}

export function clearFilters() {
  filters.selections = {};
  filters.range = { kind: "all" };
  save();
}

export function activeCount() {
  return Object.keys(filters.selections).length + (filters.range.kind === "all" ? 0 : 1);
}

function valueOf(dimension, observation, settings) {
  return dimension.value(observation, settings) || notSet;
}

/// The start and end (inclusive) of the chosen date range, or null for All Dates.
export function dateBounds(settings, now = new Date()) {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const endOfToday = new Date(today);
  endOfToday.setDate(endOfToday.getDate() + 1);
  switch (filters.range.kind) {
    case "schoolYear": {
      // The first day of school when it's set and has started, otherwise July 1.
      const july = new Date(today.getMonth() >= 6 ? today.getFullYear() : today.getFullYear() - 1, 6, 1);
      const first = settings?.schoolYearStart;
      const start = first && first <= now && first >= july ? new Date(first) : july;
      return { start, end: endOfToday };
    }
    case "month":
      return { start: new Date(today.getFullYear(), today.getMonth(), 1), end: new Date(today.getFullYear(), today.getMonth() + 1, 1) };
    case "last30": {
      const start = new Date(today);
      start.setDate(start.getDate() - 29);
      return { start, end: endOfToday };
    }
    default:
      if (filters.range.kind.startsWith("year:")) {
        const year = Number(filters.range.kind.slice(5));
        return { start: new Date(year, 6, 1), end: new Date(year + 1, 6, 1) };
      }
      if (filters.range.kind.startsWith("routine:")) {
        const period = routinePeriods(settings ?? {}).find((p) => p.label === filters.range.kind.slice(8));
        return period ? { start: period.start, end: period.end } : null;
      }
      return null;
    case "custom": {
      if (!filters.range.start || !filters.range.end) return null;
      const end = new Date(`${filters.range.end}T00:00:00`);
      end.setDate(end.getDate() + 1);
      return { start: new Date(`${filters.range.start}T00:00:00`), end };
    }
  }
}

/// The observations every filter keeps. `except` leaves one dimension out, for its own list.
/// `withUnreleased` keeps items Hide Unreleased hides (Document Status).
/// `rated` decides what Hide Unscored keeps: scored observations by default, rated evaluations for T-TESS.
export function applyFilters(observations, settings, except = null, { ignoreDates = false, datesOnly = false, rated = null, withUnreleased = false } = {}) {
  const bounds = ignoreDates ? null : dateBounds(settings);
  // Profiles use only the dates (and Hide Unscored), like the app's ProfileScope.
  const active = datesOnly ? [] : dimensions.filter((d) => d.key !== except && filters.selections[d.key]);
  const kept = Object.fromEntries(active.map((d) => [d.key, new Set(filters.selections[d.key])]));
  const hidden = new Set(filters.hiddenCampuses);
  return observations.filter((observation) => {
    // Display settings (not cleared by Clear Filters): Shown Campuses, Hide Unscored, Hide Unreleased.
    if (hidden.size && hidden.has(observation.school)) return false;
    if (filters.hideUnscored && (rated ? !rated(observation) : hasNoScores(observation))) return false;
    if (filters.hideUnreleased && !withUnreleased && documentStatusName(observation) === "Not Released") return false;
    if (bounds && (!observation.date || observation.date < bounds.start || observation.date >= bounds.end)) return false;
    return active.every((d) => kept[d.key].has(valueOf(d, observation, settings)));
  });
}

/// The values a dimension's list offers: those in observations matching the other filters,
/// plus any still checked, in the app's order.
export function options(dimension, observations, settings, extra = {}) {
  const values = new Set(applyFilters(observations, settings, dimension.key, extra).map((o) => valueOf(dimension, o, settings)));
  for (const value of filters.selections[dimension.key] ?? []) values.add(value);
  return [...values].sort((a, b) => compareValues(dimension.key, a, b));
}

export function compareValues(key, a, b) {
  if (a === notSet) return 1;
  if (b === notSet) return -1;
  if (key === "grade") return gradeRank(a) - gradeRank(b) || a.localeCompare(b);
  if (key === "gradeBand") {
    const bands = ["Elementary School", "Intermediate School", "Middle School", "High School", "Other"];
    return bands.indexOf(a) - bands.indexOf(b);
  }
  if (key === "weekday") return ((weekdayNames.indexOf(a) + 6) % 7) - ((weekdayNames.indexOf(b) + 6) % 7);
  if (["tier", "newTeacher", "tia", "doi"].includes(key)) return compareTeacherGroups(a, b);
  if (key === "documentStatus") {
    const order = ["Viewed", "Released, Not Viewed", "Not Released"];
    return order.indexOf(a) - order.indexOf(b);
  }
  return a.localeCompare(b, undefined, { numeric: true });
}

const namedGrades = (() => {
  const ranks = {
    "pre-k": 1, prek: 1, pk: 1, "pre-kindergarten": 1, prekindergarten: 1,
    "early elementary": 2, ee: 2, "early education": 2,
    kindergarten: 3, k: 3, kg: 3, secondary: 30,
  };
  ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"]
    .forEach((word, index) => { ranks[word] = index + 11; });
  return ranks;
})();

/// Pre-K, Early Elementary, Kindergarten, grades 1–12, then Secondary (GroupOrder in the app).
function gradeRank(grade) {
  const name = grade.toLowerCase().trim();
  if (namedGrades[name] != null) return namedGrades[name];
  const number = parseInt(name.replace(/\D/g, ""), 10);
  return number >= 1 && number <= 12 ? number + 10 : 900;
}

/// Keeps only `values` for a dimension; every value (or none chosen) clears it.
export function setSelection(key, values, allValues) {
  if (!values || values.length === allValues.length) delete filters.selections[key];
  else filters.selections[key] = values;
  save();
}

/// "Filtered: Campus (2), Since Aug 1" style summary.
export function summary(settings) {
  const parts = dimensions.filter((d) => filters.selections[d.key]).map((d) => {
    const values = filters.selections[d.key];
    return values.length === 1 ? values[0] : `${d.title} (${values.length})`;
  });
  if (filters.range.kind !== "all") parts.push(rangeChoices.find((c) => c.key === filters.range.kind)?.title ?? filters.range.kind.replace(/^\w+:/, ""));
  if (filters.hideUnscored) parts.push("Unscored hidden");
  if (filters.hideUnreleased) parts.push("Unreleased hidden");
  if (filters.hiddenCampuses.length) parts.push(`${filters.hiddenCampuses.length} ${filters.hiddenCampuses.length === 1 ? "campus" : "campuses"} hidden`);
  return parts.join(" · ");
}

const isoDay = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/// Clicking a period on a chart sets the dates to that period; clicking it again clears them
/// (DashboardModel.toggleRange in the app).
export function togglePeriodRange(period) {
  const last = new Date(period.end);
  last.setDate(last.getDate() - 1);
  const range = { kind: "custom", start: isoDay(period.start), end: isoDay(last) };
  const same = filters.range.kind === "custom" && filters.range.start === range.start && filters.range.end === range.end;
  filters.range = same ? { kind: "all" } : range;
  save();
}

/// Clicking a group (a campus, observer…) keeps only it in that filter; again clears it.
export function toggleValue(key, value) {
  const current = filters.selections[key];
  if (current && current.length === 1 && current[0] === value) delete filters.selections[key];
  else filters.selections[key] = [value];
  save();
}
