// Small helpers several files use, kept in one place so a fix reaches every one of them. Nothing
// here imports another file, so any file can use it.

// MARK: Words and names

/// "1 observation", "1,204 observations".
export const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

/// Text with only its letters and numbers, in lowercase: headings and answers compared loosely.
export const lettersAndDigits = (text) => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/// Sorts names the way people do: "Room 2" before "Room 10", ignoring case.
export const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/// Whether two names are the same, ignoring case and spaces around them (two blanks are the same).
export const sameText = (a, b) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/// Whether two IDs are the same, ignoring case (the app writes them in capitals). Blanks never are.
export const sameID = (a, b) => a != null && b != null && String(a).toLowerCase() === String(b).toLowerCase();

/// "Lee, Pat" → ["Lee", "Pat"].
export const splitLastFirst = (name) => {
  const comma = name.indexOf(",");
  return comma < 0 ? [name, ""] : [name.slice(0, comma).trim(), name.slice(comma + 1).trim()];
};

/// "Pat Lee" → ["Lee", "Pat"].
export const splitFirstLast = (name) => {
  const trimmed = name.trim();
  const space = trimmed.lastIndexOf(" ");
  return space < 0 ? [trimmed, ""] : [trimmed.slice(space + 1), trimmed.slice(0, space)];
};

// MARK: Dates

/// From Sunday, like getDay().
export const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/// A date as "2026-10-05", in this computer's time zone.
export const isoDay = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/// The same from the app's records, which keep dates in seconds; null without one.
export const isoDayFromSeconds = (seconds) => (seconds == null ? null : isoDay(new Date(seconds * 1000)));

/// The days that can be entered by hand (the app's SchoolYearDates): the current school year, July
/// 1–June 30, as { min, max } for a date input. `next`: the next school year too.
export function schoolYearDates({ next = false, now = new Date() } = {}) {
  const start = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  const name = (year) => `${year}–${String(year + 1).slice(2)}`;
  const end = start + (next ? 2 : 1);
  return {
    min: `${start}-07-01`, max: `${end}-06-30`,
    message: `The date must be in the ${next ? `${name(start)} or ${name(start + 1)}` : name(start)} school year (Jul 1, ${start} – Jun 30, ${end}).`,
  };
}

/// What to say about a date input's day that isn't in those dates; null when it's fine, blank, or
/// the day already saved. A date input's `min` and `max` don't stop a typed date, so check before saving.
export const dateProblem = (value, dates, saved = null) =>
  (!value || value === saved || (value.length === 10 && value >= dates.min && value <= dates.max) ? null : dates.message);

/// The Monday starting a date's week.
export const mondayOf = (date) => {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
};

// MARK: Numbers

export function mean(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/// Whether an upload would remove so many that it was probably only part of an export, so it asks
/// first: more than 25, or at least 5 and more than 5% (the app's ObservationStore.isLargeRemoval;
/// the database's upload functions follow the same rule).
export const isLargeRemoval = (missing, active) => missing > 25 || (missing >= 5 && missing > 0.05 * active);

/// Whether a name only stands in for a teacher who has none: blank, the ID, or "Employee <ID>"
/// (the app's KnownTeacher.isStandIn; the database's is_stand_in_name, 0063).
export const isStandInName = (name, employeeID) => {
  const id = String(employeeID ?? "").trim().toLowerCase();
  return ["", "unknown", id, `employee ${id}`].includes(String(name ?? "").trim().toLowerCase());
};

/// The names a district's files give teachers, by Employee ID: the first real one in the lists
/// ([{ employeeID, name }], best source first, newest first).
export function fileTeacherNames(...lists) {
  const names = new Map();
  for (const { employeeID, name } of lists.flat()) {
    if (employeeID && !names.has(employeeID) && !isStandInName(name, employeeID)) names.set(employeeID, name);
  }
  return names;
}
