// The filters shared by every page, like the app's filter bar: Campus, Observer, Teacher,
// Grade, and Subject (each list narrowed by the others), a date range, and Hide Unscored.
// Saved in this browser, so they're still set next visit.

import { hasNoScores } from "./data.js";

export const dimensions = [
  { key: "campus", title: "Campus", value: (o) => o.school },
  { key: "observer", title: "Observer", value: (o) => o.observer },
  { key: "teacher", title: "Teacher", value: (o) => o.teacher },
  { key: "grade", title: "Grade", value: (o) => o.grade },
  { key: "subject", title: "Subject", value: (o) => o.subject },
];

export const notSet = "Not Set";

export const rangeChoices = [
  { key: "all", title: "All Dates" },
  { key: "schoolYear", title: "This School Year" },
  { key: "month", title: "This Month" },
  { key: "last30", title: "Last 30 Days" },
  { key: "custom", title: "Custom Dates…" },
];

const storageKey = "observationInsightsFilters";

/// selections: dimension key → array of kept values (no entry = everything).
export const filters = load();

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved) return { selections: saved.selections ?? {}, range: saved.range ?? { kind: "all" }, hideUnscored: saved.hideUnscored ?? true };
  } catch { /* start fresh */ }
  return { selections: {}, range: { kind: "all" }, hideUnscored: true };
}

export function save() {
  localStorage.setItem(storageKey, JSON.stringify(filters));
}

export function clearFilters() {
  filters.selections = {};
  filters.range = { kind: "all" };
  save();
}

export function activeCount() {
  return Object.keys(filters.selections).length + (filters.range.kind === "all" ? 0 : 1);
}

function valueOf(dimension, observation) {
  return dimension.value(observation) || notSet;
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
    case "custom": {
      if (!filters.range.start || !filters.range.end) return null;
      const end = new Date(`${filters.range.end}T00:00:00`);
      end.setDate(end.getDate() + 1);
      return { start: new Date(`${filters.range.start}T00:00:00`), end };
    }
    default:
      return null;
  }
}

/// The observations every filter keeps. `except` leaves one dimension out, for its own list.
/// `rated` decides what Hide Unscored keeps: scored observations by default, rated evaluations for T-TESS.
export function applyFilters(observations, settings, except = null, { ignoreDates = false, datesOnly = false, rated = null } = {}) {
  const bounds = ignoreDates ? null : dateBounds(settings);
  // Profiles use only the dates (and Hide Unscored), like the app's ProfileScope.
  const active = datesOnly ? [] : dimensions.filter((d) => d.key !== except && filters.selections[d.key]);
  const kept = Object.fromEntries(active.map((d) => [d.key, new Set(filters.selections[d.key])]));
  return observations.filter((observation) => {
    if (filters.hideUnscored && (rated ? !rated(observation) : hasNoScores(observation))) return false;
    if (bounds && (!observation.date || observation.date < bounds.start || observation.date >= bounds.end)) return false;
    return active.every((d) => kept[d.key].has(valueOf(d, observation)));
  });
}

/// The values a dimension's list offers: those in observations matching the other filters,
/// plus any still checked, in the app's order.
export function options(dimension, observations, settings, extra = {}) {
  const values = new Set(applyFilters(observations, settings, dimension.key, extra).map((o) => valueOf(dimension, o)));
  for (const value of filters.selections[dimension.key] ?? []) values.add(value);
  return [...values].sort((a, b) => compareValues(dimension.key, a, b));
}

export function compareValues(key, a, b) {
  if (a === notSet) return 1;
  if (b === notSet) return -1;
  if (key === "grade") return gradeRank(a) - gradeRank(b) || a.localeCompare(b);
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
  if (filters.range.kind !== "all") parts.push(rangeChoices.find((c) => c.key === filters.range.kind)?.title ?? "");
  if (filters.hideUnscored) parts.push("Unscored hidden");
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
