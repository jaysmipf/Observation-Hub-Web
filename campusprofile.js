// Campus Profile (the app's CampusProfileView): one campus's observations, compared with
// everyone when there are at least 3 other campuses with 10 observations between them; its
// look-fors, score mix, action steps, roster teachers not observed, and its teachers and
// observers. Only the date filter applies (plus Hide Unscored), like the app's profiles.
// The T-TESS section comes with the T-TESS pages.

import { el, tile, headline, info, table, lineChart, ratingMixChart } from "./ui.js";
import { observationMetrics, format, buckets, routinePeriods, lookFors, shortName } from "./metrics.js";
import { applyFilters, compareValues } from "./filters.js";
import { displayName } from "./names.js";
import { periodBar } from "./trends.js";

const minimumOthers = 3;
const minimumObservations = 10;

/// Comparisons only when there are enough other campuses (ProfileComparison.hasEnough).
function hasEnough(pool, isSubject, person) {
  const people = new Set();
  let count = 0;
  for (const item of pool) {
    if (isSubject(item)) continue;
    count += 1;
    if (person(item)) people.add(person(item));
  }
  return people.size >= minimumOthers && count >= minimumObservations;
}

function scoreCounts(observations) {
  const counts = [0, 0, 0, 0];
  for (const o of observations) for (const v of Object.values(o.scores)) if (v >= 1 && v <= 4) counts[v - 1] += 1;
  return counts;
}

/// The profile bars' color for a 1–4 average: below 2 red, 2s orange, 3–3.49 light blue, 3.5+ blue.
function bandColor(value) {
  if (value < 2) return "#e34948";
  if (value < 3) return "#eda100";
  if (value < 3.5) return "#7fb3e0";
  return "#1071b6";
}

export function campusProfilePage({ data, view, setView }) {
  const { observations: all, settings } = data;
  // Profiles use only the date range (and Hide Unscored), not the other filters.
  const pool = applyFilters(all, settings, null, { datesOnly: true });
  const campuses = [...new Set(all.map((o) => o.school))].sort((a, b) => compareValues("campus", a, b));
  const campus = campuses.includes(view.profileCampus) ? view.profileCampus : campuses[0];
  if (!campus) return el("p", { className: "muted" }, "No campuses shared yet.");

  const mine = pool.filter((o) => o.school === campus);
  const metrics = observationMetrics(mine);
  const sharedCampuses = new Set(all.map((o) => o.school));
  const label = sharedCampuses.size === 1 ? `Everyone at ${campus}` : "Everyone at Your Campuses";
  const shortLabel = sharedCampuses.size === 1 ? "Your Campus" : "Your Campuses";
  const comparison = hasEnough(pool, (o) => o.school === campus, (o) => o.school)
    ? { label, shortLabel, metrics: observationMetrics(pool), counts: scoreCounts(pool) } : null;
  const routines = routinePeriods(settings);
  const periods = buckets(mine, view.grain, routines);

  const picker = el("select", { "aria-label": "Campus", onChange: (e) => setView({ profileCampus: e.target.value }) },
    campuses.map((c) => el("option", { value: c, selected: c === campus }, c)));
  const standing = boardStanding(data, view, campus);
  const page = el("div", {},
    el("div", { className: "profile-header" },
      el("div", {}, el("h3", { className: "profile-name" }, campus),
        el("div", { className: "muted" }, standing ?? `${mine.length.toLocaleString()} observations`)),
      el("label", { className: "check" }, "Campus", picker)),
    periodBar(view.grain, null, null, setView, routines.length > 0,
      `Tiles cover every date in the filters; their changes compare the latest ${view.grain === "pmRoutine" ? "PM Routine" : view.grain} with the one before. Average Over Time shows one point per ${view.grain === "pmRoutine" ? "PM Routine" : view.grain}.`),
    el("h2", { className: "section-heading" }, "Observations"),
    tiles(mine, metrics, comparison, periods, view.grain, settings, campus));

  if (mine.length === 0) {
    page.append(el("p", { className: "muted" }, "No observations at this campus in these dates."));
    return page;
  }

  page.append(el("div", { className: "card-grid two" },
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Average Over Time"),
        info(`The campus's observation average in each ${view.grain === "pmRoutine" ? "PM Routine" : view.grain}, on the 1–4 scale.`)),
      lineChart(periods.map((b) => b.period.label), [{ name: "Average", values: periods.map((b) => observationMetrics(b.observations).average) }], { label: "Average Over Time" })),
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Look-Fors"),
        info(`Each look-for's average, in the usual order by category. Red and orange bars are below 3, the High Quality line.${comparison ? ` ▼ marks the average for ${lowerFirst(comparison.label)}, and the number after each average is the difference.` : ""}`)),
      lookForBars(metrics.lookForAverages, comparison?.metrics.lookForAverages, comparison?.label))));

  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Score Mix"),
      info(`The share of 1s, 2s, 3s, and 4s across every look-for scored at this campus${comparison ? `, next to ${lowerFirst(comparison.label)}` : ""}.`)),
    ratingMixChart([{ name: "This Campus", counts: scoreCounts(mine) }, ...(comparison ? [{ name: comparison.label, counts: comparison.counts }] : [])], { label: "Score Mix" })));

  // Action steps, most assigned first
  const steps = actionStepCounts(mine);
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Action Steps"),
      info("The action steps assigned in this campus's observations, most assigned first (top 10).")),
    steps.length
      ? table([{ title: "Action Step" }, { title: "Times Assigned", numeric: true }, { title: "% of Observations", numeric: true }],
        steps.slice(0, 10).map((s) => ({ cells: [s.name, s.count.toLocaleString(), format.percent(s.count / Math.max(mine.length, 1))], sort: [s.name, s.count, s.count] })))
      : el("p", { className: "muted" }, "No action steps assigned in these dates.")));

  // Roster teachers with no observation in these dates
  const observed = new Set(mine.map((o) => o.employeeID));
  const unobserved = settings.roster.filter((r) => r.campus === campus && !observed.has(r.employeeID))
    .map((r) => (r.name ? displayName(r.name) : `Employee ${r.employeeID}`)).sort((a, b) => a.localeCompare(b));
  if (unobserved.length) {
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Not Observed"),
        info("Teachers on the Teacher Roster at this campus with no observation in these dates.")),
      el("p", {}, new Intl.ListFormat(undefined, { type: "conjunction" }).format(unobserved))));
  }

  // Campus Details: teachers and observers
  page.append(el("h2", { className: "section-heading" }, "Campus Details"));
  const byTeacher = group(mine, (o) => o.employeeID || o.teacher);
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Teachers"), info("Each teacher observed at the campus in these dates.")),
    table([{ title: "Teacher" }, { title: "Observations", numeric: true }, { title: "Average", numeric: true }, { title: "Last Observed", numeric: true }],
      [...byTeacher.values()].map((list) => {
        const last = list.reduce((max, o) => (o.date && (!max || o.date > max) ? o.date : max), null);
        const m = observationMetrics(list);
        return { cells: [list[0].teacher, list.length.toLocaleString(), format.score(m.average), last ? last.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "–"],
          sort: [list[0].teacher, list.length, m.average ?? -1, last?.getTime() ?? 0] };
      }).sort((a, b) => a.cells[0].localeCompare(b.cells[0])))));
  const byObserver = group(mine, (o) => o.observer);
  page.append(el("section", { className: "card" },
    el("h3", {}, "Observers"),
    table([{ title: "Observer" }, { title: "Observations", numeric: true }, { title: "Average", numeric: true }],
      [...byObserver.entries()].map(([name, list]) => {
        const m = observationMetrics(list);
        return { cells: [name, list.length.toLocaleString(), format.score(m.average)], sort: [name, list.length, m.average ?? -1] };
      }).sort((a, b) => b.sort[1] - a.sort[1] || a.cells[0].localeCompare(b.cells[0])))));
  return page;
}

function group(list, key) {
  const groups = new Map();
  for (const item of list) {
    const k = key(item);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(item);
  }
  return groups;
}

const lowerFirst = (text) => text.replace(/^Everyone/, "everyone");

function actionStepCounts(observations) {
  const steps = new Map();
  for (const o of observations) {
    for (const step of o.actionSteps) steps.set(step.name, (steps.get(step.name) ?? 0) + 1);
    if (o.nextActionStep) steps.set(o.nextActionStep, (steps.get(o.nextActionStep) ?? 0) + 1);
  }
  return [...steps].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/// "Number 2 of 8 on the Leader Board, Week of Nov 16", when the Leader Board was shared.
function boardStanding(data, view, campus) {
  const rankBy = view.boardRanking === "campusTotal" ? "campusTotal" : "perLeader";
  const board = data.ranking?.boards?.find((b) => b.grain === view.grain && b.ranking === rankBy && b.counts === "walkthroughs");
  const entry = board?.campuses.find((c) => c.campus === campus);
  return entry ? `Number ${entry.rank} of ${board.campuses.length} on the Leader Board, ${board.label}` : null;
}

/// The profiles' core tiles with changes since the previous period and comparison captions.
function tiles(observations, metrics, comparison, periods, grain, settings, campus) {
  const latest = periods.at(-1);
  const previous = periods.length > 1 ? periods.at(-2) : null;
  const now = latest ? observationMetrics(latest.observations) : null;
  const before = previous ? observationMetrics(previous.observations) : null;
  const since = previous ? `since ${shortName(previous.period, grain)}` : "";
  const change = (key, text, colored = true) => (now && before ? { now: now[key], before: before[key], text, colored, since } : null);
  const points = (v) => `${(v * 100).toFixed(1)} pts`;
  const signed = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
  const teachersObserved = new Set(observations.map((o) => o.employeeID || o.teacher)).size;
  const rosterHere = settings.roster.filter((r) => r.campus === campus);
  const list = [
    tile("Observations", format.count(metrics.count), { change: change("count", (v) => Math.round(v).toLocaleString(), false) }),
    tile("High Quality", format.percent(metrics.highQualityRate), {
      caption: comparison ? `${comparison.shortLabel}: ${format.percent(comparison.metrics.highQualityRate)}` : null,
      change: change("highQualityRate", points) }),
    tile("% With Action Step", format.percent(metrics.actionStepRate), {
      caption: comparison ? `${comparison.shortLabel}: ${format.percent(comparison.metrics.actionStepRate)}` : null,
      change: change("actionStepRate", points) }),
  ];
  if (observations.some((o) => o.documentStatus)) {
    list.push(tile("Not Released", observations.filter((o) => o.documentStatus.trim().toLowerCase().startsWith("not viewable")).length.toLocaleString(),
      { caption: "Not yet seen by teachers" }));
  }
  list.push(tile("Teachers Observed", teachersObserved.toLocaleString()));
  if (rosterHere.length) {
    const observedIDs = new Set(observations.map((o) => o.employeeID));
    const unobserved = rosterHere.filter((r) => !observedIDs.has(r.employeeID)).length;
    if (unobserved) list.push(tile("Roster Observed", format.percent(teachersObserved / Math.max(teachersObserved + unobserved, 1))));
  }
  list.push(tile("Observers", new Set(observations.map((o) => o.observer)).size.toLocaleString()));
  return el("div", { className: "headline-row" },
    headline("Observation Average", format.score(metrics.average), {
      caption: comparison && metrics.average != null && comparison.metrics.average != null
        ? `${signed(metrics.average - comparison.metrics.average)} vs. ${comparison.shortLabel}`
        : "The campus's average across every look-for scored, on the 1–4 scale",
      change: change("average", (v) => v.toFixed(2)),
    }),
    el("div", { className: "tiles" }, list));
}

/// Each look-for's bar on the 1–4 scale in category order, colored by band, a tick at 3,
/// and a small ▼ at the comparison's average with the difference after the value.
function lookForBars(averages, comparison, comparisonLabel) {
  const rows = lookFors.filter((l) => averages[l.name] != null).map((l) => {
    const value = averages[l.name];
    const other = comparison?.[l.name];
    const difference = other != null ? value - other : null;
    return el("div", { className: "bar-row", title: `${l.name}: ${value.toFixed(2)}${other != null ? ` · ${comparisonLabel}: ${other.toFixed(2)}` : ""}` },
      el("span", { className: "bar-name" }, l.name),
      el("span", { className: "bar-track" },
        el("span", { className: "bar-fill", style: `width:${((value - 0) / 4) * 100}%;background:${bandColor(value)}` }),
        el("span", { className: "bar-tick", style: "left:75%" }),
        other != null ? el("span", { className: "bar-marker", style: `left:${(other / 4) * 100}%`, "aria-hidden": "true" }, "▼") : null),
      el("span", { className: "bar-value" }, value.toFixed(2),
        difference != null ? el("span", { className: difference >= 0.005 ? "diff up" : difference <= -0.005 ? "diff below" : "diff" },
          ` (${difference >= 0 ? "+" : ""}${difference.toFixed(2)})`) : null));
  });
  return el("div", { className: "bars" }, rows,
    el("div", { className: "muted small bar-legend" }, `Tick at 3 = High Quality${comparisonLabel ? ` · ▼ ${comparisonLabel}` : ""}`));
}

