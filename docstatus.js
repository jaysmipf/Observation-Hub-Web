// Document Status and T-TESS Document Status (the app's DocumentStatusView): whether
// observations or evaluations reached teachers. Viewed %, days to view, the status mix, days
// from the observation to viewed, viewed over time, what's waiting (red after 5 school days),
// Not Released by Observer, and Document Status by <Group By>.

import { el, tile, headline, card, info, table, barChart, lineChart, chartBox, seriesColor, displayDate } from "./ui.js";
import { observationMetrics, format, buckets, routinePeriods, networkDays, holidayDays, holidaysFor, groupings, availableGroupings, groupValue, upTo, wholePercent } from "./metrics.js";
import { applyFilters, compareValues, togglePeriodRange, toggleValue, dimensions } from "./filters.js";
import { ttessMetrics, filteredTTESS } from "./ttess.js";
import { periodBar } from "./trends.js";
import { scopeOf, showingBar, showingHelp, everyDateNote, asOfToday } from "./showing.js";
import { median } from "./helpers.js";

/// "Viewed on …" → Viewed, "Viewable on …" → Released, Not Viewed, "Not Viewable" → Not Released.
export function documentState(item) {
  const value = (item.documentStatus ?? "").trim().toLowerCase();
  if (value.startsWith("viewed")) return "viewed";
  if (value.startsWith("viewable")) return "released";
  if (value.startsWith("not viewable")) return "notReleased";
  return "unknown";
}

const stateNames = { viewed: "Viewed", released: "Released, Not Viewed", notReleased: "Not Released", unknown: "Not Set" };
/// Donut colors in the app's order: the chart palette by status (DocumentStatus.allCases).
const stateOrder = ["viewed", "released", "notReleased", "unknown"];

/// The date in "Viewed on 11/12/2026" or "Viewable on …".
function statusDate(item) {
  const match = /on\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i.exec(item.documentStatus ?? "");
  if (!match) return null;
  const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
  return new Date(year, Number(match[1]) - 1, Number(match[2]));
}

/// School days from the observation to the teacher viewing it.
export function daysToView(item, allHolidays) {
  if (documentState(item) !== "viewed" || !item.date) return null;
  const viewed = statusDate(item);
  const holidays = holidaysFor(item.school, allHolidays);
  return viewed ? Math.max(networkDays(item.date, viewed, holidays) - 1, 0) : null;
}

const dayBuckets = ["Same day", "1", "2", "3", "4", "5–9", "10+"];
const bucketFor = (days) => (days <= 0 ? 0 : days <= 4 ? days : days <= 9 ? 5 : 6);
/// The share of viewed items opened within 2 school days: out of those with a viewed date, so the
/// tile, the chart, and the table by group all agree. Null when nothing has been viewed.
export const withinTwoDays = (list) => (list.length ? list.filter((d) => d <= 2).length / list.length : null);
const days = (v) => (v == null ? "–" : upTo(v));

export function documentStatusPage({ data, view, setView, ttess = false }) {
  const { settings } = data;
  // Everything in the filters: the waiting lists and the two tiles that count them, as of today.
  const everything = ttess ? filteredTTESS(data, { withUnreleased: true })
    // This page tracks release, so it keeps unreleased items even when they're hidden elsewhere.
    : applyFilters(data.observations, settings, null, { withUnreleased: true });
  // What the numbers and breakdowns cover (T-TESS: everything).
  const scope = ttess ? null : scopeOf(applyFilters(data.observations, settings), settings, view);
  const items = ttess ? everything : everything.filter((i) => scope.contains(i.date));
  const noun = ttess ? "evaluation" : "observation";
  const nouns = `${noun}s`;
  const holidays = holidayDays(settings);
  const today = new Date();
  const counts = { viewed: 0, released: 0, notReleased: 0, unknown: 0 };
  items.forEach((item) => { counts[documentState(item)] += 1; });
  const waiting = (state) => everything.filter((i) => documentState(i) === state);
  const asOfTodayCaption = ttess ? undefined : { caption: "As of today" };
  const waitingNote = () => (ttess ? null : everyDateNote(asOfToday));
  const viewDays = items.map((item) => daysToView(item, holidays)).filter((d) => d != null);
  const histogram = dayBuckets.map(() => 0);
  viewDays.forEach((d) => { histogram[bucketFor(d)] += 1; });
  const waited = (date, campus) => (date ? Math.max(networkDays(date, today, holidaysFor(campus, holidays)) - 1, 0) : null);

  // Tiles
  const total = Math.max(items.length, 1);
  const page = el("div", {},
    ttess ? null : showingBar(view, setView, settings, { caption: scope.caption,
      explanation: `The numbers and breakdowns cover ${showingHelp(view)}. Not Released and Released, Not Viewed are still waiting, so they always count every observation in the filters, as of today. Viewed Over Time shows every date in the filters, one point per ${view.grain === "pmRoutine" ? "PM Routine" : view.grain}.` }),
    el("div", { className: "headline-row" },
      headline("Viewed", format.percent(counts.viewed / total), { caption: `Share of ${nouns} the teacher has opened` }),
      el("div", { className: "tiles" },
        tile("Median Days to View", days(median(viewDays))),
        tile("Viewed Within 2 Days", format.percent(withinTwoDays(viewDays))),
        tile("Released, Not Viewed", waiting("released").length.toLocaleString(), asOfTodayCaption),
        tile("Not Released", waiting("notReleased").length.toLocaleString(), asOfTodayCaption))));

  // Status donut and days-to-view histogram
  const shown = Object.keys(counts).filter((k) => counts[k] > 0);
  page.append(el("div", { className: "card-grid two" },
    card("Status", chartBox({
      label: "Status",
      numbers: { kind: "donut", always: true },
      chart: {
        type: "doughnut",
        data: { labels: shown.map((k) => stateNames[k]), datasets: [{ data: shown.map((k) => counts[k]), backgroundColor: shown.map((k) => seriesColor(stateOrder.indexOf(k))) }] },
        options: {
          maintainAspectRatio: false,
          plugins: {
            legend: { position: "bottom" },
            tooltip: { callbacks: { label: (item) => `${item.label}: ${item.parsed.toLocaleString()} (${wholePercent(item.parsed / total)})` } },
          },
        },
      },
    })),
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, `School Days from ${noun[0].toUpperCase() + noun.slice(1)} to Viewed`),
        info(`How many school days passed between the ${noun} and the teacher opening it, for those viewed. Holidays and weekends don't count.`)),
      barChart(dayBuckets, histogram, { label: "Viewed", byName: true }))));

  // Viewed over time
  const routines = routinePeriods(settings);
  const periods = buckets(everything, view.grain, routines);
  const select = (index) => { togglePeriodRange(periods[index].period); setView({}); };
  const viewedShare = (list) => (list.length ? list.filter((i) => documentState(i) === "viewed").length / list.length : null);
  const withinTwoShare = (list) => withinTwoDays(list.map((i) => daysToView(i, holidays)).filter((d) => d != null));
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Viewed Over Time"),
      info(`For ${nouns} in each ${view.grain === "pmRoutine" ? "PM Routine" : view.grain}: the share the teacher has viewed, and the share of viewed ones opened within 2 school days. Recent periods rise as teachers catch up.`)),
    !ttess ? null : periodBar(view.grain, null, null, setView, routines.length > 0, "Choose how Viewed Over Time groups dates."),
    lineChart(periods.map((b) => b.period.label), [
      { name: "Viewed", values: periods.map((b) => viewedShare(b.observations)) },
      { name: "Viewed Within 2 Days", values: periods.map((b) => withinTwoShare(b.observations)) },
    ], { kind: "percent", label: "Viewed Over Time", onSelect: select })));

  // Waiting lists
  const scoreColumns = ttess
    ? [{ title: "Average Rating", numeric: true }, { title: "Dimensions Rated", numeric: true }]
    : [{ title: "Observation Average", numeric: true }, { title: "Look-Fors per Observation", numeric: true }];
  const scoreCells = (item) => {
    if (ttess) {
      const m = ttessMetrics([item]);
      return [format.score(m.average), format.whole(m.dimensionsPerEvaluation)];
    }
    const m = observationMetrics([item]);
    return [format.score(m.average), format.whole(m.lookForsPerObservation)];
  };
  const shortDate = displayDate;
  const lateTint = (waitedDays, index) => (waitedDays != null && waitedDays > 5 ? { [index]: "late" } : {});
  const dateTitle = ttess ? "Evaluated" : "Observed";

  const notReleased = waiting("notReleased").map((i) => ({ item: i, waited: waited(i.date, i.school) }))
    .sort((a, b) => (b.waited ?? 0) - (a.waited ?? 0));
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Not Released"),
      info(`${nouns[0].toUpperCase() + nouns.slice(1)} teachers can't see yet, oldest first. School Days is the time since the ${noun}; red after 5.`)),
    waitingNote(),
    notReleased.length
      ? table([{ title: dateTitle }, { title: "Teacher" }, { title: "Campus" }, { title: "Observer" }, ...scoreColumns, { title: "School Days", numeric: true }],
        notReleased.map(({ item, waited: w }) => ({
          cells: [shortDate(item.date), item.teacher, item.school, item.observer, ...scoreCells(item), w == null ? "–" : String(w)],
          sort: [item.date?.getTime() ?? 0, item.teacher, item.school, item.observer, 0, 0, w ?? -1],
          tints: lateTint(w, 6),
        })))
      : el("p", { className: "muted" }, `Every ${noun} in these filters has been released.`)));

  // Not released by observer
  const byObserver = new Map();
  for (const { item, waited: w } of notReleased) {
    const entry = byObserver.get(item.observer) ?? { count: 0, oldest: 0 };
    entry.count += 1;
    entry.oldest = Math.max(entry.oldest, w ?? 0);
    byObserver.set(item.observer, entry);
  }
  if (byObserver.size) {
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Not Released by Observer"),
        info(`How many ${nouns} each observer hasn't released yet, and how long the oldest has waited.`)),
      waitingNote(),
      table([{ title: "Observer" }, { title: "Not Released", numeric: true }, { title: "Oldest (School Days)", numeric: true }],
        [...byObserver].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
          .map(([name, e]) => ({ cells: [name, e.count.toLocaleString(), String(e.oldest)], sort: [name, e.count, e.oldest], tints: lateTint(e.oldest, 2) })))));
  }

  const released = waiting("released").map((i) => ({ item: i, released: statusDate(i), waited: waited(statusDate(i), i.school) }))
    .sort((a, b) => (b.waited ?? 0) - (a.waited ?? 0));
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Released, Not Viewed"),
      info(`Released to teachers but not opened yet, oldest first. School Days is the time since it was released; red after 5.`)),
    waitingNote(),
    released.length
      ? table([{ title: "Released" }, { title: dateTitle }, { title: "Teacher" }, { title: "Campus" }, { title: "Observer" }, ...scoreColumns, { title: "School Days", numeric: true }],
        released.map(({ item, released: r, waited: w }) => ({
          cells: [shortDate(r), shortDate(item.date), item.teacher, item.school, item.observer, ...scoreCells(item), w == null ? "–" : String(w)],
          sort: [r?.getTime() ?? 0, item.date?.getTime() ?? 0, item.teacher, item.school, item.observer, 0, 0, w ?? -1],
          tints: lateTint(w, 7),
        })))
      : el("p", { className: "muted" }, `Nothing is waiting to be viewed.`)));

  page.append(groupTable(items, settings, view, setView, nouns, holidays));
  return page;
}

/// Document Status by <Group By>, with a Grand Total.
function groupTable(items, settings, view, setView, nouns, holidays) {
  const grouping = availableGroupings(settings).find((g) => g.key === view.grouping) ?? groupings[0];
  const groups = new Map();
  for (const item of items) {
    const name = groupValue(grouping, item, settings);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  const row = (name, list, total = false) => {
    const viewed = list.filter((i) => documentState(i) === "viewed").length;
    const d = list.map((i) => daysToView(i, holidays)).filter((v) => v != null);
    const viewedShare = list.length ? viewed / list.length : null;
    const withinTwo = withinTwoDays(d);
    const released = list.filter((i) => documentState(i) === "released").length / Math.max(list.length, 1);
    const notReleased = list.filter((i) => documentState(i) === "notReleased").length / Math.max(list.length, 1);
    return {
      cells: [name, list.length.toLocaleString(), format.percent(viewedShare), format.percent(released), format.percent(notReleased), format.percent(withinTwo), days(median(d))],
      sort: [name, list.length, viewedShare ?? -1, released, notReleased, withinTwo ?? -1, median(d) ?? -1],
      // More than 10% not yet released is red, like the app.
      tints: notReleased > 0.1 ? { 4: "late" } : {},
      total,
    };
  };
  const names = [...groups.keys()].sort((a, b) => compareValues(grouping.key, a, b));
  const picker = el("select", { "aria-label": "Group By", onChange: (e) => setView({ grouping: e.target.value }) },
    availableGroupings(settings).map((g) => el("option", { value: g.key, selected: g.key === grouping.key }, g.title)));
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, `Document Status by ${grouping.title}`), el("label", { className: "check" }, "Group By", picker)),
    table([{ title: grouping.title }, { title: nouns[0].toUpperCase() + nouns.slice(1), numeric: true }, { title: "Viewed", numeric: true },
      { title: "Released, Not Viewed", numeric: true }, { title: "Not Released", numeric: true },
      { title: "Viewed Within 2 Days", numeric: true }, { title: "Median Days to View", numeric: true }],
      [...names.map((n) => ({
        ...row(n, groups.get(n)),
        onSelect: dimensions.some((d) => d.key === grouping.key) ? () => { toggleValue(grouping.key, n); setView({}); } : null,
        hint: `Filter to ${n}`,
      })), row("Grand Total", items, true)]));
}
