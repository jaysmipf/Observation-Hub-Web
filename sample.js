// The public sample (observationhub.app/sample): the app's fictional Sample District, shared
// as a district leader would see it (every campus, the Leader Board with numbers, Observer
// Profiles), with no sign-in. `sample/sample-data.json` is made by the app's
// WebSampleExportTests (the app's own sample loader); nothing here needs a sign-in.

import { buckets, routinePeriods, periodFor, periodDates, grainNames, startOfDay, networkDays, holidayDays, addDays } from "./metrics.js";
import { hasNoScores } from "./data.js";
import { filters, dateBounds } from "./filters.js";
import { scopeOf } from "./showing.js";
import { displayName, leaderMatcher } from "./names.js";
import { mondayOf } from "./helpers.js";

/// "/sample" (which redirects to "/?sample") opens the sample.
export const isSample = typeof location !== "undefined"
  && (new URLSearchParams(location.search).has("sample") || location.pathname.startsWith("/sample"));

/// The sample in the website's cache layout, with every date moved forward by whole weeks so the
/// newest week of observations is this week, and nothing in its records dated after today (like the app's Sample District).
export async function loadSample() {
  const version = new URL(import.meta.url).search;
  const response = await fetch(`/sample/sample-data.json${version}`);
  if (!response.ok) throw new Error(`The sample couldn't load (${response.status}).`);
  const file = await response.json();
  const days = weeksToShift(new Date(file.weekStart * 1000)) * 7;
  for (const zone of Object.values(file.zones)) {
    for (const record of Object.values(zone.records)) record.payload = shift(record.payload, days, !("lookups" in zone.records));
  }
  return { zones: file.zones };
}

function weeksToShift(exportedWeek) {
  return Math.round((mondayOf(new Date()) - mondayOf(exportedWeek)) / (7 * 86400000));
}

/// A date later than today (always in the current week here) on one of the week's days so far
/// instead, spread across them (the app's SampleDataLoader.upToToday).
function upToToday(date, now = new Date()) {
  if (startOfDay(date) <= startOfDay(now)) return date;
  const day = (d) => Math.round((startOfDay(d) - mondayOf(now)) / 86400000);
  return addDays(date, day(date) % (day(now) + 1) - day(date));
}

/// Moves dates by whole days, keeping each one's weekday and time of day: timestamps (seconds
/// since 1970 between 2017 and 2036) and "Viewed on 11/04/2026"-style document statuses.
/// `isRecord`: an observation, evaluation, or cycle, which is never dated after today (the School Calendar can be).
function shift(value, days, isRecord) {
  if (Array.isArray(value)) return value.map((v) => shift(v, days, isRecord));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shift(v, days, isRecord)]));
  }
  if (typeof value === "number" && value > 1.5e9 && value < 2.1e9) {
    const date = new Date(value * 1000);
    date.setDate(date.getDate() + days);
    return (isRecord ? upToToday(date) : date).getTime() / 1000;
  }
  if (typeof value === "string") {
    return value.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (_, m, d, y) => {
      let date = new Date(Number(y), Number(m) - 1, Number(d) + days);
      // A view or release that would be later this week is today's.
      if (isRecord && date > new Date()) date = new Date();
      return `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}/${date.getFullYear()}`;
    });
  }
  return value;
}

/// A goal as the whole observations it takes (22.4 already needs 23), like the app's LeadershipBoard.wholeGoal.
const wholeGoal = (goal) => Math.ceil(goal - 0.000001);

/// One entry per leader (the app's LeadershipBoard.individuals): someone listed at two campuses is
/// one person, with both campuses added together against one goal (at most full time).
function leadersAgainstGoal(leaders, goal, countOf, key) {
  const people = new Map();
  for (const leader of leaders) {
    const person = people.get(key(leader.name)) ?? { campuses: [], total: 0, share: 0 };
    person.campuses.push(leader.campus);
    person.total += countOf(leader);
    person.share = person.share + (leader.timeShare ?? 1);
    people.set(key(leader.name), person);
  }
  return [...people.values()].map(({ campuses, total, share }) => ({ campuses, met: total >= wholeGoal(goal * Math.min(share, 1)) }));
}

/// The Leader Board's ranks with numbers, worked out like the app's LeadershipRanking.make: the
/// latest week, month, and PM Routine with scored observations, and every date; each campus's leaders' observations
/// at that campus; ranked per full-time leader or by total; ties share a rank.
/// The Leader Board's Other Dates (the app's LeaderBoardDates): the whole week (Monday–Sunday) or month
/// before this one. Showing's Week is the latest one with observations.
export const leaderBoardDates = [
  { key: "lastWeek", title: "Last Week", name: "last week", grain: "week" },
  { key: "lastMonth", title: "Last Month", name: "last month", grain: "month" },
];

/// The boards' names, as the app stores its periods' names, and for the Other Dates, their titles.
const boardGrain = (key) => grainNames[key] ?? leaderBoardDates.find((d) => d.key === key)?.title ?? "All Dates";

/// The Leader Board's Other Dates in use, or null when it follows Showing. They wait while the filters have dates.
export const otherBoardDates = (view, settings) => (filters.range.kind !== "all" && dateBounds(settings) != null
  ? null : leaderBoardDates.find((d) => d.key === view.leaderBoardDates) ?? null);

/// The board for the page's dates and ranking; the At a Glance card uses the same one.
export function shownBoard(ranking, view, settings, rankBy) {
  const other = otherBoardDates(view, settings);
  const grain = boardGrain(other?.key ?? (view.allDates ? "allDates" : view.grain));
  return ranking?.boards?.find((b) => b.grain === grain && b.ranking === rankBy && b.counts === "walkthroughs");
}

/// The boards' dates, within any dates in the filters: the latest week, month, and PM Routine with
/// scored observations here, every date (Showing › All Dates), and the Other Dates while the filters have none. `counted` is the part of the
/// period inside the filters' dates, and `days` its school days for the goal.
export function rankingPeriods(data, now = new Date()) {
  const { settings } = data;
  const bounds = filters.range.kind === "all" ? null : dateBounds(settings);
  const scored = data.observations.filter((o) => !hasNoScores(o) && (!bounds || (o.date && o.date >= bounds.start && o.date < bounds.end)));
  const routines = routinePeriods(settings);
  const holidays = holidayDays(settings);
  const schoolDays = ({ start, end }) => networkDays(start, addDays(end, -1), holidays);
  const boards = ["week", "month", "pmRoutine"].flatMap((grain) => {
    const latest = buckets(scored, grain, routines).at(-1);
    if (!latest) return [];
    const { period } = latest;
    const counted = bounds ? { start: bounds.start > period.start ? bounds.start : period.start, end: bounds.end < period.end ? bounds.end : period.end } : period;
    // "This Week · Nov 9 – 15, 2026": the board has nothing to compare with.
    const { name, caption } = scopeOf(scored, settings, { grain });
    return [{ grain, latest, counted, name, caption: caption.split(", compared with")[0], days: schoolDays(period) }];
  });
  const every = scopeOf(scored, settings, { allDates: true });
  if (scored.length && every.start) {
    const period = { start: every.start, end: every.end, label: every.caption.replace(" · the dates in the filters", "") };
    boards.push({ grain: "allDates", latest: { period, observations: scored }, counted: period, name: every.name, caption: every.caption,
      days: bounds ? schoolDays(period) : daysAcrossYears(scored, holidays) });
  }
  if (!bounds) {
    for (const { key, title, name, grain } of leaderBoardDates) {
      const period = periodFor(addDays(periodFor(now, grain, routines).start, -1), grain, routines);
      const observations = scored.filter((o) => o.date && o.date >= period.start && o.date < period.end);
      boards.push({ grain: key, latest: { period, observations }, counted: period, name, caption: `${title} · ${periodDates(period)}`, days: schoolDays(period) });
    }
  }
  return boards;
}

/// School days across every date with observations, a school year (July 1 – June 30) at a time, so
/// the summer between two years isn't counted toward a goal.
function daysAcrossYears(observations, holidays) {
  const years = new Map();
  for (const { date } of observations) {
    if (!date) continue;
    const year = date.getMonth() >= 6 ? date.getFullYear() : date.getFullYear() - 1;
    const span = years.get(year) ?? { first: date, last: date };
    if (date < span.first) span.first = date;
    if (date > span.last) span.last = date;
    years.set(year, span);
  }
  return [...years.values()].reduce((total, { first, last }) => total + Math.max(networkDays(first, last, holidays), 0), 0);
}

/// `remoteCounts(grain, period)`: the database's leader counts for those dates
/// (`leader_board_counts`), for campus users and coaches, who have only their own campuses' data.
export function sampleRanking(data, remoteCounts = () => null, now = new Date()) {
  const leaders = data.settings.leaders ?? [];
  if (!leaders.length) return null;
  const key = (name) => displayName(name).trim().toLowerCase();
  const observerOf = leaderMatcher(leaders);
  const boards = [];
  for (const { grain, latest, counted, name, caption, days: schoolDays } of rankingPeriods(data, now)) {
    const counts = new Map();
    const remote = remoteCounts(grain, counted);
    if (remote) {
      // Scored observations only, like the local count below.
      for (const row of remote.filter((r) => r.kind === "observation" && r.scored)) {
        const place = `${key(row.observer)}|${row.campus}`;
        counts.set(place, (counts.get(place) ?? 0) + row.count);
      }
    } else {
      for (const o of latest.observations) {
        const place = `${key(observerOf(o))}|${o.school}`;
        counts.set(place, (counts.get(place) ?? 0) + 1);
      }
    }
    const campuses = new Map();
    for (const leader of leaders) {
      const campus = campuses.get(leader.campus) ?? { campus: leader.campus, total: 0, leaders: 0, share: 0 };
      campus.total += counts.get(`${key(leader.name)}|${leader.campus}`) ?? 0;
      campus.leaders += 1;
      campus.share += leader.timeShare ?? 1;
      campuses.set(leader.campus, campus);
    }
    // The weekly goal scaled to the period's school days, and each leader against their own share of it.
    const days = Math.max(schoolDays, 1);
    const goal = (data.settings.leaderWeeklyGoal ?? 8) * days / 5;
    const people = leadersAgainstGoal(leaders, goal, (leader) => counts.get(`${key(leader.name)}|${leader.campus}`) ?? 0, key);
    const rows = [...campuses.values()].map((c) => {
      const average = c.share > 0 ? c.total / c.share : 0;
      return { ...c, average, met: average >= wholeGoal(goal) };
    });
    const label = grain === "week" || grain === "lastWeek" ? `Week of ${latest.period.label}` : latest.period.label;
    for (const ranking of ["perLeader", "campusTotal"]) {
      const score = (c) => (ranking === "campusTotal" ? c.total : c.average);
      const sorted = [...rows].sort((a, b) => score(b) - score(a) || a.campus.localeCompare(b.campus));
      boards.push({
        grain: boardGrain(grain), ranking, counts: "walkthroughs", label,
        start: latest.period.start.getTime() / 1000, end: latest.period.end.getTime() / 1000, people, goal, schoolDays: Math.max(schoolDays, 0),
        counted, name, caption,
        campuses: sorted.map((c) => ({
          campus: c.campus, rank: 1 + sorted.filter((o) => score(o) > score(c)).length,
          total: c.total, leaders: c.leaders, average: c.average, met: c.met,
        })),
      });
    }
  }
  return { boards };
}
