// Trends: the latest period's tiles with their change, This School Year vs. Last, Metrics by
// <Group By> (collapsed to its Grand Total), and metrics over time. Mirrors the app's
// TrendsView; uses every filter.

import { el, tile, headline, card, info, table, barChart, lineChart } from "./ui.js";
import {
  observationMetrics, format, buckets, routinePeriods, periodDates, shortName, schoolDays, holidayDays,
  tierFor, newTeacherStatus, tiaStatus, doiStatus, compareTeacherGroups, groupings, availableGroupings, groupValue, yearSpans, inThisYear, inLastYear, sharedLookFors, sharedAverage, lookFors,
  fixed, signed, points,
} from "./metrics.js";
import { scopeOf, showingBar, showingHelp } from "./showing.js";
import { applyFilters, compareValues, togglePeriodRange, toggleValue, dimensions } from "./filters.js";

const highQualityHelp = "High Quality: an observation whose average look-for score is 3.0 or higher. N/A and blank look-fors are left out of the average. The percentage is the share of observations that are High Quality.";
const actionStepHelp = "% With Action Step: the share of observations with at least one action step selected.";

export function trendsPage({ data, view, setView }) {
  const { observations: all, settings } = data;
  const observations = applyFilters(all, settings);
  const grain = view.grain;
  const routines = routinePeriods(settings);
  const periods = buckets(observations, grain, routines);
  const holidays = holidayDays(settings);
  const dataThrough = all.reduce((latest, o) => (o.date && (!latest || o.date > latest) ? o.date : latest), null);

  const latest = periods.at(-1);
  const previous = periods.length > 1 ? periods.at(-2) : null;
  // Clicking a period on a chart filters to its dates; clicking it again clears them.
  const select = (index) => { togglePeriodRange(periods[index].period); setView({}); };
  const fragment = el("div", {});

  // Showing and the dates it covers
  const scope = scopeOf(observations, settings, view);
  fragment.append(showingBar(view, setView, settings, { caption: scope.caption,
    explanation: `The numbers and the Metrics by… table cover ${showingHelp(view)}. The charts show every date in the filters, one point per ${grain === "pmRoutine" ? "PM Routine" : grain}.` }));

  // Tiles: the latest period, or every date (which has nothing before it to compare with)
  fragment.append(tiles(view.allDates ? null : latest, view.allDates ? null : previous, observations, grain, dataThrough, holidays, periods));

  // This School Year vs. Last (every filter but the dates)
  const yearCard = yearOverYear(applyFilters(all, settings, null, { ignoreDates: true }), settings);
  if (yearCard) fragment.append(yearCard);

  // Metrics by Group By
  fragment.append(metricsTable(scope.observations, settings, view, setView));

  // Over time
  const labels = periods.map((b) => b.period.label);
  const metrics = periods.map((b) => observationMetrics(b.observations));
  const grid = el("div", { className: "card-grid" },
    card("Observation Count", barChart(labels, metrics.map((m) => m.count), { label: "Observations", onSelect: select })),
    card("Observation Average", lineChart(labels, [{ name: "Average", values: metrics.map((m) => m.average) }], { label: "Observation Average", onSelect: select })),
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "High Quality & % With Action Step"), info(`${highQualityHelp} ${actionStepHelp}`)),
      lineChart(labels, [
        { name: "High Quality", values: metrics.map((m) => m.highQualityRate) },
        { name: "% With Action Step", values: metrics.map((m) => m.actionStepRate) },
      ], { kind: "percent", label: "High Quality and % With Action Step", onSelect: select })));
  if (Object.keys(settings.tierHistory).length > 0) {
    grid.append(card("Average by Teacher Tier", groupTrend(periods, (o) => tierFor(o, settings), "Average by Teacher Tier", select)));
  }
  // Shown even before a New Teacher list is uploaded (everyone is Unknown then), like the app.
  grid.append(card("New vs. Experienced Teachers",
    groupTrend(periods, (o) => newTeacherStatus(o, settings), "New vs. Experienced Teachers", select)));
  // Like New vs. Experienced, shown before a list is uploaded, but not for regional totals.
  if (!settings.anonymousTeachers) {
    grid.append(card("Average by TIA Designation", groupTrend(periods, (o) => tiaStatus(o, settings), "Average by TIA Designation", select)));
  }
  if (!settings.anonymousTeachers) {
    grid.append(card("DOI vs. Not DOI Teachers", groupTrend(periods, (o) => doiStatus(o, settings), "DOI vs. Not DOI Teachers", select)));
  }
  fragment.append(grid);
  return fragment;
}

/// Week | Month | PM Routine where it only groups dates: "Charts By" on the profiles, "Period" on the
/// T-TESS pages. Pages whose numbers follow the choice use `showingBar` (showing.js).
export function periodBar(grain, latest, previous, setView, hasRoutines, explanation = null, label = "Period") {
  const choices = [["week", "Week"], ["month", "Month"]];
  if (hasRoutines || grain === "pmRoutine") choices.push(["pmRoutine", "PM Routine"]);
  const segmented = el("div", { className: "segmented", role: "radiogroup", "aria-label": label },
    choices.map(([key, title]) => el("button", {
      type: "button", role: "radio", "aria-checked": key === grain ? "true" : "false",
      className: key === grain ? "selected" : null,
      onClick: () => setView({ grain: key }),
    }, title)));
  return el("div", { className: "period-bar" },
    el("span", { className: "muted" }, label),
    segmented,
    info(explanation ?? `Tiles show the latest ${grain === "pmRoutine" ? "PM Routine" : grain}; charts and the table cover every date in the filters, one point per ${grain === "pmRoutine" ? "PM Routine" : grain}.`),
    latest ? el("span", { className: "caption" }, caption(latest.period, previous?.period, grain)) : null);
}

/// "This Week · Nov 23 – 29, 2026, compared with the week of Nov 16" (tileCaption in the app).
function caption(latest, previous, grain) {
  const now = new Date();
  const current = latest.start <= now && now < latest.end;
  let text;
  if (grain === "pmRoutine") text = `${latest.label} · ${periodDates(latest)}`;
  else if (grain === "week") text = `${current ? "This Week" : "Week"} · ${periodDates(latest)}`;
  else text = current ? `This Month · ${periodDates(latest)}` : periodDates(latest);
  if (previous) text += `, compared with ${shortName(previous, grain)}`;
  return text;
}

/// The latest period's (or every date's) five measures as one strip, like the app's TrendsMetricStrip, with school
/// days, observations per school day, and look-fors per observation in a line under it (they
/// describe the period rather than measure quality). Sparklines show the last 12 periods.
function tiles(latest, previous, observations, grain, dataThrough, holidays, periods = []) {
  const m = latest ? observationMetrics(latest.observations) : observationMetrics(observations);
  const p = previous ? observationMetrics(previous.observations) : null;
  const since = grain === "week" ? "since last week" : grain === "month" ? "since last month" : previous ? `since ${previous.period.label}` : "";
  const change = (now, before, text, colored = true) => (p ? { now, before, text, colored, since } : null);
  const whole = (v) => Math.round(v).toLocaleString();
  const recent = periods.slice(-12).map((b) => observationMetrics(b.observations));
  const spark = (key) => recent.map((r) => r[key]);

  const strip = el("div", { className: "headline-row" },
    headline("Observation Average", format.score(m.average), {
      change: change(m.average, p?.average, fixed), spark: spark("average"),
    }),
    el("div", { className: "tiles" },
      tile("Observations", format.count(m.count), { change: change(m.count, p?.count, whole, false), spark: spark("count") }),
      tile("High Quality", format.percent(m.highQualityRate), { change: change(m.highQualityRate, p?.highQualityRate, points), spark: spark("highQualityRate") }),
      tile("% With Action Step", format.percent(m.actionStepRate), { change: change(m.actionStepRate, p?.actionStepRate, points), spark: spark("actionStepRate") }),
      tile("Unique Teachers", format.count(m.uniqueTeachers), { change: change(m.uniqueTeachers, p?.uniqueTeachers, whole, false), spark: spark("uniqueTeachers") })));

  const parts = [];
  if (latest) {
    const days = schoolDays(latest.period, dataThrough, holidays);
    parts.push(days.elapsed < days.total ? `${days.elapsed} of ${days.total} school days so far` : `${days.total} school ${days.total === 1 ? "day" : "days"}`);
    if (days.elapsed > 0) parts.push(`${fixed(m.count / days.elapsed, 1)} observations per school day`);
  }
  if (m.lookForsPerObservation != null) parts.push(`${format.whole(m.lookForsPerObservation)} look-fors scored per observation`);
  return el("div", {}, strip, parts.length ? el("p", { className: "muted small strip-context" }, parts.join(" · ")) : null);
}

function yearOverYear(observations, settings) {
  const latest = observations.reduce((max, o) => (o.date && (!max || o.date > max) ? o.date : max), null);
  if (!latest) return null;
  const spans = yearSpans(latest, settings);
  const nowList = observations.filter((o) => inThisYear(spans, o.date));
  const beforeList = observations.filter((o) => inLastYear(spans, o.date));
  if (beforeList.length === 0) return null;
  const now = observationMetrics(nowList);
  const before = observationMetrics(beforeList);
  // The average over look-fors both years scored, so one added this year doesn't move it.
  const shared = sharedLookFors(nowList, beforeList);
  now.average = sharedAverage(nowList, shared);
  before.average = sharedAverage(beforeList, shared);
  const leftOut = lookFors.map((l) => l.name).filter((n) => !shared.includes(n));
  const row = (name, key, text, pointsChange) => {
    const a = before[key], b = now[key];
    const change = a == null || b == null ? "–" : pointsChange ? `${signed((b - a) * 100, 1)} pts` : signed(b - a, 2);
    return { cells: [name, text(a), text(b), change] };
  };
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "This School Year vs. Last"),
      info(`${spans.explanation}${leftOut.length && shared.length ? ` The average leaves out ${leftOut.join(", ")}, scored in only one of the years.` : ""} Every filter applies except the date range.`)),
    table(
      [{ title: "Measure" }, { title: spans.lastName, numeric: true }, { title: spans.year.name, numeric: true }, { title: "Change", numeric: true }],
      [
        { cells: ["Observations", format.count(before.count), format.count(now.count), `${now.count - before.count >= 0 ? "+" : ""}${(now.count - before.count).toLocaleString()}`] },
        row("Observation Average", "average", format.score, false),
        row("High Quality", "highQualityRate", format.percent, true),
        row("% With Action Step", "actionStepRate", format.percent, true),
      ]));
}

function metricsTable(observations, settings, view, setView) {
  const grouping = availableGroupings(settings).find((g) => g.key === view.grouping) ?? groupings[0];
  const showsTeachers = grouping.key !== "teacher";
  const groups = new Map();
  for (const observation of observations) {
    const name = groupValue(grouping, observation, settings);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(observation);
  }
  const names = [...groups.keys()].sort((a, b) => compareValues(grouping.key, a, b));
  const row = (name, list, total = false) => {
    const m = observationMetrics(list);
    const cells = [name, format.count(m.count)];
    const sort = [name, m.count];
    if (showsTeachers) { cells.push(format.count(m.uniqueTeachers)); sort.push(m.uniqueTeachers); }
    cells.push(format.score(m.average), format.percent(m.highQualityRate), format.percent(m.actionStepRate), format.whole(m.lookForsPerObservation));
    sort.push(m.average ?? -1, m.highQualityRate ?? -1, m.actionStepRate ?? -1, m.lookForsPerObservation ?? -1);
    return { cells, sort, total };
  };
  const columns = [{ title: grouping.title }, { title: "Observations", numeric: true }];
  if (showsTeachers) columns.push({ title: "Unique Teachers", numeric: true });
  columns.push({ title: "Average", numeric: true }, { title: "High Quality", numeric: true },
    { title: "% With Action Step", numeric: true }, { title: "Look-Fors per Observation", numeric: true });
  // Clicking a group filters to it (a filter exists for every Group By but Grade Band).
  const canFilter = dimensions.some((d) => d.key === grouping.key);
  // Every group is in the table; while it's collapsed they show only on paper (and in Export CSV).
  const rows = [...names.map((name) => ({
    printOnly: !view.tableExpanded,
    ...row(name, groups.get(name)),
    onSelect: canFilter ? () => { toggleValue(grouping.key, name); setView({}); } : null,
    hint: `Filter to ${name}`,
  })), row("Grand Total", observations, true)];

  const picker = el("select", { "aria-label": "Group By", onChange: (event) => setView({ grouping: event.target.value }) },
    availableGroupings(settings).map((g) => el("option", { value: g.key, selected: g.key === grouping.key }, g.title)));
  return el("section", { className: "card" },
    el("div", { className: "card-title" },
      el("h3", {}, `Metrics by ${grouping.title}`),
      el("label", { className: "check" }, "Group By", picker),
      info(`${highQualityHelp} ${actionStepHelp}`)),
    table(columns, rows, { limit: null }),
    el("button", { type: "button", className: "link print-hidden", onClick: () => setView({ tableExpanded: !view.tableExpanded }) },
      view.tableExpanded ? "Show Grand Total Only" : `Show All ${names.length.toLocaleString()} ${names.length === 1 ? grouping.title : grouping.plural}`));
}

/// Each period's observation average for every value of a group, such as each tier.
function groupTrend(periods, groupOf, label, onSelect) {
  const names = new Set();
  const byPeriod = periods.map((b) => {
    const groups = {};
    for (const o of b.observations) (groups[groupOf(o)] ??= []).push(o);
    for (const name of Object.keys(groups)) names.add(name);
    return groups;
  });
  // Tier 1, 2, 3, then No Tier; New Teacher before Experienced; Acknowledged … Master, then Non-TIA.
  const order = [...names].sort(compareTeacherGroups);
  return lineChart(periods.map((b) => b.period.label),
    order.map((name) => ({ name, values: byPeriod.map((groups) => (groups[name] ? observationMetrics(groups[name]).average : null)) })),
    { label, onSelect });
}
