// Campus Profile (the app's CampusProfileView): one campus's observations, compared with
// everyone when there are at least 3 other campuses with 10 observations between them; its
// look-fors, score mix, action steps, roster teachers not observed, and its teachers and
// observers. Only the date filter applies (plus Hide Unscored), like the app's profiles.
// The T-TESS section comes with the T-TESS pages.

import { el, displayDate, tile, headline, info, table, lineChart, ratingMixChart, ratingColors } from "./ui.js";
import { observationMetrics, format, buckets, routinePeriods, lookFors, shortName, grainNames } from "./metrics.js";
import { applyFilters, compareValues } from "./filters.js";
import { displayName } from "./names.js";
import { periodBar } from "./trends.js";
import { ttessMetrics, filteredTTESS, dimensionList, ratingNames } from "./ttess.js";
import { documentState } from "./docstatus.js";
import { followThroughRows } from "./cycles.js";

const minimumOthers = 3;
const minimumObservations = 10;

/// Comparisons only when there are enough other campuses (ProfileComparison.hasEnough).
export function hasEnough(pool, isSubject, person) {
  const people = new Set();
  let count = 0;
  for (const item of pool) {
    if (isSubject(item)) continue;
    count += 1;
    if (person(item)) people.add(person(item));
  }
  return people.size >= minimumOthers && count >= minimumObservations;
}

export function scoreCounts(observations) {
  const counts = [0, 0, 0, 0];
  for (const o of observations) for (const v of Object.values(o.scores)) if (v >= 1 && v <= 4) counts[v - 1] += 1;
  return counts;
}

/// The profile bars' color: below 2 red, 2s orange, then blues: 3–3.49 and 3.5+ on the 1–4
/// scale; 3s, 4–4.49, and 4.5+ (navy) on the T-TESS 1–5 scale.
function bandColor(value, scaleMax = 4) {
  if (value < 2) return ratingColors[0];
  if (value < 3) return ratingColors[1];
  if (scaleMax >= 5) return value < 4 ? ratingColors[2] : value < 4.5 ? ratingColors[3] : ratingColors[4];
  return value < 3.5 ? ratingColors[2] : ratingColors[3];
}

export function campusProfilePage({ data, view, setView, openTeacher }) {
  const { observations: all, settings } = data;
  // Profiles use only the date range (and Hide Unscored), not the other filters.
  const pool = applyFilters(all, settings, null, { datesOnly: true });
  const campuses = [...new Set([...all, ...data.ttess].map((o) => o.school))].sort((a, b) => compareValues("campus", a, b));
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
  } else {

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

    // Whether observations reached teachers, and the campus's feedback cycle statuses
    const followThrough = followThroughRows(mine, (data.cycles ?? []).filter((c) => c.campus === campus), settings, documentState);
    if (followThrough.length) {
      page.append(el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Feedback Follow-Through"),
          info("Whether this campus's observations reached teachers (Document Status), and the status of its feedback cycle records.")),
        table([{ title: "Status" }, { title: "Count", numeric: true }, { title: "Share", numeric: true }], followThrough)));
    }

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
  }

  // T-TESS: the campus's evaluations, compared with everyone's when there are enough
  const ttessPool = filteredTTESS(data, { datesOnly: true });
  const evaluations = ttessPool.filter((e) => e.school === campus);
  if (evaluations.length) {
    const ttessComparison = hasEnough(ttessPool, (e) => e.school === campus, (e) => e.school)
      ? { label, shortLabel, metrics: ttessMetrics(ttessPool) } : null;
    const evaluated = new Set(evaluations.map((e) => e.employeeID));
    const notEvaluated = settings.roster.filter((r) => r.campus === campus && !evaluated.has(r.employeeID))
      .map((r) => (r.name ? displayName(r.name) : `Employee ${r.employeeID}`)).sort((a, b) => a.localeCompare(b));
    page.append(...ttessSection(evaluations, ttessComparison, "This Campus", view, settings.roster.length ? notEvaluated : null, routines));
  }

  // Campus Details: teachers and observers, with their observations and T-TESS evaluations
  const campusEvaluations = filteredTTESS(data, { datesOnly: true }).filter((e) => e.school === campus);
  if (mine.length || campusEvaluations.length) {
    page.append(el("h2", { className: "section-heading" }, "Campus Details"));
    page.append(peopleTable("Teachers", "Teacher", mine, campusEvaluations, (o) => o.employeeID || o.teacher, (o) => o.teacher, true,
      "Each teacher observed or evaluated at the campus in these dates. Click a teacher to open their profile.", openTeacher));
    page.append(peopleTable("Observers", "Observer", mine, campusEvaluations, (o) => o.observer, (o) => o.observer, false,
      "Each observer at the campus in these dates."));
  }
  return page;
}

const shortDate = (d) => (d ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "–");
const latest = (list) => list.reduce((max, o) => (o.date && (!max || o.date > max) ? o.date : max), null);

/// People with observations, T-TESS evaluations, or both, in one sortable table.
function peopleTable(title, column, observations, evaluations, key, name, showsLast, help, onOpen = null) {
  const people = new Map();
  for (const o of observations) (people.get(key(o)) ?? people.set(key(o), { key: key(o), name: name(o), observations: [], evaluations: [] }).get(key(o))).observations.push(o);
  for (const e of evaluations) (people.get(key(e)) ?? people.set(key(e), { key: key(e), name: name(e), observations: [], evaluations: [] }).get(key(e))).evaluations.push(e);
  const withTTESS = evaluations.length > 0;
  const columns = [{ title: column }, { title: "Observations", numeric: true }, { title: "Average", numeric: true }];
  if (showsLast) columns.push({ title: "Last Observed", numeric: true });
  if (withTTESS) {
    columns.push({ title: "T-TESS", numeric: true }, { title: "Average Rating", numeric: true });
    if (showsLast) columns.push({ title: "Last Evaluated", numeric: true });
  }
  const rows = [...people.values()].map((p) => {
    const m = observationMetrics(p.observations);
    const t = ttessMetrics(p.evaluations);
    const cells = [p.name, p.observations.length.toLocaleString(), format.score(m.average)];
    const sort = [p.name, p.observations.length, m.average ?? -1];
    if (showsLast) { cells.push(shortDate(latest(p.observations))); sort.push(latest(p.observations)?.getTime() ?? 0); }
    if (withTTESS) {
      cells.push(p.evaluations.length.toLocaleString(), format.score(t.average));
      sort.push(p.evaluations.length, t.average ?? -1);
      if (showsLast) { cells.push(shortDate(latest(p.evaluations))); sort.push(latest(p.evaluations)?.getTime() ?? 0); }
    }
    return { cells, sort, onSelect: onOpen ? () => onOpen(p.key) : null, hint: `Open ${p.name}'s profile` };
  });
  rows.sort(showsLast ? (a, b) => a.cells[0].localeCompare(b.cells[0])
    : (a, b) => (b.sort[1] + (withTTESS ? b.sort[3] : 0)) - (a.sort[1] + (withTTESS ? a.sort[3] : 0)) || a.cells[0].localeCompare(b.cells[0]));
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, title), info(help)),
    table(columns, rows));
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

export const lowerFirst = (text) => text.replace(/^Everyone/, "everyone");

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
  const board = data.ranking?.boards?.find((b) => b.grain === grainNames[view.grain] && b.ranking === rankBy && b.counts === "walkthroughs");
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
  // The last 12 periods of each quality measure, for the tiles' sparklines (like the app's profiles).
  const recent = periods.slice(-12).map((b) => observationMetrics(b.observations));
  const spark = (key) => recent.map((r) => r[key]);
  const teachersObserved = new Set(observations.map((o) => o.employeeID || o.teacher)).size;
  const rosterHere = settings.roster.filter((r) => r.campus === campus);
  const list = [
    tile("Observations", format.count(metrics.count), { change: change("count", (v) => Math.round(v).toLocaleString(), false) }),
    tile("High Quality", format.percent(metrics.highQualityRate), {
      caption: comparison ? `${comparison.shortLabel}: ${format.percent(comparison.metrics.highQualityRate)}` : null,
      change: change("highQualityRate", points), spark: spark("highQualityRate") }),
    tile("% With Action Step", format.percent(metrics.actionStepRate), {
      caption: comparison ? `${comparison.shortLabel}: ${format.percent(comparison.metrics.actionStepRate)}` : null,
      change: change("actionStepRate", points), spark: spark("actionStepRate") }),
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
      spark: spark("average"),
    }),
    el("div", { className: "tiles" }, list));
}

/// Each look-for's bar on the 1–4 scale in category order, colored by band, a tick at 3,
/// and a small ▼ at the comparison's average with the difference after the value.
export function lookForBars(averages, comparison, comparisonLabel) {
  return bars(lookFors.filter((l) => averages[l.name] != null).map((l) => ({ name: l.name, value: averages[l.name], other: comparison?.[l.name] })),
    { scaleMax: 4, comparisonLabel, tickLabel: "High Quality" });
}

/// Bars on a 1–4 or 1–5 scale, colored by band, with a tick at 3 and a small ▼ at the
/// comparison's value; the difference follows each value (LabeledBarRow in the app).
export function bars(items, { scaleMax, comparisonLabel, tickLabel }) {
  const rows = items.map(({ name, value, other, change }) => {
    const difference = other != null ? value - other : null;
    return el("div", { className: "bar-row", title: `${name}: ${value.toFixed(2)}${other != null ? ` · ${comparisonLabel}: ${other.toFixed(2)}` : ""}` },
      el("span", { className: "bar-name" }, name),
      el("span", { className: "bar-track" },
        el("span", { className: "bar-fill", style: `width:${(value / scaleMax) * 100}%;background:${bandColor(value, scaleMax)}` }),
        el("span", { className: "bar-tick", style: `left:${(3 / scaleMax) * 100}%` }),
        other != null ? el("span", { className: "bar-marker", style: `left:${(other / scaleMax) * 100}%`, "aria-hidden": "true" }, "▼") : null),
      el("span", { className: "bar-value" }, change === undefined ? value.toFixed(2) : String(value),
        // A teacher's latest rating with ↑/↓ from the rating before it (▼ is the comparison marker).
        change ? el("span", { className: change > 0 ? "diff up" : "diff below", "aria-label": change > 0 ? "up" : "down" }, change > 0 ? " ↑" : " ↓") : null,
        difference != null ? el("span", { className: difference >= 0.005 ? "diff up" : difference <= -0.005 ? "diff below" : "diff" },
          ` (${difference >= 0 ? "+" : ""}${difference.toFixed(2)})`) : null));
  });
  return el("div", { className: "bars" }, rows,
    el("div", { className: "muted small bar-legend" }, `Tick at 3 = ${tickLabel}${comparisonLabel ? ` · ▼ ${comparisonLabel}` : ""}`));
}

/// The profiles' T-TESS section (TTESSProfileSection in the app): tiles with changes and
/// comparison captions, Average Rating Over Time, Dimensions bars, Rating Mix, T-TESS Document
/// Status, Not Evaluated (with a roster), and the evaluations list.
/// `hidesNotReleased`: a teacher looking at their own profile (they only see released ones).
export function ttessSection(evaluations, comparison, subject, view, notEvaluated, routines, { latestRatings = false, hidesNotReleased = false } = {}) {
  const grain = view.grain;
  const periods = buckets(evaluations, grain, routines);
  const metrics = ttessMetrics(evaluations);
  const now = periods.length ? ttessMetrics(periods.at(-1).observations) : null;
  const before = periods.length > 1 ? ttessMetrics(periods.at(-2).observations) : null;
  const since = periods.length > 1 ? `since ${shortName(periods.at(-2).period, grain)}` : "";
  const change = (key, text, colored = true) => (now && before ? { now: now[key], before: before[key], text, colored, since } : null);
  const signed = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
  const parts = [el("h2", { className: "section-heading" }, "T-TESS")];
  parts.push(el("div", { className: "headline-row" },
    headline("Average Rating (1–5)", format.score(metrics.average), {
      caption: comparison && metrics.average != null && comparison.metrics.average != null
        ? `${signed(metrics.average - comparison.metrics.average)} vs. ${comparison.shortLabel}` : "Across every dimension rated, on the 1–5 scale",
      change: change("average", (v) => v.toFixed(2)),
    }),
    el("div", { className: "tiles" },
      tile("Evaluations", metrics.count.toLocaleString(), { change: change("count", (v) => Math.round(v).toLocaleString(), false) }),
      tile("% Proficient or Above", format.percent(metrics.proficientShare), {
        caption: comparison ? `${comparison.shortLabel}: ${format.percent(comparison.metrics.proficientShare)}` : null,
        change: change("proficientShare", (v) => `${(v * 100).toFixed(1)} pts`) }),
      tile("Dimensions per Evaluation", metrics.dimensionsPerEvaluation?.toFixed(1) ?? "–",
        { change: change("dimensionsPerEvaluation", (v) => v.toFixed(1), false) }))));
  parts.push(el("div", { className: "card-grid two" },
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Average Rating Over Time"), info(`The average rating in each ${grain === "pmRoutine" ? "PM Routine" : grain}, from 1 to 5.`)),
      lineChart(periods.map((b) => b.period.label), [{ name: subject, values: periods.map((b) => ttessMetrics(b.observations).average) }], { kind: "rating", label: "Average Rating Over Time" })),
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Dimensions"),
        info(`Each dimension's average rating, 1 (Improvement Needed) to 5 (Distinguished). The tick at 3 is Proficient.${comparison ? ` ▼ marks ${lowerFirst(comparison.label)}.` : ""}`)),
      bars(latestRatings ? latestItems(evaluations, comparison) : dimensionList.filter((d) => metrics.dimensionAverages[d.code] != null).map((d) => ({
        name: d.title, value: metrics.dimensionAverages[d.code], other: comparison?.metrics.dimensionAverages[d.code],
      })), { scaleMax: 5, comparisonLabel: comparison?.label, tickLabel: "Proficient" }))));
  const ratingCounts = (m) => dimensionList.reduce((sum, d) => sum.map((v, k) => v + m.distribution[d.code][k]), [0, 0, 0, 0, 0]);
  parts.push(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Rating Mix"), info(`The share of each rating across every dimension${comparison ? `, next to ${lowerFirst(comparison.label)}` : ""}.`)),
    ratingMixChart([{ name: subject, counts: ratingCounts(metrics) }, ...(comparison ? [{ name: comparison.label, counts: ratingCounts(comparison.metrics) }] : [])],
      { label: "Rating Mix", ratingNames })));
  if (notEvaluated?.length) {
    parts.push(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Not Evaluated"), info("Teachers on the Teacher Roster here with no T-TESS evaluation in these dates.")),
      el("p", {}, new Intl.ListFormat(undefined, { type: "conjunction" }).format(notEvaluated))));
  }
  const sorted = [...evaluations].sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
  parts.push(el("section", { className: "card" }, el("h3", {}, "T-TESS Evaluations"),
    table([{ title: "Date" }, { title: "Teacher" }, { title: "Observer" }, { title: "Average Rating", numeric: true }, { title: "Dimensions Rated", numeric: true }],
      sorted.map((e) => {
        const m = ttessMetrics([e]);
        return { cells: [displayDate(e.date), e.teacher, e.observer, format.score(m.average), String(Math.round(m.dimensionsPerEvaluation ?? 0))],
          sort: [e.date?.getTime() ?? 0, e.teacher, e.observer, m.average ?? -1, m.dimensionsPerEvaluation ?? 0] };
      }))));
  // Below the evaluations, so the list comes first.
  if (evaluations.some((e) => e.documentStatus)) {
    const counts = { viewed: 0, released: 0, notReleased: 0 };
    evaluations.forEach((e) => { const st = documentState(e); if (st in counts) counts[st] += 1; });
    const share = (n) => format.percent(n / Math.max(evaluations.length, 1));
    parts.push(el("section", { className: "card" }, el("h3", {}, "T-TESS Document Status"),
      table([{ title: "Status" }, { title: "Evaluations", numeric: true }, { title: "Share", numeric: true }], [
        { cells: ["Viewed", counts.viewed.toLocaleString(), share(counts.viewed)] },
        { cells: ["Released, Not Viewed", counts.released.toLocaleString(), share(counts.released)] },
        ...(hidesNotReleased ? [] : [{ cells: ["Not Released", counts.notReleased.toLocaleString(), share(counts.notReleased)] }]),
      ])));
  }
  return parts;
}


/// A teacher's latest rating in each dimension, with the change from the rating before it
/// (TTESSTeacherRow in the app).
function latestItems(evaluations, comparison) {
  const newest = [...evaluations].sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
  return dimensionList.map((d) => {
    const ratings = newest.map((e) => e.ratings[d.code]).filter((v) => v >= 1 && v <= 5);
    if (!ratings.length) return null;
    return { name: d.title, value: ratings[0], change: ratings.length > 1 ? ratings[0] - ratings[1] : 0, other: comparison?.metrics.dimensionAverages[d.code] };
  }).filter(Boolean);
}
