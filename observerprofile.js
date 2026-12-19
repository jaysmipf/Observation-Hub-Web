// Observer Profile / My Profile (the app's ObserverProfileView for viewers): one observer's
// observations compared with everyone in this person's data (3+ other observers, 10
// observations), the teachers they visit, when they observe, action steps, feedback
// follow-through, and their T-TESS. Shown when the district gave this person My Profile (locked
// to that observer) or Can See Observer Profiles. Only the date filter applies.

import { el, tile, headline, info, table, lineChart, ratingMixChart, barChart } from "./ui.js";
import { observationMetrics, format, buckets, routinePeriods, shortName, addDays, startOfDay } from "./metrics.js";
import { applyFilters } from "./filters.js";
import { firstLast, displayName } from "./names.js";
import { periodBar } from "./trends.js";
import { ttessMetrics, filteredTTESS } from "./ttess.js";
import { documentState } from "./docstatus.js";
import { followThroughRows, cycleRecord } from "./cycles.js";
import { hasEnough, scoreCounts, lookForBars, ttessSection, lowerFirst } from "./campusprofile.js";
import { timeOfDayGrid, startHour } from "./timeofday.js";

const same = (a, b) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/// Whether this person can open the page, and which observer it's locked to (My Profile).
export function observerAccess(data) {
  const access = data.myAccess;
  if (!access || (!access.observer && !access.canSeeObserverProfiles)) return null;
  return { locked: access.canSeeObserverProfiles ? null : displayName(access.observer ?? ""), title: access.canSeeObserverProfiles ? "Observer Profile" : "My Profile" };
}

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

/// Items per Monday–Sunday week, for "Observations per Week".
function perWeek(items) {
  const counts = new Map();
  for (const item of items) {
    if (!item.date) continue;
    const start = startOfDay(item.date);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    counts.set(start.getTime(), (counts.get(start.getTime()) ?? 0) + 1);
  }
  const keys = [...counts.keys()].sort((a, b) => a - b);
  const weeks = [];
  for (let week = keys[0]; keys.length && week <= keys.at(-1); week = addDays(new Date(week), 7).getTime()) weeks.push(week);
  return { labels: weeks.map((w) => new Date(w).toLocaleDateString(undefined, { month: "short", day: "numeric" })), values: weeks.map((w) => counts.get(w) ?? 0) };
}

function byWeekday(items) {
  const counts = weekdays.map(() => 0);
  for (const item of items) if (item.date && item.date.getDay() >= 1 && item.date.getDay() <= 5) counts[item.date.getDay() - 1] += 1;
  return counts;
}

export function observerProfilePage({ data, view, setView, openTeacher }) {
  const { settings } = data;
  const access = observerAccess(data);
  if (!access) {
    return el("p", { className: "muted" }, data.myAccess && "observer" in data.myAccess
      ? "Your profile (My Profile) appears here once there are observations by you."
      : "Observer profiles aren't part of your roles.");
  }
  const pool = applyFilters(data.observations, settings, null, { datesOnly: true });
  const ttessPool = filteredTTESS(data, { datesOnly: true });
  const names = [...new Set([...data.observations, ...data.ttess].map((o) => o.observer).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const observer = access.locked ?? names.find((n) => n === view.profileObserver);

  const picker = access.locked ? null : el("label", { className: "check" }, "Observer",
    el("select", { "aria-label": "Observer", onChange: (e) => setView({ profileObserver: e.target.value }) },
      el("option", { value: "", selected: !observer, disabled: true }, "Choose an observer…"),
      names.map((n) => el("option", { value: n, selected: n === observer }, n))));
  if (!observer) {
    return el("section", { className: "card" }, el("h3", {}, "Choose an Observer"),
      el("p", { className: "muted" }, "See one observer's observations, scores compared with everyone's, the teachers they visit, and their feedback follow-through."), picker);
  }

  const mine = pool.filter((o) => same(o.observer, observer)).sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
  const evaluations = ttessPool.filter((e) => same(e.observer, observer));
  const metrics = observationMetrics(mine);
  const label = "Everyone in Your Data";
  const comparison = hasEnough(pool, (o) => same(o.observer, observer), (o) => o.observer)
    ? { label, shortLabel: "Everyone", metrics: observationMetrics(pool), counts: scoreCounts(pool) } : null;
  const routines = routinePeriods(settings);
  const periods = buckets(mine, view.grain, routines);

  // Header: leader listings, main campus, and how many campuses
  const campusCounts = new Map();
  for (const o of [...mine, ...evaluations]) campusCounts.set(o.school, (campusCounts.get(o.school) ?? 0) + 1);
  const mainCampus = [...campusCounts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const leads = settings.leaders.filter((l) => same(displayName(l.name), observer));
  const headerParts = [];
  if (leads.length) headerParts.push(`Campus Leader at ${leads.map((l) => `${l.campus}${(l.timeShare ?? 1) < 1 ? " (half time)" : ""}`).join(", ")}`);
  if (mainCampus) headerParts.push(campusCounts.size > 1 ? `Mostly ${mainCampus} · ${campusCounts.size} campuses` : mainCampus);
  const page = el("div", {},
    el("div", { className: "profile-header" },
      el("div", {}, el("h3", { className: "profile-name" }, firstLast(observer)), el("div", { className: "muted" }, headerParts.join(" · "))),
      picker),
    periodBar(view.grain, null, null, setView, routines.length > 0,
      `Tiles cover every date in the filters; their changes compare the latest ${view.grain === "pmRoutine" ? "PM Routine" : view.grain} with the one before. Comparisons are with every observer in the data shared with you.`),
    el("h2", { className: "section-heading" }, "Observations"));

  // Tiles
  const now = periods.length ? observationMetrics(periods.at(-1).observations) : null;
  const before = periods.length > 1 ? observationMetrics(periods.at(-2).observations) : null;
  const since = periods.length > 1 ? `since ${shortName(periods.at(-2).period, view.grain)}` : "";
  const change = (key, text, colored = true) => (now && before ? { now: now[key], before: before[key], text, colored, since } : null);
  const points = (v) => `${(v * 100).toFixed(1)} pts`;
  const signed = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
  // The last 12 periods of each quality measure, for the tiles' sparklines (like the app's profiles).
  const recent = periods.slice(-12).map((b) => observationMetrics(b.observations));
  const spark = (key) => recent.map((r) => r[key]);
  const tiles = [
    tile("Observations", metrics.count.toLocaleString(), { change: change("count", (v) => Math.round(v).toLocaleString(), false) }),
    tile("High Quality", format.percent(metrics.highQualityRate), { caption: comparison ? `Everyone: ${format.percent(comparison.metrics.highQualityRate)}` : null, change: change("highQualityRate", points), spark: spark("highQualityRate") }),
    tile("% With Action Step", format.percent(metrics.actionStepRate), { caption: comparison ? `Everyone: ${format.percent(comparison.metrics.actionStepRate)}` : null, change: change("actionStepRate", points), spark: spark("actionStepRate") }),
  ];
  if (mine.some((o) => o.documentStatus)) {
    tiles.push(tile("Not Released", mine.filter((o) => documentState(o) === "notReleased").length.toLocaleString(), { caption: "Not yet seen by teachers" }));
  }
  tiles.push(tile("Teachers Observed", new Set(mine.map((o) => o.employeeID || o.teacher)).size.toLocaleString()));
  page.append(el("div", { className: "headline-row" },
    headline("Observation Average", format.score(metrics.average), {
      caption: comparison && metrics.average != null && comparison.metrics.average != null
        ? `${signed(metrics.average - comparison.metrics.average)} vs. Everyone` : "Across every look-for scored, on the 1–4 scale",
      change: change("average", (v) => v.toFixed(2)),
      spark: spark("average"),
    }),
    el("div", { className: "tiles" }, tiles)));

  if (!mine.length) {
    page.append(el("p", { className: "muted" }, "No observations by this observer in these dates."));
  } else {
    page.append(el("div", { className: "card-grid two" },
      el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Average Over Time"), info("The observer's average in each period, on the 1–4 scale.")),
        lineChart(periods.map((b) => b.period.label), [{ name: "Average", values: periods.map((b) => observationMetrics(b.observations).average) }], { label: "Average Over Time" })),
      el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Look-Fors"),
          info(`Each look-for's average across this observer's observations.${comparison ? ` ▼ marks ${lowerFirst(comparison.label)}.` : ""}`)),
        lookForBars(metrics.lookForAverages, comparison?.metrics.lookForAverages, comparison?.label))));
    const weekly = perWeek(mine);
    page.append(el("div", { className: "card-grid two" },
      el("section", { className: "card" }, el("h3", {}, "Observations per Week"), barChart(weekly.labels, weekly.values, { label: "Observations" })),
      el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "When They Observe"),
          info("How many of these observations began in each hour of each school day, darker for more, with each day's total. An observer who only visits at the same times sees only part of each teacher's day. Without begin times, it shows each day's count.")),
        // Days and hours when the files have begin times; days alone otherwise.
        mine.some((o) => startHour(o) != null) ? timeOfDayGrid(mine) : barChart(weekdays.map((d) => d.slice(0, 3)), byWeekday(mine), { label: "Observations" }))));
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Score Mix"), info(`The share of 1s, 2s, 3s, and 4s this observer gave${comparison ? `, next to ${lowerFirst(comparison.label)}` : ""}.`)),
      ratingMixChart([{ name: "This Observer", counts: scoreCounts(mine) }, ...(comparison ? [{ name: comparison.label, counts: comparison.counts }] : [])], { label: "Score Mix" })));

    // Most-assigned action steps and feedback follow-through
    const steps = new Map();
    for (const o of mine) for (const s of [...o.actionSteps.map((x) => x.name), ...(o.nextActionStep ? [o.nextActionStep] : [])]) steps.set(s, (steps.get(s) ?? 0) + 1);
    const top = [...steps].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10);
    const cycles = data.cycles.filter((raw) => same(cycleRecord(raw, settings).observer, observer));
    const followThrough = followThroughRows(mine, cycles, settings, documentState);
    page.append(el("div", { className: "card-grid two" },
      el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Action Steps"), info("The action steps this observer assigned most (top 10).")),
        top.length ? table([{ title: "Action Step" }, { title: "Times Assigned", numeric: true }, { title: "% of Observations", numeric: true }],
          top.map(([name, count]) => ({ cells: [name, count.toLocaleString(), format.percent(count / mine.length)], sort: [name, count, count] })))
          : el("p", { className: "muted" }, "No action steps assigned in these dates.")),
      el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Feedback Follow-Through"), info("Whether this observer's observations reached teachers, and the status of their feedback cycle records.")),
        followThrough.length ? table([{ title: "Status" }, { title: "Count", numeric: true }, { title: "Share", numeric: true }], followThrough)
          : el("p", { className: "muted" }, "Nothing to show yet."))));
  }

  // T-TESS, compared with every evaluator
  if (evaluations.length) {
    const ttessComparison = hasEnough(ttessPool, (e) => same(e.observer, observer), (e) => e.observer)
      ? { label, shortLabel: "Everyone", metrics: ttessMetrics(ttessPool) } : null;
    page.append(...ttessSection(evaluations, ttessComparison, "This Observer", view, null, routines));
    const weekly = perWeek(evaluations);
    page.append(el("div", { className: "card-grid two" },
      el("section", { className: "card" }, el("h3", {}, "Evaluations per Week"), barChart(weekly.labels, weekly.values, { label: "Evaluations" })),
      el("section", { className: "card" }, el("h3", {}, "When They Evaluate"), barChart(weekdays.map((d) => d.slice(0, 3)), byWeekday(evaluations), { label: "Evaluations" }))));
  }

  // Teachers they observed or evaluated
  const teachers = new Map();
  const entry = (item) => {
    const key = item.employeeID || item.teacher;
    if (!teachers.has(key)) teachers.set(key, { key, name: item.teacher, campus: item.school, observations: [], evaluations: [] });
    return teachers.get(key);
  };
  mine.forEach((o) => entry(o).observations.push(o));
  evaluations.forEach((e) => entry(e).evaluations.push(e));
  if (teachers.size) {
    const latest = (list) => list.reduce((max, o) => (o.date && (!max || o.date > max) ? o.date : max), null);
    const short = (d) => (d ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "–");
    const withTTESS = evaluations.length > 0;
    const columns = [{ title: "Teacher" }, { title: "Campus" }, { title: "Observations", numeric: true }, { title: "Average", numeric: true }, { title: "Last Observed", numeric: true }];
    if (withTTESS) columns.push({ title: "T-TESS", numeric: true }, { title: "Average Rating", numeric: true });
    page.append(el("h2", { className: "section-heading" }, "Observer Details"),
      el("section", { className: "card" }, el("h3", {}, "Teachers Observed"),
        table(columns, [...teachers.values()].sort((a, b) => a.name.localeCompare(b.name)).map((t) => {
          const m = observationMetrics(t.observations);
          const tm = ttessMetrics(t.evaluations);
          const cells = [t.name, t.campus, t.observations.length.toLocaleString(), format.score(m.average), short(latest(t.observations))];
          const sort = [t.name, t.campus, t.observations.length, m.average ?? -1, latest(t.observations)?.getTime() ?? 0];
          if (withTTESS) { cells.push(t.evaluations.length.toLocaleString(), format.score(tm.average)); sort.push(t.evaluations.length, tm.average ?? -1); }
          return { cells, sort, onSelect: () => openTeacher(t.key), hint: `Open ${t.name}'s profile` };
        }))));
  }
  return page;
}
