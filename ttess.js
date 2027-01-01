// T-TESS: the app's TTESSMetrics, and the T-TESS Trends and T-TESS Dimensions pages
// (TTESSTrendsView, TTESSDimensionsView). Ratings run 1 (Improvement Needed) to 5
// (Distinguished); 3 is Proficient.

import { el, tile, headline, card, info, table, barChart, lineChart, ratingMixChart } from "./ui.js";
import {
  format, buckets, routinePeriods, shortName, schoolDays, holidayDays, tierFor,
  newTeacherStatus, tiaStatus, doiStatus, hasTeacherList, compareTeacherGroups, groupings, groupValue,
  yearSpans, inThisYear, inLastYear,
  fixed, signed, points, asShown,
} from "./metrics.js";
import { applyFilters, compareValues, togglePeriodRange, toggleValue, dimensions } from "./filters.js";
import { scopeOf, showingBar, showingHelp } from "./showing.js";
import { mean } from "./helpers.js";

// MARK: Dimensions and domains

export const domains = [
  { key: "Planning", title: "Domain 1: Planning" },
  { key: "Instruction", title: "Domain 2: Instruction" },
  { key: "Learning Environment", title: "Domain 3: Learning Environment" },
];

export const dimensionList = [
  ["1.1", "Standards & Alignment"], ["1.2", "Data & Assessment"], ["1.3", "Knowledge of Students"], ["1.4", "Activities"],
  ["2.1", "Achieving Expectations"], ["2.2", "Content Knowledge & Expertise"], ["2.3", "Communication"],
  ["2.4", "Differentiation"], ["2.5", "Monitor & Adjust"],
  ["3.1", "Classroom Environment, Routines & Procedures"], ["3.2", "Managing Student Behavior"], ["3.3", "Classroom Culture"],
].map(([code, name]) => ({ code, name, title: `${code} ${name}`, domain: domains[Number(code[0]) - 1].key }));

export const ratingNames = ["Improvement Needed", "Developing", "Proficient", "Accomplished", "Distinguished"];

/// A rating 1–5 for a dimension, or null.
export function rating(evaluation, code) {
  const value = evaluation.ratings[code];
  return value >= 1 && value <= 5 ? value : null;
}

export function isRated(evaluation) {
  return dimensionList.some((d) => rating(evaluation, d.code) != null);
}

/// One evaluation's average, across every dimension or one domain's.
export function evaluationAverage(evaluation, domain = null) {
  const values = dimensionList.filter((d) => !domain || d.domain === domain).map((d) => rating(evaluation, d.code)).filter((v) => v != null);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function proficientShare(evaluations, domain = null) {
  const averages = evaluations.map((e) => evaluationAverage(e, domain)).filter((v) => v != null);
  return averages.length ? averages.filter((v) => v >= 3).length / averages.length : null;
}

/// Count, teachers, % Proficient or Above (evaluations averaging 3+), average of every rating,
/// each dimension's average and counts, each domain's average, and dimensions per evaluation.
export function ttessMetrics(evaluations) {
  const all = [];
  const dimensionAverages = {};
  const distribution = {};
  for (const d of dimensionList) {
    const values = evaluations.map((e) => rating(e, d.code)).filter((v) => v != null);
    const bins = [0, 0, 0, 0, 0];
    values.forEach((v) => { bins[v - 1] += 1; all.push(v); });
    distribution[d.code] = bins;
    if (values.length) dimensionAverages[d.code] = values.reduce((a, b) => a + b, 0) / values.length;
  }
  const domainAverages = {};
  for (const domain of domains) {
    let sum = 0, total = 0;
    for (const d of dimensionList.filter((x) => x.domain === domain.key)) {
      distribution[d.code].forEach((count, index) => { sum += (index + 1) * count; total += count; });
    }
    if (total) domainAverages[domain.key] = sum / total;
  }
  const count = evaluations.length;
  return {
    count,
    teachers: new Set(evaluations.map((e) => e.employeeID || e.teacher)).size,
    proficientShare: proficientShare(evaluations),
    average: all.length ? all.reduce((a, b) => a + b, 0) / all.length : null,
    evaluationAverage: mean(evaluations.map((e) => evaluationAverage(e)).filter((v) => v != null)),
    dimensionAverages,
    distribution,
    domainAverages,
    dimensionsPerEvaluation: count ? all.length / count : null,
  };
}

const proficientHelp = "% Proficient or Above: the share of T-TESS evaluations whose average rating across the dimensions rated is 3 (Proficient) or higher, like High Quality for observations.";

/// The T-TESS evaluations the filters keep (Hide Unscored leaves out unrated evaluations).
export function filteredTTESS(data, options = {}) {
  return applyFilters(data.ttess, data.settings, null, { ...options, rated: isRated });
}

function latestDate(list) {
  return list.reduce((max, e) => (e.date && (!max || e.date > max) ? e.date : max), null);
}

const noun = (grain) => (grain === "pmRoutine" ? "PM Routine" : grain);

// MARK: T-TESS Trends

export function ttessTrendsPage({ data, view, setView }) {
  const { settings } = data;
  const evaluations = filteredTTESS(data);
  const grain = view.grain;
  const routines = routinePeriods(settings);
  const periods = buckets(evaluations, grain, routines);
  const latest = periods.at(-1);
  const previous = periods.length > 1 ? periods.at(-2) : null;
  const dataThrough = latestDate(data.ttess);
  const select = (index) => { togglePeriodRange(periods[index].period); setView({}); };
  const scope = scopeOf(evaluations, settings, view, "evaluations");
  const page = el("div", {}, showingBar(view, setView, settings, { caption: scope.caption,
    explanation: `The numbers and the T-TESS by… table cover ${showingHelp(view, "evaluations")}. The charts show every date in the filters, one point per ${noun(grain)}.` }));

  // Tiles: the dates in Showing, with changes from the period before (All Dates has none)
  const now = ttessMetrics(scope.observations);
  const before = scope.period && previous ? ttessMetrics(previous.observations) : null;
  const since = grain === "week" ? "since last week" : grain === "month" ? "since last month" : previous ? `since ${previous.period.label}` : "";
  const change = (a, b, text, colored = true) => (before ? { now: a, before: b, text, colored, since } : null);
  const whole = (v) => Math.round(v).toLocaleString();
  const oneDecimal = (v) => fixed(v, 1);
  // Like the app's T-TESS Trends: Average Rating (the headline), Evaluations, % Proficient or
  // Above, and Unique Teachers in one strip with sparklines; school days, evaluations per school
  // day, and dimensions per evaluation in a line under it.
  const recent = periods.slice(-12).map((b) => ttessMetrics(b.observations));
  const spark = (key) => recent.map((r) => r[key]);
  page.append(el("div", { className: "headline-row" },
    headline("Average Rating (1–5)", format.score(now.average), {
      change: change(now.average, before?.average, fixed), spark: spark("average"),
    }),
    el("div", { className: "tiles" },
      tile("Evaluations", format.count(now.count), { change: change(now.count, before?.count, whole, false), spark: spark("count") }),
      tile("% Proficient or Above", format.percent(now.proficientShare), { change: change(now.proficientShare, before?.proficientShare, points), spark: spark("proficientShare") }),
      tile("Unique Teachers", format.count(now.teachers), { change: change(now.teachers, before?.teachers, whole, false), spark: spark("teachers") }))));
  const context = [];
  if (scope.period) {
    const days = schoolDays(latest.period, dataThrough, holidayDays(settings));
    context.push(days.elapsed < days.total ? `${days.elapsed} of ${days.total} school days so far` : `${days.total} school ${days.total === 1 ? "day" : "days"}`);
    if (days.elapsed > 0) context.push(`${oneDecimal(now.count / days.elapsed)} evaluations per school day`);
  }
  if (now.dimensionsPerEvaluation != null) context.push(`${oneDecimal(now.dimensionsPerEvaluation)} dimensions rated per evaluation`);
  if (context.length) page.append(el("p", { className: "muted small strip-context" }, context.join(" · ")));

  const yearCard = yearOverYear(filteredTTESS(data, { ignoreDates: true }), data.settings);
  if (yearCard) page.append(yearCard);
  page.append(groupTable(scope.observations, settings, view, setView));

  const labels = periods.map((b) => b.period.label);
  const metrics = periods.map((b) => ttessMetrics(b.observations));
  const grid = el("div", { className: "card-grid" },
    card("Evaluation Count", barChart(labels, metrics.map((m) => m.count), { label: "Evaluations", onSelect: select })),
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Average Rating"),
        info("Ratings counted 1 (Improvement Needed) to 5 (Distinguished). All Dimensions is the average of each evaluation's average rating, like Observation Average on Trends; the domains average their own dimensions' ratings.")),
      lineChart(labels, [
        { name: "All Dimensions", values: metrics.map((m) => m.evaluationAverage) },
        ...domains.map((d) => ({ name: d.key, values: metrics.map((m) => m.domainAverages[d.key] ?? null) })),
      ], { kind: "rating", label: "Average Rating", onSelect: select })),
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "% Proficient or Above"),
        info(`The share of evaluations averaging 3 (Proficient) or higher in each ${noun(grain)}, across all dimensions and within each domain, like High Quality for observations.`)),
      lineChart(labels, [
        { name: "All Dimensions", values: periods.map((b) => proficientShare(b.observations)) },
        ...domains.map((d) => ({ name: d.key, values: periods.map((b) => proficientShare(b.observations, d.key)) })),
      ], { kind: "percent", label: "% Proficient or Above", onSelect: select })));
  if (Object.keys(settings.tierHistory).length > 0) {
    grid.append(card("Average Rating by Teacher Tier", groupTrend(periods, (e) => tierFor(e, settings), select)));
  }
  grid.append(card("New vs. Experienced Teachers", groupTrend(periods, (e) => newTeacherStatus(e, settings), select)));
  // Like New vs. Experienced, shown before a list is uploaded, but not for regional totals.
  if (!settings.anonymousTeachers) {
    grid.append(card("Average Rating by TIA Designation", groupTrend(periods, (e) => tiaStatus(e, settings), select)));
  }
  if (!settings.anonymousTeachers) {
    grid.append(card("DOI vs. Not DOI Teachers", groupTrend(periods, (e) => doiStatus(e, settings), select)));
  }
  page.append(grid);
  return page;
}

function groupTrend(periods, groupOf, onSelect) {
  const names = new Set();
  const byPeriod = periods.map((b) => {
    const groups = {};
    for (const e of b.observations) (groups[groupOf(e)] ??= []).push(e);
    Object.keys(groups).forEach((n) => names.add(n));
    return groups;
  });
  const order = [...names].sort(compareTeacherGroups);
  return lineChart(periods.map((b) => b.period.label),
    order.map((name) => ({ name, values: byPeriod.map((g) => (g[name] ? ttessMetrics(g[name]).evaluationAverage : null)) })),
    { kind: "rating", onSelect });
}

function yearOverYear(evaluations, settings) {
  const latest = latestDate(evaluations);
  if (!latest) return null;
  const spans = yearSpans(latest, settings);
  const beforeList = evaluations.filter((e) => inLastYear(spans, e.date));
  if (!beforeList.length) return null;
  const now = ttessMetrics(evaluations.filter((e) => inThisYear(spans, e.date)));
  const before = ttessMetrics(beforeList);
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "This School Year vs. Last"),
      info(`${spans.explanation} Every filter applies except the date range.`)),
    table([{ title: "Measure" }, { title: spans.lastName, numeric: true }, { title: spans.year.name, numeric: true }, { title: "Change", numeric: true }], [
      { cells: ["Evaluations", format.count(before.count), format.count(now.count), signed(now.count - before.count, 0)] },
      { cells: ["Average Rating", format.score(before.average), format.score(now.average), before.average != null && now.average != null ? signed(now.average - before.average, 2) : "–"] },
      { cells: ["% Proficient or Above", format.percent(before.proficientShare), format.percent(now.proficientShare),
        before.proficientShare != null && now.proficientShare != null ? `${signed((now.proficientShare - before.proficientShare) * 100, 1)} pts` : "–"] },
    ]));
}

/// T-TESS by <Group By>, collapsed to its Grand Total like Trends' table.
function groupTable(evaluations, settings, view, setView) {
  const grouping = groupings.find((g) => g.key === view.grouping) ?? groupings[0];
  const groups = new Map();
  for (const e of evaluations) {
    const name = groupValue(grouping, e, settings);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(e);
  }
  const names = [...groups.keys()].sort((a, b) => compareValues(grouping.key, a, b));
  const row = (name, list, total = false) => {
    const m = ttessMetrics(list);
    return {
      cells: [name, format.count(m.count), format.count(m.teachers), format.percent(m.proficientShare), format.score(m.average),
        ...dimensionList.map((d) => format.score(m.dimensionAverages[d.code] ?? null))],
      sort: [name, m.count, m.teachers, m.proficientShare ?? -1, m.average ?? -1, ...dimensionList.map((d) => m.dimensionAverages[d.code] ?? -1)],
      total,
    };
  };
  const canFilter = dimensions.some((d) => d.key === grouping.key);
  // Every group is in the table; while it's collapsed they show only on paper (and in Export CSV).
  const rows = [...names.map((n) => ({
    printOnly: !view.ttessTableExpanded,
    ...row(n, groups.get(n)),
    onSelect: canFilter ? () => { toggleValue(grouping.key, n); setView({}); } : null,
    hint: `Filter to ${n}`,
  })), row("Grand Total", evaluations, true)];
  const picker = el("select", { "aria-label": "Group By", onChange: (e) => setView({ grouping: e.target.value }) },
    groupings.map((g) => el("option", { value: g.key, selected: g.key === grouping.key }, g.title)));
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, `T-TESS by ${grouping.title}`), el("label", { className: "check" }, "Group By", picker), info(proficientHelp)),
    table([{ title: grouping.title }, { title: "Evaluations", numeric: true }, { title: "Teachers", numeric: true },
      { title: "% Proficient or Above", numeric: true }, { title: "Average", numeric: true },
      ...dimensionList.map((d) => ({ title: d.code, numeric: true }))], rows, { limit: null }),
    el("button", { type: "button", className: "link print-hidden", onClick: () => setView({ ttessTableExpanded: !view.ttessTableExpanded }) },
      view.ttessTableExpanded ? "Show Grand Total Only" : `Show All ${names.length.toLocaleString()} ${names.length === 1 ? grouping.title : grouping.plural}`));
}

// MARK: T-TESS Dimensions

export function ttessDimensionsPage({ data, view, setView }) {
  const { settings } = data;
  const evaluations = filteredTTESS(data);
  const grain = view.grain;
  const routines = routinePeriods(settings);
  const periods = buckets(evaluations, grain, routines);
  const labels = periods.map((b) => b.period.label);
  const metrics = periods.map((b) => ttessMetrics(b.observations));
  const scope = scopeOf(evaluations, settings, view, "evaluations");
  const shown = scope.observations;
  const all = ttessMetrics(shown);
  const select = (index) => { togglePeriodRange(periods[index].period); setView({}); };
  const page = el("div", {}, showingBar(view, setView, settings, { caption: scope.caption,
    explanation: `The numbers, Rating Distribution, and Dimensions by Teacher Group cover ${showingHelp(view, "evaluations")}. Charts over time show every date in the filters, one point per ${noun(grain)}. Biggest Change compares the latest ${noun(grain)} with the one before.` }));

  // Tiles
  const averages = dimensionList.filter((d) => all.dimensionAverages[d.code] != null)
    .map((d) => [d, all.dimensionAverages[d.code]]).sort((a, b) => a[1] - b[1] || a[0].code.localeCompare(b[0].code));
  let biggest = null;
  if (metrics.length >= 2) {
    const a = metrics.at(-1).dimensionAverages, b = metrics.at(-2).dimensionAverages;
    for (const d of dimensionList) {
      if (a[d.code] == null || b[d.code] == null) continue;
      if (Math.abs(a[d.code] - b[d.code]) > Math.abs(biggest?.change ?? 0)) biggest = { d, change: a[d.code] - b[d.code] };
    }
  }
  page.append(el("div", { className: "headline-row" },
    headline("Lowest Dimension", averages[0] ? format.score(averages[0][1]) : "–", { caption: averages[0]?.[0].title }),
    el("div", { className: "tiles" },
      tile("Highest Dimension", averages.at(-1) ? format.score(averages.at(-1)[1]) : "–", { caption: averages.at(-1)?.[0].title }),
      tile("% Proficient or Above", format.percent(all.proficientShare), { caption: "All Dimensions" }),
      tile("Biggest Change", biggest ? signed(biggest.change) : "–",
        { caption: biggest ? `${biggest.d.title}, since ${shortName(periods.at(-2).period, grain)}` : null }))));

  page.append(el("div", { className: "card-grid two" },
    card("Evaluation Count", barChart(labels, metrics.map((m) => m.count), { label: "Evaluations", onSelect: select })),
    card("Domain Averages", lineChart(labels, domains.map((d) => ({ name: d.key, values: metrics.map((m) => m.domainAverages[d.key] ?? null) })), { kind: "rating", label: "Domain Averages", onSelect: select }))));
  page.append(el("div", { className: "card-grid three" }, domains.map((domain) =>
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, domain.key), info(`Each dimension's average rating in each ${noun(grain)}, from 1 to 5. 3 is Proficient.`)),
      lineChart(labels, dimensionList.filter((d) => d.domain === domain.key).map((d) => ({ name: d.title, values: metrics.map((m) => m.dimensionAverages[d.code] ?? null) })), { kind: "rating", label: domain.title, onSelect: select })))));

  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Rating Distribution"),
      info("The share of each rating, Improvement Needed to Distinguished, in each dimension. Hover for each rating's share and count.")),
    dateSpan(shown),
    ratingMixChart(dimensionList.map((d) => ({ name: d.title, counts: all.distribution[d.code] })), { label: "Rating Distribution", ratingNames })));

  const chosen = dimensionList.some((d) => d.code === view.ttessMixDimension) ? view.ttessMixDimension : "";
  const picker = el("select", { "aria-label": "Dimension", onChange: (e) => setView({ ttessMixDimension: e.target.value }) },
    el("option", { value: "", selected: chosen === "" }, "All Dimensions"),
    dimensionList.map((d) => el("option", { value: d.code, selected: chosen === d.code }, d.title)));
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Rating Mix Over Time"), picker,
      info(`The share of each rating in each ${noun(grain)}, for the dimension chosen or all dimensions together.`)),
    ratingMixChart(periods.map((b, i) => ({
      name: b.period.label,
      counts: chosen ? metrics[i].distribution[chosen] : dimensionList.reduce((sum, d) => sum.map((v, k) => v + metrics[i].distribution[d.code][k]), [0, 0, 0, 0, 0]),
    })), { horizontal: false, label: "Rating Mix Over Time", ratingNames })));

  const groups = teacherGroups(shown, settings);
  if (groups) page.append(groups);
  return page;
}

function dateSpan(list) {
  const dates = list.map((e) => e.date).filter(Boolean).sort((a, b) => a - b);
  if (!dates.length) return null;
  const options = { month: "short", day: "numeric", year: "numeric" };
  const first = dates[0].toLocaleDateString(undefined, options), last = dates.at(-1).toLocaleDateString(undefined, options);
  return el("p", { className: "muted small" }, `${first === last ? first : `${first} – ${last}`} · ${dates.length.toLocaleString()} ${dates.length === 1 ? "evaluation" : "evaluations"}`);
}

function teacherGroups(evaluations, settings) {
  const hasTiers = Object.keys(settings.tierHistory).length > 0;
  const hasNew = hasTeacherList(settings, "newTeachers");
  const hasTIA = hasTeacherList(settings, "tia");
  const hasDOI = hasTeacherList(settings, "doi");
  if (!hasTiers && !hasNew && !hasTIA && !hasDOI) return null;
  const groups = [];
  if (hasTiers) {
    const byTier = {};
    for (const e of evaluations) (byTier[tierFor(e, settings)] ??= []).push(e);
    Object.keys(byTier).sort((a, b) => (a === "No Tier") - (b === "No Tier") || a.localeCompare(b, undefined, { numeric: true }))
      .forEach((name) => groups.push({ name, list: byTier[name] }));
  }
  if (hasNew) {
    const withStatus = (status) => evaluations.filter((e) => newTeacherStatus(e, settings) === status);
    groups.push({ name: "New", list: withStatus("New Teacher") });
    groups.push({ name: "Experienced", list: withStatus("Experienced") });
    // All Districts: teachers of a district without a New Teacher list.
    const unknown = withStatus("Unknown");
    if (unknown.length) groups.push({ name: "Unknown", list: unknown });
  }
  for (const [has, status] of [[hasTIA, tiaStatus], [hasDOI, doiStatus]]) {
    if (!has) continue;
    const by = {};
    for (const e of evaluations) (by[status(e, settings)] ??= []).push(e);
    Object.keys(by).sort(compareTeacherGroups).forEach((name) => groups.push({ name, list: by[name] }));
  }
  const averages = groups.map((g) => ttessMetrics(g.list).dimensionAverages);
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Dimensions by Teacher Group"),
      info("Each dimension's average rating (1–5) for each tier (the tier in effect on the evaluation's date) and for new and experienced teachers. Below 3 (Proficient) is orange.")),
    dateSpan(evaluations),
    table([{ title: "Dimension" }, ...groups.map((g) => ({ title: g.name, numeric: true }))],
      dimensionList.map((d) => {
        const tints = {};
        averages.forEach((a, i) => { if (a[d.code] != null && asShown(a[d.code]) < 3) tints[i + 1] = "below"; });
        return { cells: [d.title, ...averages.map((a) => format.score(a[d.code] ?? null))], sort: [d.code, ...averages.map((a) => a[d.code] ?? -1)], tints };
      })));
}

