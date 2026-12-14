// The public sample (hub.r6tsl.org/sample): the app's fictional Sample District, shared
// as a district leader would see it (every campus, the Leader Board with numbers, Observer
// Profiles), with no sign-in. `sample/sample-data.json` is made by the app's
// WebSampleExportTests (the app's own sample loader); nothing here needs a sign-in.

import { buckets, routinePeriods, grainNames, startOfDay } from "./metrics.js";
import { hasNoScores } from "./data.js";
import { displayName, leaderMatcher } from "./names.js";

/// "/sample" (which redirects to "/?sample") opens the sample.
export const isSample = typeof location !== "undefined"
  && (new URLSearchParams(location.search).has("sample") || location.pathname.startsWith("/sample"));

/// The sample in the website's cache layout, with every date moved forward by whole weeks so the
/// newest week of observations is this week (like the app's Sample District).
export async function loadSample() {
  const version = new URL(import.meta.url).search;
  const response = await fetch(`/sample/sample-data.json${version}`);
  if (!response.ok) throw new Error(`The sample couldn't load (${response.status}).`);
  const file = await response.json();
  const days = weeksToShift(new Date(file.weekStart * 1000)) * 7;
  for (const zone of Object.values(file.zones)) {
    for (const record of Object.values(zone.records)) record.payload = shift(record.payload, days);
  }
  return { zones: file.zones };
}

function mondayOf(date) {
  const start = startOfDay(date);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

function weeksToShift(exportedWeek) {
  return Math.round((mondayOf(new Date()) - mondayOf(exportedWeek)) / (7 * 86400000));
}

/// Moves dates by whole days, keeping each one's weekday and time of day: timestamps (seconds
/// since 1970 between 2017 and 2036) and "Viewed on 11/04/2026"-style document statuses.
function shift(value, days) {
  if (days === 0) return value;
  if (Array.isArray(value)) return value.map((v) => shift(v, days));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shift(v, days)]));
  }
  if (typeof value === "number" && value > 1.5e9 && value < 2.1e9) {
    const date = new Date(value * 1000);
    date.setDate(date.getDate() + days);
    return date.getTime() / 1000;
  }
  if (typeof value === "string") {
    return value.replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (_, m, d, y) => {
      const date = new Date(Number(y), Number(m) - 1, Number(d) + days);
      return `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}/${date.getFullYear()}`;
    });
  }
  return value;
}

/// The Leader Board's ranks with numbers, worked out like the app's LeadershipRanking.make: the
/// latest week, month, and PM Routine with scored observations; each campus's leaders' observations
/// at that campus; ranked per full-time leader or by total; ties share a rank.
/// The latest week, month, and PM Routine with scored observations here: the boards' dates.
export function rankingPeriods(data) {
  const scored = data.observations.filter((o) => !hasNoScores(o));
  const routines = routinePeriods(data.settings);
  return ["week", "month", "pmRoutine"].flatMap((grain) => {
    const latest = buckets(scored, grain, routines).at(-1);
    return latest ? [{ grain, latest }] : [];
  });
}

/// `remoteCounts(grain, period)`: the database's leader counts for those dates
/// (`leader_board_counts`), for campus users and coaches, who have only their own campuses' data.
export function sampleRanking(data, remoteCounts = () => null) {
  const leaders = data.settings.leaders ?? [];
  if (!leaders.length) return null;
  const key = (name) => displayName(name).trim().toLowerCase();
  const observerOf = leaderMatcher(leaders);
  const boards = [];
  for (const { grain, latest } of rankingPeriods(data)) {
    const counts = new Map();
    const remote = remoteCounts(grain, latest.period);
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
    const rows = [...campuses.values()].map((c) => ({ ...c, average: c.share > 0 ? c.total / c.share : 0 }));
    const label = grain === "week" ? `Week of ${latest.period.label}` : latest.period.label;
    for (const ranking of ["perLeader", "campusTotal"]) {
      const score = (c) => (ranking === "campusTotal" ? c.total : c.average);
      const sorted = [...rows].sort((a, b) => score(b) - score(a) || a.campus.localeCompare(b.campus));
      boards.push({
        grain: grainNames[grain], ranking, counts: "walkthroughs", label,
        start: latest.period.start.getTime() / 1000, end: latest.period.end.getTime() / 1000,
        campuses: sorted.map((c) => ({
          campus: c.campus, rank: 1 + sorted.filter((o) => score(o) > score(c)).length,
          total: c.total, leaders: c.leaders, average: c.average,
        })),
      });
    }
  }
  return { boards };
}
