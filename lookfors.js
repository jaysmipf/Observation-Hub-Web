// Look-Fors: lowest, highest, % High Quality, and biggest change; count and category averages
// over time; each category's look-fors over time; the score distribution; the score mix over
// time; and look-fors by teacher group. Mirrors the app's LookForsView.

import { el, tile, headline, card, info, table, barChart, lineChart, ratingMixChart } from "./ui.js";
import { observationMetrics, format, buckets, routinePeriods, shortName, lookFors, tierFor, tiaStatus, doiStatus, hasTeacherList, compareTeacherGroups, availableGroupings, groupValue, newTeacherStatus, asShown, signed } from "./metrics.js";
import { applyFilters, togglePeriodRange, compareValues } from "./filters.js";
import { byHour, hourLabel } from "./timeofday.js";
import { scopeOf, showingBar, showingHelp } from "./showing.js";

const categories = [
  { name: "Learning Environment", short: "Learning Environment" },
  { name: "Instructional Delivery", short: "Instructional Delivery" },
  { name: "Monitoring & Responding to Student Learning", short: "Monitoring & Responding" },
];

export function lookForsPage({ data, view, setView }) {
  const { observations: all, settings } = data;
  const observations = applyFilters(all, settings);
  const scope = scopeOf(observations, settings, view);
  const shown = scope.observations;
  const grain = view.grain;
  const routines = routinePeriods(settings);
  const periods = buckets(observations, grain, routines);
  const labels = periods.map((b) => b.period.label);
  const periodMetrics = periods.map((b) => observationMetrics(b.observations));
  const nounPlural = grain === "pmRoutine" ? "PM Routine" : grain;
  // Clicking a period on a chart filters to its dates; clicking it again clears them.
  const select = (index) => { togglePeriodRange(periods[index].period); setView({}); };

  const page = el("div", {},
    showingBar(view, setView, settings, { caption: scope.caption,
      explanation: `The numbers, distributions, and tables cover ${showingHelp(view)}. Charts over time show every date in the filters, one point per ${nounPlural}. Biggest Change compares the latest ${nounPlural} with the one before.` }),
    tiles(shown, periods, grain));

  // Count and category averages side by side
  page.append(el("div", { className: "card-grid two" },
    card("Observation Count", barChart(labels, periodMetrics.map((m) => m.count), { label: "Observations", onSelect: select })),
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Category Averages"),
        info("Each category's average: Learning Environment, Instructional Delivery, and Monitoring & Responding. The cards below show the look-fors in each.")),
      lineChart(labels, categories.map((c) => ({ name: c.short, values: periodMetrics.map((m) => m.categoryAverages[c.name] ?? null) })), { label: "Category Averages", onSelect: select }))));

  // One card per category, three across when there's room
  page.append(el("div", { className: "card-grid three" }, categories.map((category) =>
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, category.short),
        info(`Each look-for's average in each ${nounPlural}, from 1 to 4. 3 or higher is High Quality.`)),
      lineChart(labels, lookFors.filter((l) => l.category === category.name)
        .map((l) => ({ name: l.name, values: periodMetrics.map((m) => m.lookForAverages[l.name] ?? null) })), { label: category.short, onSelect: select })))));

  // Score distribution (Showing's dates)
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Score Distribution"),
      info("The share of 1s, 2s, 3s, and 4s each look-for received. Two look-fors can have the same average with very different spreads: mostly 3s, or a mix of 4s and 1s. N/A and blanks are left out.")),
    dateSpan(shown),
    ratingMixChart(lookFors.map((l) => ({ name: l.name, counts: countRatings(shown, [l.name]) })), { label: "Score Distribution" })));

  // Score mix over time, for one look-for or all
  const chosen = lookFors.some((l) => l.name === view.mixLookFor) ? view.mixLookFor : "";
  const picker = el("select", { "aria-label": "Look-For", onChange: (event) => setView({ mixLookFor: event.target.value }) },
    el("option", { value: "", selected: chosen === "" }, "All Look-Fors"),
    lookFors.map((l) => el("option", { value: l.name, selected: chosen === l.name }, l.name)));
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Score Mix Over Time"), picker,
      info(`The share of 1s, 2s, 3s, and 4s in each ${nounPlural}, for the look-for chosen or all look-fors together. N/A and blanks are left out.`)),
    ratingMixChart(periods.map((b) => ({ name: b.period.label, counts: countRatings(b.observations, chosen ? [chosen] : lookFors.map((l) => l.name)) })),
      { horizontal: false, label: "Score Mix Over Time" })));

  // By time of day: observations by the hour they began, with their average and High Quality share.
  const hours = byHour(shown);
  if (hours.length) {
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "By Time of Day"),
        info("Observations by the hour they began, with their average and High Quality share. A dip after lunch, or in the last hour, may say more about when visits happen than about teaching. Observations without a begin time are left out.")),
      table([{ title: "Hour" }, { title: "Observations", numeric: true }, { title: "Average", numeric: true }, { title: "High Quality", numeric: true }],
        hours.map(({ hour, observations: list }) => {
          const m = observationMetrics(list);
          return { cells: [hourLabel(hour), list.length.toLocaleString(), format.score(m.average), format.percent(m.highQualityRate)],
            sort: [hour, list.length, m.average ?? -1, m.highQualityRate ?? -1], tints: m.average != null && asShown(m.average) < 3 ? { 2: "below" } : {} };
        }))));
  }

  // Score Mix by Group and Teachers by Average (one grouping for both)
  const choices = mixGroupings(settings);
  const grouping = choices.find((g) => g.key === view.mixGrouping) ?? choices.find((g) => g.key === "campus") ?? choices[0];
  if (grouping) {
    const byValue = new Map();
    for (const o of shown) {
      const value = grouping.value(o) || "Not Set";
      if (!byValue.has(value)) byValue.set(value, []);
      byValue.get(value).push(o);
    }
    const groups = [...byValue].sort(([a], [b]) => compareValues(grouping.key, a, b)).map(([name, list]) => ({ name, observations: list }));
    // The chart shows the 15 groups with the most observations; the table has them all.
    const charted = groups.length > 15 ? [...groups].sort((a, b) => b.observations.length - a.observations.length).slice(0, 15) : groups;
    const groupingPicker = () => el("select", { "aria-label": "Group By", onChange: (e) => setView({ mixGrouping: e.target.value }) },
      choices.map((g) => el("option", { value: g.key, selected: g.key === grouping.key }, g.title)));
    const pct = (n, total) => format.percent(total ? n / total : null);
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Score Mix by Group"), groupingPicker(),
        info(`The share of 1s, 2s, 3s, and 4s across every look-for scored, for each ${grouping.title.toLowerCase()}. Two groups can have the same average with very different spreads.${groups.length > 15 ? " The chart shows the 15 with the most observations; the table has every one." : ""}`)),
      ratingMixChart(charted.map((g) => ({ name: g.name, counts: countRatings(g.observations, lookFors.map((l) => l.name)) })), { label: "Score Mix by Group" }),
      table([{ title: grouping.title }, { title: "1s", numeric: true }, { title: "2s", numeric: true }, { title: "3s", numeric: true }, { title: "4s", numeric: true },
        { title: "Scores", numeric: true }, { title: "Observations", numeric: true }],
        groups.map((g) => {
          const counts = countRatings(g.observations, lookFors.map((l) => l.name));
          const total = counts.reduce((a, b) => a + b, 0);
          return { cells: [g.name, ...counts.map((n) => pct(n, total)), total.toLocaleString(), g.observations.length.toLocaleString()],
            sort: [g.name, ...counts.map((n) => (total ? n / total : 0)), total, g.observations.length] };
        }))));
    const bandRows = [{ name: "All Teachers", observations: shown }, ...groups];
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Teachers by Average"), groupingPicker(),
        info("Each teacher counted once, by their average across these observations: below 2, 2 to 2.49, 2.5 to 2.99, or 3 or higher (High Quality). Score mixes and averages count every observation, so teachers observed most often weigh the most; this doesn't. A teacher observed in two groups counts in each.")),
      ratingMixChart([{ name: "All Teachers", observations: shown }, ...charted].map((g) => ({ name: g.name, counts: teacherBandCounts(g.observations) })),
        { label: "Teachers by Average", ratingNames: teacherBands }),
      table([{ title: grouping.title }, ...teacherBands.map((t) => ({ title: t, numeric: true })), { title: "Teachers", numeric: true }],
        bandRows.map((g, index) => {
          const counts = teacherBandCounts(g.observations);
          const total = counts.reduce((a, b) => a + b, 0);
          return { cells: [g.name, ...counts.map((n) => pct(n, total)), total.toLocaleString()], sort: [index === 0 ? "" : g.name, ...counts.map((n) => (total ? n / total : 0)), total] };
        }))));
  }

  // By teacher group
  const groupCard = teacherGroups(shown, settings);
  if (groupCard) page.append(groupCard);
  return page;
}

/// How many 1s, 2s, 3s, and 4s these look-fors received.
/// Teachers' averages in four bands, lowest first (the app's ScoreMix.teacherBands).
export const teacherBands = ["Below 2", "2 to 2.49", "2.5 to 2.99", "3 or Higher"];

export function teacherBand(average) {
  const value = asShown(average);
  return value < 2 ? 0 : value < 2.5 ? 1 : value < 3 ? 2 : 3;
}

/// Each teacher once: how many teachers' averages across these observations fall in each band.
export function teacherBandCounts(observations) {
  const byTeacher = new Map();
  for (const o of observations) {
    const key = o.employeeID || o.teacher;
    if (!byTeacher.has(key)) byTeacher.set(key, []);
    byTeacher.get(key).push(o);
  }
  const counts = [0, 0, 0, 0];
  for (const list of byTeacher.values()) {
    const average = observationMetrics(list).average;
    if (average != null) counts[teacherBand(average)] += 1;
  }
  return counts;
}

/// Score Mix by Group's choices, in the app's order (ScoreMix.groupings), those the data has.
function mixGroupings(settings) {
  const base = Object.fromEntries(availableGroupings(settings).map((g) => [g.key, { key: g.key, title: g.title, value: (o) => groupValue(g, o, settings) }]));
  const lists = [
    Object.keys(settings.tierHistory ?? {}).length ? { key: "tier", title: "Teacher Tier", value: (o) => tierFor(o, settings) } : null,
    hasTeacherList(settings, "newTeachers") ? { key: "newTeacher", title: "New Teacher", value: (o) => newTeacherStatus(o, settings) } : null,
    hasTeacherList(settings, "tia") ? { key: "tia", title: "TIA Designation", value: (o) => tiaStatus(o, settings) } : null,
    hasTeacherList(settings, "doi") ? { key: "doi", title: "DOI", value: (o) => doiStatus(o, settings) } : null,
  ];
  return [base.district, base.campus, base.observer, base.gradeBand, base.grade, base.subject, ...lists].filter(Boolean);
}

export function countRatings(observations, names) {
  const counts = [0, 0, 0, 0];
  for (const o of observations) {
    for (const name of names) {
      const rating = o.scores[name];
      if (rating >= 1 && rating <= 4) counts[rating - 1] += 1;
    }
  }
  return counts;
}

/// "Aug 31 – Nov 27, 2026 · 960 observations" (DateSpanCaption in the app).
function dateSpan(observations) {
  const dates = observations.map((o) => o.date).filter(Boolean).sort((a, b) => a - b);
  if (!dates.length) return null;
  const options = { month: "short", day: "numeric", year: "numeric" };
  const first = dates[0].toLocaleDateString(undefined, options);
  const last = dates.at(-1).toLocaleDateString(undefined, options);
  return el("p", { className: "muted small" },
    `${first === last ? first : `${first} – ${last}`} · ${dates.length.toLocaleString()} ${dates.length === 1 ? "observation" : "observations"}`);
}

function tiles(observations, periods, grain) {
  const metrics = observationMetrics(observations);
  const averages = Object.entries(metrics.lookForAverages)
    .filter(([, v]) => v != null)
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  let biggest = null;
  if (periods.length >= 2) {
    const now = observationMetrics(periods.at(-1).observations).lookForAverages;
    const before = observationMetrics(periods.at(-2).observations).lookForAverages;
    for (const l of lookFors) {
      const a = now[l.name], b = before[l.name];
      if (a == null || b == null) continue;
      if (Math.abs(a - b) > Math.abs(biggest?.change ?? 0)) biggest = { name: l.name, change: a - b };
    }
  }
  const lowest = averages[0];
  const highest = averages.at(-1);
  return el("div", { className: "headline-row" },
    headline("Lowest Look-For", lowest ? format.score(lowest[1]) : "–",
      { caption: lowest ? `${lowest[0]} has the lowest average` : null }),
    el("div", { className: "tiles" },
      tile("Highest Look-For", highest ? format.score(highest[1]) : "–", { caption: highest?.[0] }),
      tile("% High Quality", format.percent(metrics.highQualityRate), { caption: "All Look-Fors" }),
      tile("Biggest Change", biggest ? signed(biggest.change) : "–",
        { caption: biggest ? `${biggest.name}, since ${shortName(periods.at(-2).period, grain)}` : null })));
}

/// Each look-for's average for each tier and for new and experienced teachers, below 3 in
/// orange; shown when tiers or the new teacher list are shared.
function teacherGroups(observations, settings) {
  const hasTiers = Object.keys(settings.tierHistory).length > 0;
  const hasNew = hasTeacherList(settings, "newTeachers");
  const hasTIA = hasTeacherList(settings, "tia");
  const hasDOI = hasTeacherList(settings, "doi");
  if (!hasTiers && !hasNew && !hasTIA && !hasDOI) return null;
  const groups = [];
  if (hasTiers) {
    const byTier = {};
    for (const o of observations) (byTier[tierFor(o, settings)] ??= []).push(o);
    const names = Object.keys(byTier).sort((a, b) => (a === "No Tier") - (b === "No Tier") || a.localeCompare(b, undefined, { numeric: true }));
    for (const name of names) groups.push({ name, observations: byTier[name] });
  }
  if (hasNew) {
    const withStatus = (status) => observations.filter((o) => newTeacherStatus(o, settings) === status);
    groups.push({ name: "New", observations: withStatus("New Teacher") });
    groups.push({ name: "Experienced", observations: withStatus("Experienced") });
    // All Districts: teachers of a district without a New Teacher list.
    const unknown = withStatus("Unknown");
    if (unknown.length) groups.push({ name: "Unknown", observations: unknown });
  }
  for (const [has, status] of [[hasTIA, tiaStatus], [hasDOI, doiStatus]]) {
    if (!has) continue;
    const by = {};
    for (const o of observations) (by[status(o, settings)] ??= []).push(o);
    Object.keys(by).sort(compareTeacherGroups).forEach((name) => groups.push({ name, observations: by[name] }));
  }
  const averages = groups.map((g) => observationMetrics(g.observations).lookForAverages);
  const rows = lookFors.map((l) => {
    const tints = {};
    averages.forEach((a, index) => { if (a[l.name] != null && asShown(a[l.name]) < 3) tints[index + 1] = "below"; });
    return { cells: [l.name, ...averages.map((a) => format.score(a[l.name] ?? null))], sort: [l.name, ...averages.map((a) => a[l.name] ?? -1)], tints };
  });
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Look-Fors by Teacher Group"),
      info("Each look-for's average for each tier (the tier in effect on the observation's date) and for new and experienced teachers. Below 3 is orange.")),
    dateSpan(observations),
    table([{ title: "Look-For" }, ...groups.map((g) => ({ title: g.name, numeric: true }))], rows));
}
