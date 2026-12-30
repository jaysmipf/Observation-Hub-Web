// The app's calculations, copied rule for rule: observation metrics (ObservationMetrics),
// periods (TimeGrain, PMRoutinePeriod), school days (CoachingRecord.networkDays), tiers, new
// teachers, and grade bands. When a rule changes in the app, change it here too.

import { notSet } from "./filters.js";

// MARK: Look-fors

export const lookFors = [
  { name: "Routines", category: "Learning Environment" },
  { name: "Classroom Management", category: "Learning Environment" },
  { name: "Classroom Culture", category: "Learning Environment" },
  { name: "Pacing", category: "Instructional Delivery" },
  { name: "Explicit Model", category: "Instructional Delivery" },
  { name: "Academic Language", category: "Instructional Delivery" },
  { name: "Questions & Tasks", category: "Instructional Delivery" },
  { name: "Frequent Practice", category: "Instructional Delivery" },
  { name: "Breadth of Practice", category: "Instructional Delivery" },
  { name: "Depth of Practice", category: "Instructional Delivery" },
  { name: "Checks for Understanding", category: "Monitoring & Responding to Student Learning" },
  { name: "Monitoring", category: "Monitoring & Responding to Student Learning" },
  { name: "Responding", category: "Monitoring & Responding to Student Learning" },
];

// MARK: Observation metrics

function mean(values) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function hasActionStep(observation) {
  return observation.actionSteps.length > 0 || observation.nextActionStep.length > 0;
}

/// Count, unique teachers, average (mean of each observation's average), High Quality rate
/// (observations averaging 3 or more, out of all observations), % With Action Step,
/// look-fors per observation, and category and look-for averages.
export function observationMetrics(observations) {
  const teachers = new Set();
  const averages = [];
  const lookForCounts = [];
  const categorySums = {};
  const lookForSums = {};
  let highQuality = 0;
  let withActionStep = 0;
  for (const observation of observations) {
    teachers.add(observation.employeeID || observation.teacher);
    let total = 0;
    let rated = 0;
    const categories = {};
    for (const lookFor of lookFors) {
      const rating = observation.scores[lookFor.name];
      if (rating == null) continue;
      total += rating;
      rated += 1;
      (categories[lookFor.category] ??= []).push(rating);
      (lookForSums[lookFor.name] ??= []).push(rating);
    }
    if (rated > 0) {
      const average = total / rated;
      averages.push(average);
      if (average >= 3) highQuality += 1;
    }
    for (const [category, ratings] of Object.entries(categories)) {
      (categorySums[category] ??= []).push(mean(ratings));
    }
    if (hasActionStep(observation)) withActionStep += 1;
    lookForCounts.push(rated);
  }
  const count = observations.length;
  return {
    count,
    uniqueTeachers: teachers.size,
    average: mean(averages),
    highQualityRate: count ? highQuality / count : null,
    actionStepRate: count ? withActionStep / count : null,
    lookForsPerObservation: mean(lookForCounts),
    categoryAverages: Object.fromEntries(Object.entries(categorySums).map(([k, v]) => [k, mean(v)])),
    lookForAverages: Object.fromEntries(Object.entries(lookForSums).map(([k, v]) => [k, mean(v)])),
  };
}

// MARK: Formatting (the app's scoreText, percentText, wholeText)

/// Rounded to this many decimals, halves away from zero, as in school: 2.125 → 2.13 (the app's
/// Double.roundedHalfUp). The tiny allowance lets a number that is a half on paper but stored a hair
/// under it (2.675) round up too. Every number on screen goes through here, never bare toFixed.
export function roundHalfUp(value, places = 0) {
  const scale = 10 ** places;
  const size = Math.floor(Math.abs(value) * scale + 0.5 + 1e-8) / scale;
  // Never "-0.00".
  return size === 0 ? 0 : value < 0 ? -size : size;
}

/// The number as a two-decimal score shows it, so words and colors at the 3 line agree with the
/// number beside them: 2.997 reads "3.00" and counts as 3.
export const asShown = (value) => roundHalfUp(value, 2);

/// "2.13": always this many decimals.
export const fixed = (value, places = 2) => roundHalfUp(value, places).toFixed(places);
/// "2.5" or "3": up to this many decimals.
export const upTo = (value, places = 1) => String(roundHalfUp(value, places));
/// "+0.13", "-0.13", "+0.00".
export const signed = (value, places = 2) => { const text = fixed(value, places); return text.startsWith("-") ? text : `+${text}`; };
/// A difference between two shares: 0.192 → "19.2 pts" (points, not a percent change).
export const points = (value) => `${fixed(value * 100, 1)} pts`;
export const signedPoints = (value) => `${signed(value * 100, 1)} pts`;
/// "13%", for chart callouts (the app's whole percents there).
export const wholePercent = (value) => `${fixed(value * 100, 0)}%`;

export const format = {
  score: (value) => (value == null ? "–" : fixed(value, 2)),
  percent: (value) => (value == null ? "–" : `${fixed(value * 100, 1)}%`),
  whole: (value) => (value == null ? "–" : roundHalfUp(value).toLocaleString()),
  count: (value) => value.toLocaleString(),
};

// MARK: Dates and periods

export function startOfDay(date) {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day;
}

export function addDays(date, days) {
  const day = new Date(date);
  day.setDate(day.getDate() + days);
  return day;
}

const short = (date) => date.toLocaleDateString(undefined, { month: "short", day: "numeric" });

/// "Nov 10 – 16, 2026" for a period's days.
export function periodDates(period) {
  const last = addDays(period.end, -1);
  if (period.start.getFullYear() !== last.getFullYear()) {
    return `${short(period.start)}, ${period.start.getFullYear()} – ${short(last)}, ${last.getFullYear()}`;
  }
  const sameMonth = period.start.getMonth() === last.getMonth();
  const end = sameMonth ? last.getDate() : short(last);
  return `${short(period.start)} – ${end}, ${last.getFullYear()}`;
}

/// PM Routine periods: the first starts on the first day of school (or July 1), each later one
/// the day after the previous one ends (PMRoutinePeriod.periods in the app).
export function routinePeriods(settings) {
  // Kept school years first (the app's PastSchoolYear), each from its own first day and named
  // with its year ("PM Routine 1 (2025–26)"), then this year's.
  const past = [...(settings.pastSchoolYears ?? [])].sort((a, b) => a.startYear - b.startYear).flatMap((year) =>
    routinePeriods({ routines: year.routines ?? [], schoolYearStart: year.firstDay != null ? new Date(year.firstDay * 1000) : null })
      .map((p) => ({ ...p, label: `${p.label} (${year.startYear}–${String(year.startYear + 1).slice(2)})` })));
  return [...past, ...currentRoutinePeriods(settings)];
}

/// This school year's PM Routine periods.
function currentRoutinePeriods(settings) {
  const routines = [...(settings.routines ?? [])]
    .map((r) => ({ name: r.name, endDate: new Date(r.endDate * 1000) }))
    .sort((a, b) => a.endDate - b.endDate);
  if (routines.length === 0) return [];
  const first = routines[0].endDate;
  const julyFirst = new Date(first.getMonth() >= 6 ? first.getFullYear() : first.getFullYear() - 1, 6, 1);
  const firstDay = settings.schoolYearStart ? startOfDay(settings.schoolYearStart) : null;
  let start = firstDay && firstDay <= first ? firstDay : julyFirst;
  return routines.map((routine) => {
    const end = addDays(startOfDay(routine.endDate), 1);
    const period = { start, end, label: routine.name };
    start = end;
    return period;
  });
}

/// The app's names for periods (TimeGrain raw values), as stored in shared data like the
/// Leader Board's ranks.
export const grainNames = { week: "Week", month: "Month", pmRoutine: "PM Routine" };

export const grains = [
  { key: "week", title: "Week", noun: "week" },
  { key: "month", title: "Month", noun: "month" },
  { key: "pmRoutine", title: "PM Routine", noun: "PM Routine" },
];

/// The period a date falls in for the chosen grain, or null.
export function periodFor(date, grain, routines) {
  if (!date) return null;
  if (grain === "week") {
    const start = startOfDay(date);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return { start, end: addDays(start, 7), label: start.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) };
  }
  if (grain === "month") {
    const start = new Date(date.getFullYear(), date.getMonth(), 1);
    return { start, end: new Date(date.getFullYear(), date.getMonth() + 1, 1), label: start.toLocaleDateString(undefined, { month: "short", year: "numeric" }) };
  }
  return routines.find((p) => date >= p.start && date < p.end) ?? null;
}

/// Observations grouped into periods, oldest first.
export function buckets(observations, grain, routines) {
  const groups = new Map();
  for (const observation of observations) {
    const period = periodFor(observation.date, grain, routines);
    if (!period) continue;
    const key = period.start.getTime();
    if (!groups.has(key)) groups.set(key, { period, observations: [] });
    groups.get(key).observations.push(observation);
  }
  return [...groups.values()].sort((a, b) => a.period.start - b.period.start);
}

/// "the week of Nov 9", "October", or the PM Routine's name, for "compared with…".
export function shortName(period, grain) {
  if (grain === "week") return `the week of ${short(period.start)}`;
  if (grain === "month") return period.start.toLocaleDateString(undefined, { month: "long" });
  return period.label;
}

// MARK: School days

/// All Districts: each campus's own district's days off (set by buildData), so an observation's
/// or feedback cycle record's school days follow its district, like the app's SchoolCalendar.
let campusHolidays = new Map();
export function setCampusHolidays(map) { campusHolidays = map; }

/// The days off for something at this campus: its district's in All Districts, otherwise `fallback`.
export function holidaysFor(campus, fallback) {
  return campusHolidays.get(campus) ?? fallback;
}

// MARK: Feedback cycle timing

/// School days feedback and the follow-up each get before a cycle is delayed (the app's
/// CycleTiming, setting `cycleTiming`): 1–10 each, 2 when missing or unreadable.
export function readCycleTiming(value) {
  const days = (v) => (Number.isInteger(v) && v >= 1 && v <= 10 ? v : 2);
  const object = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return { feedbackDays: days(object.feedbackDays), followUpDays: days(object.followUpDays) };
}

/// The open district's timing (in All Districts, the one every district shares, or null when they
/// differ) and, in All Districts, each campus's own district's (set by buildData), like the app's SchoolCalendar.
let sharedTiming = readCycleTiming(null);
let campusTiming = new Map();
export function setCycleTiming(shared, byCampus = new Map()) { sharedTiming = shared; campusTiming = byCampus; }
export function cycleTimingFor(campus) { return campusTiming.get(campus) ?? sharedTiming ?? readCycleTiming(null); }
export function sharedCycleTiming() { return sharedTiming; }

/// "1 school day", "3 school days".
export const schoolDaysLabel = (days) => (days === 1 ? "1 school day" : `${days} school days`);

/// "Waiting longer than 2 school days", for the Delayed alerts (CoachingStatus.delayedAlert).
export function delayedAlert() {
  const timing = sharedTiming;
  if (!timing) return "Waiting longer than the district allows";
  if (timing.feedbackDays === timing.followUpDays) return `Waiting longer than ${schoolDaysLabel(timing.feedbackDays)}`;
  return `Waiting longer than ${timing.feedbackDays} school days for feedback or ${timing.followUpDays} for a follow-up`;
}

/// Each day off from Holidays & Breaks, as start-of-day times. In All Districts, the days every
/// district is off (for counts that span districts, like a week's school days).
export function holidayDays(settings) {
  if (settings.holidaySet) return settings.holidaySet;
  const days = new Set();
  // Kept school years' holidays too, so last year's dates skip last year's days off.
  for (const holiday of [...(settings.pastSchoolYears ?? []).flatMap((y) => y.holidays ?? []), ...(settings.holidays ?? [])]) {
    let day = startOfDay(new Date(holiday.start * 1000));
    const last = startOfDay(new Date(holiday.end * 1000));
    while (day <= last) {
      days.add(day.getTime());
      day = addDays(day, 1);
    }
  }
  return days;
}

const isWeekend = (date) => date.getDay() === 0 || date.getDay() === 6;

/// Weekdays from `start` through `end` (both included), minus holidays (NETWORKDAYS).
export function networkDays(start, end, holidays) {
  const first = startOfDay(start < end ? start : end);
  const last = startOfDay(start < end ? end : start);
  let count = 0;
  for (let day = first; day <= last; day = addDays(day, 1)) {
    if (!isWeekend(day) && !holidays.has(day.getTime())) count += 1;
  }
  return start <= end ? count : -count;
}

/// School days in a period, and how many have passed by the latest observation date.
export function schoolDays(period, dataThrough, holidays) {
  const lastDay = addDays(period.end, -1);
  const total = Math.max(networkDays(period.start, lastDay, holidays), 0);
  if (!dataThrough || dataThrough >= lastDay) return { elapsed: total, total };
  if (dataThrough < period.start) return { elapsed: 0, total };
  return { elapsed: Math.max(networkDays(period.start, dataThrough, holidays), 0), total };
}

// MARK: Teacher groups

/// The tier in effect on the observation's date (today's when it has no date, like the app), or "No Tier".
export function tierFor(observation, settings) {
  const history = settings.tierHistory[observation.employeeID];
  if (!history) return "No Tier";
  const date = observation.date ?? new Date();
  const current = history.filter((entry) => entry.effectiveDate <= date)
    .sort((a, b) => b.effectiveDate - a.effectiveDate)[0];
  return current?.tier || "No Tier";
}

/// Whether the district uploaded a teacher list ("newTeachers", "tia", "doi"); without a
/// list everyone is Unknown (TeacherList and hasUploaded in the app).
export function hasTeacherList(settings, list) {
  if (settings.uploadedLists?.has(list)) return true;
  if (list === "newTeachers") return settings.newTeacherIDs.size > 0;
  if (list === "tia") return Object.keys(settings.tia ?? {}).length > 0;
  if (list === "doi") return (settings.doi?.size ?? 0) > 0;
  return false;
}

/// Whether the teacher's district uploaded the list, so not being on it means something. In All
/// Districts, `withoutList` has the teachers of districts that haven't (hasList in the app).
const hasListFor = (settings, list, employeeID) => hasTeacherList(settings, list) && !settings.withoutList?.[list]?.has(employeeID);

/// New Teacher or Experienced, or Unknown before a New Teacher list is uploaded.
export function newTeacherStatus(observation, settings) {
  if (!hasListFor(settings, "newTeachers", observation.employeeID)) return "Unknown";
  return settings.newTeacherIDs.has(observation.employeeID) ? "New Teacher" : "Experienced";
}

/// TIA designations in order, then Non-TIA, or Unknown before a TIA file is uploaded (public; TIADesignation in the app).
export const tiaDesignations = ["Acknowledged", "Recognized", "Exemplary", "Master"];

export function tiaStatus(observation, settings) {
  if (!hasListFor(settings, "tia", observation.employeeID)) return "Unknown";
  return settings.tia?.[observation.employeeID] ?? "Non-TIA";
}

/// DOI or Not DOI, or Unknown before a DOI file is uploaded.
export function doiStatus(observation, settings) {
  if (!hasListFor(settings, "doi", observation.employeeID)) return "Unknown";
  return settings.doi?.has(observation.employeeID) ? "DOI" : "Not DOI";
}

const lastGroupValues = new Set(["No Tier", "Experienced", "Unknown", "Non-TIA", "Not DOI"]);

/// Teacher groups in order: Tier 1 … 3, New Teacher, Acknowledged … Master, DOI, then No Tier,
/// Experienced, Unknown, Non-TIA, and Not DOI (GroupOrder in the app).
export function compareTeacherGroups(a, b) {
  const last = (n) => (lastGroupValues.has(n) ? 1 : 0);
  const tia = (n) => { const i = tiaDesignations.indexOf(n); return i < 0 ? 99 : i; };
  return last(a) - last(b) || tia(a) - tia(b) || a.localeCompare(b, undefined, { numeric: true });
}

/// Grades in grade order (Pre-K, Early Elementary, Kindergarten, First … Twelfth, Secondary).
export function compareGrades(a, b) {
  const words = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"];
  const rank = (g) => {
    const name = g.toLowerCase();
    if (["pre-k", "prek", "pk"].includes(name)) return 1;
    if (name === "early elementary") return 2;
    if (["kindergarten", "k"].includes(name)) return 3;
    if (words.includes(name)) return words.indexOf(name) + 11;
    if (name === "secondary") return 30;
    return 900;
  };
  return rank(a) - rank(b) || a.localeCompare(b);
}

const gradeBandNames = ["Elementary School", "Intermediate School", "Middle School", "Junior High School", "High School", "Other"];

export function gradeBand(campus, settings) {
  const chosen = settings.gradeBands[campus.toLowerCase()];
  if (chosen) return chosen;
  const name = campus.toLowerCase();
  if (name.includes("elementary")) return "Elementary School";
  if (name.includes("intermediate")) return "Intermediate School";
  if (name.includes("middle")) return "Middle School";
  if (name.includes("junior high") || name.includes("jr. high") || name.includes("jr high")) return "Junior High School";
  if (name.includes("high")) return "High School";
  return "Other";
}

export const gradeBandRank = (band) => {
  const index = gradeBandNames.indexOf(band);
  return index < 0 ? 99 : index;
};

/// All Districts groups by District first (FilterDimension.district in the app).
export const districtGrouping = { key: "district", title: "District", plural: "Districts", value: (o, settings) => settings.districtByCampus?.[o.school] ?? "" };

/// The Group By choices offered: District first in All Districts.
export function availableGroupings(settings) {
  const shown = settings?.anonymousTeachers ? groupings.filter((g) => g.key !== "teacher") : groupings;
  return settings?.isAllDistricts ? [districtGrouping, ...shown] : shown;
}

/// The Group By choices on Trends' table (FilterDimension.groupings in the app).
export const groupings = [
  { key: "campus", title: "Campus", plural: "Campuses", value: (o) => o.school },
  { key: "observer", title: "Observer", plural: "Observers", value: (o) => o.observer },
  { key: "teacher", title: "Teacher", plural: "Teachers", value: (o) => o.teacher },
  { key: "grade", title: "Grade", plural: "Grades", value: (o) => o.grade },
  { key: "subject", title: "Subject", plural: "Subjects", value: (o) => o.subject },
  { key: "gradeBand", title: "Grade Band", plural: "Grade Bands", value: (o, settings) => gradeBand(o.school, settings) },
];

export function groupValue(grouping, observation, settings) {
  return grouping.value(observation, settings) || notSet;
}

// MARK: School years

export function schoolYearContaining(date) {
  const startYear = date.getMonth() >= 6 ? date.getFullYear() : date.getFullYear() - 1;
  return { startYear, start: new Date(startYear, 6, 1), name: `${startYear}–${String(startYear + 1).slice(2)}` };
}

// MARK: This school year vs. last (the app's YearSpans, SharedLookFors, ReturningTeacher)

/// A school year's First Day of School: this year's from School Calendar, an earlier one's from
/// Past School Years (null when not known).
export function firstDayOf(startYear, settings) {
  const start = settings.schoolYearStart;
  if (start && schoolYearContaining(start).startYear === startYear) return startOfDay(start);
  const past = (settings.pastSchoolYears ?? []).find((y) => y.startYear === startYear);
  return past?.firstDay != null ? startOfDay(new Date(past.firstDay * 1000)) : null;
}

/// The day `count` school days after `date` (weekends and holidays skipped).
function addingSchoolDays(date, count, holidays) {
  let day = startOfDay(date);
  for (let left = count, steps = 0; left > 0 && steps < 3660; steps += 1) {
    day = addDays(day, 1);
    if (day.getDay() !== 0 && day.getDay() !== 6 && !holidays.has(day.getTime())) left -= 1;
  }
  return day;
}

/// This school year so far and the matching part of last year: lined up by school days from each
/// year's First Day of School when both are known, else by calendar date from July 1.
export function yearSpans(latest, settings) {
  const year = schoolYearContaining(latest);
  const lastName = `${year.startYear - 1}–${String(year.startYear).slice(2)}`;
  const through = startOfDay(latest);
  const holidays = holidayDays(settings);
  const thisFirst = firstDayOf(year.startYear, settings);
  const lastFirst = firstDayOf(year.startYear - 1, settings);
  const short = (d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  if (thisFirst && lastFirst && thisFirst <= through) {
    const days = Math.max(networkDays(thisFirst, through, holidays), 1);
    const lastEnd = new Date(year.startYear, 5, 30);
    let lastThrough = addingSchoolDays(lastFirst, days - 1, holidays);
    if (lastThrough > lastEnd) lastThrough = lastEnd;
    return { year, lastName, thisStart: thisFirst, through, lastStart: lastFirst, lastThrough, bySchoolDays: true, schoolDays: days,
      explanation: `${year.name} from its first day (${short(thisFirst)}) through ${short(through)}, ${days} school days, compared with the first ${days} school days of ${lastName} (${short(lastFirst)} through ${short(lastThrough)}). Lined up by school days from each year's First Day of School, so holidays and different start dates don't skew it.` };
  }
  const lastThrough = new Date(through); lastThrough.setFullYear(lastThrough.getFullYear() - 1);
  return { year, lastName, thisStart: year.start, through, lastStart: new Date(year.startYear - 1, 6, 1), lastThrough, bySchoolDays: false, schoolDays: null,
    explanation: `${year.name} from July 1 through ${short(through)}, compared with the same dates in ${lastName}. Set the First Day of School (and keep last year's with Start a New School Year) to line the years up by school days instead.` };
}

export const inThisYear = (spans, date) => !!date && startOfDay(date) >= spans.thisStart && startOfDay(date) <= spans.through;
export const inLastYear = (spans, date) => !!date && startOfDay(date) >= spans.lastStart && startOfDay(date) <= spans.lastThrough;

/// Look-fors scored in both lists, in the usual order.
export function sharedLookFors(first, second) {
  const scored = (list) => new Set(list.flatMap((o) => lookFors.filter((l) => o.scores[l.name] != null).map((l) => l.name)));
  const a = scored(first), b = scored(second);
  return lookFors.map((l) => l.name).filter((name) => a.has(name) && b.has(name));
}

/// The Observation Average over these look-fors: each observation's own average, then the average of
/// those, so it matches the Observation Average on every other page.
export function sharedAverage(observations, names) {
  const averages = observations.map((o) => mean(names.map((n) => o.scores[n]).filter((v) => v != null))).filter((v) => v != null);
  return mean(averages);
}

/// Teachers observed in both spans: each one's average last year and this year, lowest change first.
export function returningTeachers(spans, observations, names) {
  const byTeacher = new Map();
  for (const o of observations) {
    const key = o.employeeID || o.teacher;
    if (!byTeacher.has(key)) byTeacher.set(key, []);
    byTeacher.get(key).push(o);
  }
  const found = [];
  for (const [key, list] of byTeacher) {
    const before = list.filter((o) => inLastYear(spans, o.date)), now = list.filter((o) => inThisYear(spans, o.date));
    const last = sharedAverage(before, names), current = sharedAverage(now, names);
    if (last == null || current == null) continue;
    const latest = now.reduce((a, b) => (!a || b.date > a.date ? b : a), null);
    found.push({ key, name: latest?.teacher ?? key, campus: latest?.school ?? "", lastYear: last, thisYear: current, change: current - last,
      lastCount: before.length, thisCount: now.length });
  }
  return found.sort((a, b) => (a.change - b.change) || a.name.localeCompare(b.name));
}
