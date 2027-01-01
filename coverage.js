// Coverage (the app's CoverageView): which teachers have and haven't been observed (or
// evaluated). With a Teacher Roster everyone on it counts; otherwise everyone observed. The dates are
// Showing's, or its own Other Dates (Last 30 Days, This School Year), which it opens on. Observations /
// T-TESS switch (each remembers its dates), by campus, not observed, and visit frequency.

import { el, tile, headline, info, table, displayDate } from "./ui.js";
import { networkDays, holidayDays, holidaysFor, addDays, startOfDay, tierFor, gradeBand, hasTeacherList, newTeacherStatus, tiaStatus, doiStatus, format, periodDates } from "./metrics.js";
import { applyFilters, filters, dateBounds, compareValues } from "./filters.js";
import { scopeOf, showingBar, showingHelp, everyDateNote } from "./showing.js";
import { filteredTTESS } from "./ttess.js";
import { timeOfDayGrid, startHour, dayTimeExplanation } from "./timeofday.js";
import { displayName } from "./names.js";
import { visibleRoster } from "./roles.js";

/// Dates only Coverage has, beside Showing.
const otherDates = [
  { key: "last30Days", title: "Last 30 Days", name: "in the last 30 days" },
  { key: "thisSchoolYear", title: "This School Year", name: "this school year" },
];

/// An Other Dates choice's start, and end (the day after the last day).
function otherInterval(key, settings, now = new Date()) {
  const tomorrow = addDays(startOfDay(now), 1);
  if (key !== "thisSchoolYear") return { start: addDays(tomorrow, -30), end: tomorrow };
  // July 1 (or the first day of school, when set and later) through today.
  const july = new Date(now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1, 6, 1);
  const first = settings.schoolYearStart ? startOfDay(settings.schoolYearStart) : null;
  const start = first && first > july ? first : july;
  return { start: start < tomorrow ? start : tomorrow, end: tomorrow };
}

/// The dates Coverage counts visits in (coveredDates in the app): { start, end, name, caption, other }.
/// Dates in the filters are the outer limit on every page, so Other Dates wait until they're cleared.
/// `list`: the observations or evaluations the filters keep, dates included.
export function coveredDates(list, settings, view, ttess) {
  const limit = filters.range.kind !== "all" ? dateBounds(settings) : null;
  const saved = (ttess ? view.coverageTTESSDates : view.coverageDates) ?? (ttess ? "thisSchoolYear" : "last30Days");
  if (saved === "showing" || limit) {
    const scope = scopeOf(list, settings, view, ttess ? "evaluations" : "observations");
    if (scope.start) {
      return {
        start: limit && limit.start > scope.start ? limit.start : scope.start, end: limit && limit.end < scope.end ? limit.end : scope.end,
        name: scope.name, caption: scope.caption.split(", compared with")[0], other: null,
      };
    }
    // Nothing matches: the dates in the filters, or the last 30 days.
    if (limit) return { ...limit, name: "in these dates", caption: scope.caption, other: null };
  }
  const choice = otherDates.find((d) => d.key === saved) ?? otherDates[0];
  const dates = otherInterval(choice.key, settings);
  return { ...dates, name: choice.name, caption: `${choice.title} · ${periodDates(dates)}`, other: saved === "showing" ? null : choice.key };
}

const shortDate = displayDate;

export function coveragePage({ data, view, setView, access = null }) {
  const { settings } = data;
  const roster = visibleRoster(settings.roster, access);
  const ttess = view.coverageUsesTTESS === true && data.ttess.length > 0;
  const noun = ttess ? "evaluation" : "observation";
  const verb = ttess ? "evaluated" : "observed";
  const span = coveredDates(ttess ? filteredTTESS(data) : applyFilters(data.observations, settings), settings, view, ttess);
  // Every filter but the dates, so teachers last seen before these dates still appear.
  const visits = ttess ? filteredTTESS(data, { ignoreDates: true }) : applyFilters(data.observations, settings, null, { ignoreDates: true });
  const everything = ttess ? data.ttess : data.observations;
  const inWindow = (date) => date && date >= span.start && date < span.end;

  // Each teacher: on the roster (narrowed by the campus, grade band, and teacher filters), or
  // everyone with a visit when there's no roster.
  const byTeacher = new Map();
  for (const v of visits) {
    const key = v.employeeID || v.teacher;
    if (!byTeacher.has(key)) byTeacher.set(key, []);
    byTeacher.get(key).push(v);
  }
  let teachers;
  if (roster.length) {
    const names = new Map();
    for (const o of everything) {
      const key = o.employeeID || o.teacher;
      if (!names.has(key) || (o.date && o.date > names.get(key).date)) names.set(key, { name: o.teacher, date: o.date ?? new Date(0) });
    }
    const keep = (entry) => {
      if (filters.hiddenCampuses.includes(entry.campus)) return false;
      const campuses = filters.selections.campus;
      if (campuses && !campuses.includes(entry.campus)) return false;
      const bands = filters.selections.gradeBand;
      if (bands && !bands.includes(gradeBand(entry.campus, settings))) return false;
      // The teacher's own groups, today's tier (like the app).
      const person = { employeeID: entry.employeeID, date: new Date() };
      return [["tier", tierFor], ["newTeacher", newTeacherStatus], ["tia", tiaStatus], ["doi", doiStatus]]
        .every(([key, of]) => !filters.selections[key] || filters.selections[key].includes(of(person, settings)));
    };
    teachers = roster.filter(keep).map((entry) => {
      const list = byTeacher.get(entry.employeeID) ?? [];
      return summarize(entry.employeeID, entry.name ? displayName(entry.name) : names.get(entry.employeeID)?.name ?? `Employee ${entry.employeeID}`, entry.campus, list, inWindow);
    });
    if (filters.selections.teacher) teachers = teachers.filter((t) => filters.selections.teacher.includes(t.name));
  } else {
    teachers = [...byTeacher].map(([key, list]) => {
      const latest = list.reduce((a, b) => ((b.date ?? 0) > (a.date ?? 0) ? b : a));
      return summarize(key, latest.teacher, latest.school, list, inWindow);
    });
  }
  teachers.sort((a, b) => a.name.localeCompare(b.name));
  const notObserved = teachers.filter((t) => t.inWindow === 0);
  const observed = teachers.length - notObserved.length;
  const coverage = teachers.length ? observed / teachers.length : null;

  // Showing with Other Dates beside it, and the Observations / T-TESS switch
  const switcher = data.ttess.length ? el("div", { className: "segmented", role: "radiogroup", "aria-label": "Coverage of" },
    [[false, "Observations"], [true, "T-TESS"]].map(([value, title]) => el("button", {
      type: "button", role: "radio", "aria-checked": ttess === value ? "true" : "false", className: ttess === value ? "selected" : null,
      onClick: () => setView({ coverageUsesTTESS: value }),
    }, title))) : null;
  const dated = filters.range.kind !== "all" && dateBounds(settings) != null;
  const datesKey = ttess ? "coverageTTESSDates" : "coverageDates";
  const otherPicker = el("select", {
    "aria-label": "Other Dates", disabled: dated, title: dated ? "Clear the dates in the filters to use these" : null,
    onChange: (e) => setView({ [datesKey]: e.target.value }),
  },
  span.other ? null : el("option", { value: "", selected: true, disabled: true }, "Other Dates"),
  otherDates.map((d) => el("option", { value: d.key, selected: d.key === span.other }, d.title)));
  const page = el("div", {}, showingBar(view, setView, settings, {
    caption: span.caption, other: span.other != null, onChoose: () => (span.other ? { [datesKey]: "showing" } : {}),
    extra: [otherPicker, switcher].filter(Boolean),
    explanation: `Counts teachers ${verb} in ${span.other ? "the dates in Other Dates" : showingHelp(view, `${noun}s`)}. Other Dates are only for this page, and aren't offered while the filters have dates. ${roster.length ? "Everyone on the Teacher Roster you can see" : `Every teacher ${verb}`} who matches the filters (except dates) counts.`,
  }));

  page.append(el("div", { className: "headline-row" },
    headline("Coverage", format.percent(coverage), {
      caption: `Share of teachers ${verb} ${span.name}`,
      alert: coverage != null && coverage < 0.7 ? { kind: "warning", text: "Below the 70% goal" } : null,
    }),
    el("div", { className: "tiles" },
      tile("Teachers", teachers.length.toLocaleString(), { caption: roster.length ? "On the Teacher Roster" : `Everyone ${verb}` }),
      tile(`Teachers ${verb[0].toUpperCase() + verb.slice(1)}`, observed.toLocaleString(), { caption: "In these dates" }),
      tile(`Not ${verb[0].toUpperCase() + verb.slice(1)}`, notObserved.length.toLocaleString(), { caption: "In these dates" }))));

  // By campus
  const campuses = new Map();
  for (const t of teachers) {
    const c = campuses.get(t.campus) ?? { teachers: 0, not: 0 };
    c.teachers += 1;
    if (t.inWindow === 0) c.not += 1;
    campuses.set(t.campus, c);
  }
  const Verb = verb[0].toUpperCase() + verb.slice(1);
  page.append(el("section", { className: "card" }, el("h3", {}, "By Campus"),
    table([{ title: "Campus" }, { title: "Teachers", numeric: true }, { title: `Not ${Verb}`, numeric: true }, { title: "Coverage", numeric: true }],
      [...campuses].sort((a, b) => compareValues("campus", a[0], b[0])).map(([name, c]) => {
        const share = c.teachers ? (c.teachers - c.not) / c.teachers : null;
        return { cells: [name || "Not Set", c.teachers.toLocaleString(), c.not.toLocaleString(), format.percent(share)],
          sort: [name, c.teachers, c.not, share ?? -1], tints: share != null && share < 0.7 ? { 3: "late" } : {} };
      }))));

  // Not observed, longest since their last visit first
  const holidays = holidayDays(settings);
  const today = new Date();
  const showsTiers = Object.keys(settings.tierHistory).length > 0;
  const columns = [{ title: "Teacher" }, { title: "Campus" }];
  if (showsTiers) columns.push({ title: "Tier" }, { title: "New" });
  // TIA and DOI are public.
  const showsTIA = hasTeacherList(settings, "tia");
  const showsDOI = hasTeacherList(settings, "doi");
  if (showsTIA) columns.push({ title: "TIA" });
  if (showsDOI) columns.push({ title: "DOI" });
  columns.push({ title: `Last ${Verb}` }, { title: "Days Since", numeric: true });
  page.append(el("section", { className: "card" }, el("h3", {}, `Not ${Verb}`),
    notObserved.length
      ? table(columns, notObserved.map((t) => {
        // Calendar days, like the app (Visit Frequency below counts school days).
        const since = t.last ? calendarDaysSince(t.last, today) : null;
        const cells = [t.name, t.campus];
        const sort = [t.name, t.campus];
        if (showsTiers) {
          // Tiers come only with what the district shared (never a single teacher's own).
          const hasTier = settings.tierHistory[t.key] != null;
          cells.push(hasTier ? tierFor({ employeeID: t.key, date: today }, settings) : "–", hasTier && settings.newTeacherIDs.has(t.key) ? "Yes" : "");
          sort.push(cells[2], cells[3]);
        }
        if (showsTIA) { cells.push(settings.tia[t.key] ?? ""); sort.push(cells.at(-1)); }
        if (showsDOI) { cells.push(settings.doi.has(t.key) ? "Yes" : ""); sort.push(cells.at(-1)); }
        cells.push(shortDate(t.last), since == null ? "–" : since.toLocaleString());
        sort.push(t.last?.getTime() ?? 0, since ?? 99999);
        return { cells, sort };
      }).sort((a, b) => b.sort.at(-1) - a.sort.at(-1)))
      : el("p", { className: "muted" }, `Every teacher has been ${verb} ${span.name}.`)));

  // Day and Time in these dates (begin times): each day of the week with any, by hour.
  const timed = visits.filter((v) => inWindow(v.date));
  if (timed.some((v) => startHour(v) != null)) {
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, `${ttess ? "Evaluations" : "Observations"} by Day and Time`),
        info(`${dayTimeExplanation(`${noun}s`, "began", "in these dates")} A campus seen only in the mornings, or only on some days, misses part of the school day.`)),
      timeOfDayGrid(timed, `${noun}s`)));
  }

  // Visit frequency: every date, whatever Showing and the date filter say (VisitFrequency in the app).
  const rows = [...byTeacher.values()].map((list) => visitFrequency(list, holidays, today)).sort((a, b) => b.daysSince - a.daysSince || a.name.localeCompare(b.name));
  const gaps = rows.map((r) => r.gap).filter((g) => g != null);
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, ttess ? "Evaluation Frequency" : "Visit Frequency"),
      info(`How often each teacher is ${verb} (every filter except the dates, so this doesn't depend on Showing): how many times, the last, school days since, and the average school days between ${noun}s. Over 20 school days since is red.`)),
    everyDateNote("Every date, whatever Showing is"),
    el("div", { className: "tiles" },
      tile(`${Verb} Only Once`, rows.filter((r) => r.count === 1).length.toLocaleString(), { caption: "Teachers" }),
      tile("Average Gap", gaps.length ? `${format.whole(gaps.reduce((a, b) => a + b, 0) / gaps.length)} days` : "–", { caption: `School days between ${noun}s` }),
      tile("Over 20 School Days", rows.filter((r) => r.daysSince > 20).length.toLocaleString(), { caption: "Since their last visit" })),
    table([{ title: "Teacher" }, { title: "Campus" }, { title: ttess ? "Evaluations" : "Observations", numeric: true }, { title: `Last ${Verb}` },
      { title: "School Days Since", numeric: true }, { title: "Average Gap", numeric: true }],
      rows.map((r) => ({
        cells: [r.name, r.campus, r.count.toLocaleString(), shortDate(r.last), r.daysSince.toLocaleString(), format.whole(r.gap)],
        sort: [r.name, r.campus, r.count, r.last?.getTime() ?? 0, r.daysSince, r.gap ?? -1],
        tints: r.daysSince > 20 ? { 4: "late" } : {},
      })))));
  return page;
}

/// Whole days from a date to now, weekends included (the app's "Days Since"); 0 for tomorrow.
function calendarDaysSince(date, now) {
  if (date > now) return -calendarDaysSince(now, date) || 0;
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86400000);
  return addDays(date, days) > now ? days - 1 : days;
}

function summarize(key, name, campus, list, inWindow) {
  const dates = list.map((v) => v.date).filter(Boolean);
  return { key, name, campus, inWindow: list.filter((v) => inWindow(v.date)).length, last: dates.length ? new Date(Math.max(...dates)) : null };
}

/// One teacher's visits: how many, the last, school days since, and the average school days between
/// them. A visit's own day doesn't count, as everywhere else: seen today is 0, Monday to Tuesday is 1
/// (VisitFrequency in the app).
export function visitFrequency(list, allHolidays, today = new Date()) {
  const dates = list.map((v) => v.date).filter(Boolean).sort((a, b) => a - b);
  const latest = list.reduce((a, b) => ((b.date ?? 0) > (a.date ?? 0) ? b : a));
  const holidays = holidaysFor(latest.school, allHolidays);
  const schoolDays = (start, end) => Math.max(networkDays(start, end, holidays) - 1, 0);
  const gaps = dates.slice(1).map((d, i) => schoolDays(dates[i], d));
  return {
    name: latest.teacher, campus: latest.school, count: list.length, last: dates.at(-1),
    daysSince: dates.length ? schoolDays(dates.at(-1), today) : 0,
    gap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
  };
}
