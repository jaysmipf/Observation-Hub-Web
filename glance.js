// At a Glance (the app's AtAGlanceView): one card per page with its headline number, for the
// latest week, month, or PM Routine with observations (or the filters' date range when one is
// chosen). Clicking a card opens its page. Only pages this person can open get a card.

import { el } from "./ui.js";
import { observationMetrics, format, buckets, routinePeriods, periodDates, shortName, groupings, availableGroupings, groupValue, networkDays, holidayDays, holidaysFor, grainNames, delayedAlert, upTo } from "./metrics.js";
import { applyFilters, filters, rangeTitle } from "./filters.js";
import { ttessMetrics, filteredTTESS, dimensionList } from "./ttess.js";
import { documentState } from "./docstatus.js";
import { cycleRecord, cycleStatus, filteredRecords } from "./cycles.js";
import { periodBar } from "./trends.js";
import { weeklyGoalCard } from "./settings.js";

/// What the cards cover: the filters' date range when one is chosen, otherwise the latest
/// period with observations (GlanceScope in the app).
function scope(observations, settings, grain) {
  if (filters.range.kind !== "all") {
    const title = rangeTitle(settings, observations);
    return { observations, contains: () => true, name: "these dates", caption: `${title} · the date range in the filters` };
  }
  const periods = buckets(observations, grain, routinePeriods(settings));
  const latest = periods.at(-1);
  if (!latest) return { observations: [], contains: () => false, name: "", caption: "No observations for these filters" };
  const previous = periods.length > 1 ? periods.at(-2) : null;
  const now = new Date();
  const current = latest.period.start <= now && now < latest.period.end;
  let caption;
  if (grain === "pmRoutine") caption = `${latest.period.label} · ${periodDates(latest.period)}`;
  else if (grain === "week") caption = `${current ? "This Week" : "Week"} · ${periodDates(latest.period)}`;
  else caption = current ? `This Month · ${periodDates(latest.period)}` : periodDates(latest.period);
  if (previous) caption += `, compared with ${shortName(previous.period, grain)}`;
  const name = grain === "week" ? (current ? "this week" : "that week") : grain === "month" ? (current ? "this month" : latest.period.label) : latest.period.label;
  return {
    observations: latest.observations,
    previous,
    contains: (date) => date != null && date >= latest.period.start && date < latest.period.end,
    name,
    caption,
  };
}

const empty = { value: "–", caption: "Nothing to show for these filters" };
const plural = (count, one, many) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/// "Viewed by teachers" with the median days to view and how many aren't released.
function documentGlance(items, settings, caption) {
  if (!items.length) return empty;
  const holidays = holidayDays(settings);
  const viewed = items.filter((i) => documentState(i) === "viewed");
  const days = viewed.map((i) => {
    const match = /on\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i.exec(i.documentStatus);
    if (!match || !i.date) return null;
    const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
    return Math.max(networkDays(i.date, new Date(year, Number(match[1]) - 1, Number(match[2])), holidaysFor(i.school, holidays)) - 1, 0);
  }).filter((d) => d != null);
  const m = median(days);
  const notReleased = items.filter((i) => documentState(i) === "notReleased").length;
  return {
    value: format.percent(viewed.length / items.length),
    caption,
    detail: `Median ${m == null ? "–" : upTo(m)} ${m === 1 ? "school day" : "school days"} to view · ${notReleased.toLocaleString()} not released`,
  };
}

/// Highest and lowest group by an average, for the Data Table cards.
function groupGlance(list, settings, view, average) {
  const grouping = availableGroupings(settings).find((g) => g.key === view.grouping) ?? groupings[0];
  const groups = new Map();
  for (const item of list) {
    const name = groupValue(grouping, item, settings);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  const rows = [...groups].map(([name, items]) => ({ name, average: average(items) })).filter((r) => r.average != null)
    .sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));
  if (!rows.length) return empty;
  const group = grouping.title.toLowerCase();
  return {
    value: format.score(rows[0].average),
    caption: `Highest ${group}: ${rows[0].name}`,
    detail: `Lowest: ${rows.at(-1).name} (${format.score(rows.at(-1).average)}) · ${plural(rows.length, group, grouping.plural.toLowerCase())}`,
  };
}

export function atAGlancePage({ data, view, setView, openPage, isShown }) {
  const { settings } = data;
  const grain = view.grain;
  const observations = applyFilters(data.observations, settings);
  const s = scope(observations, settings, grain);
  const scopedTTESS = filteredTTESS(data).filter((e) => s.contains(e.date));
  // Like the pages, the Document Status cards count unreleased items even when they're hidden elsewhere.
  const released = (list) => list.filter((item) => s.contains(item.date));

  const cards = {
    leaderBoard: () => {
      const board = data.ranking?.boards?.find((b) => b.grain === grainNames[grain] && b.ranking === (view.boardRanking === "campusTotal" ? "campusTotal" : "perLeader") && b.counts === "walkthroughs");
      if (!board) return empty;
      // The person's own campuses (campus users and coaches), else the campuses in their data.
      const mine = new Set(data.boardAccess?.ownCampuses?.length ? data.boardAccess.ownCampuses : data.observations.map((o) => o.school));
      // Best first; ties by name, so a redraw can't swap them.
      const list = board.campuses.filter((c) => mine.has(c.campus)).sort((a, b) => a.rank - b.rank || a.campus.localeCompare(b.campus));
      const total = board.campuses.length;
      if (!list.length) return { value: "–", caption: "Your campuses aren't on the board", detail: board.label };
      if (list.length === 1) return { value: `#${list[0].rank}`, caption: `${list[0].campus}, of ${total} campuses`, detail: board.label };
      const listed = list.slice(0, 3).map((c) => `${c.campus} #${c.rank}`).join(", ");
      if (list.length <= 3) {
        return { value: list.map((c) => `#${c.rank}`).join(" · "), caption: `Your ${list.length} campuses, of ${total} campuses`, detail: listed };
      }
      // Many campuses: how many are in the top half, then the best three.
      const topHalf = list.filter((c) => c.rank <= Math.floor((total + 1) / 2)).length;
      return { value: `${topHalf} of ${list.length}`, caption: `Your campuses in the top half, of ${total} campuses`, detail: `Best: ${listed} · + ${list.length - 3} more` };
    },
    trends: () => {
      const m = observationMetrics(s.observations);
      let detail = `Average ${format.score(m.average)} · High Quality ${format.percent(m.highQualityRate)}`;
      if (s.previous) {
        const change = m.count - s.previous.observations.length;
        detail += ` · ${change >= 0 ? "+" : ""}${change.toLocaleString()} since ${grain === "pmRoutine" ? s.previous.period.label : `last ${grain}`}`;
      }
      return { value: m.count.toLocaleString(), caption: `Observations ${s.name}`, detail };
    },
    lookFors: () => {
      const averages = Object.entries(observationMetrics(s.observations).lookForAverages).filter(([, v]) => v != null)
        .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
      if (!averages.length) return empty;
      return { value: format.score(averages[0][1]), caption: `${averages[0][0]}, the lowest look-for`, detail: `Highest: ${averages.at(-1)[0]} (${format.score(averages.at(-1)[1])})` };
    },
    dataTable: () => groupGlance(s.observations, settings, view, (list) => observationMetrics(list).average),
    documentStatus: () => documentGlance(released(applyFilters(data.observations, settings, null, { withUnreleased: true })), settings, "Viewed by teachers"),
    feedbackCycles: () => {
      const holidays = holidayDays(settings);
      // The shared filters the Feedback Cycles page uses: Campus, Grade, Day of Week, dates, and hidden campuses.
      const records = filteredRecords(data.cycles.map((raw) => cycleRecord(raw, settings)), settings, {}, [])
        .filter((r) => s.contains(r.observationDate));
      if (!records.length) return { value: "–", caption: "No feedback cycles for these filters" };
      const statuses = records.map((r) => cycleStatus(r, holidays));
      const delayed = statuses.filter((x) => x.endsWith("Delayed")).length;
      const complete = statuses.filter((x) => x === "Complete").length / records.length;
      return { value: delayed.toLocaleString(), caption: "Waiting on feedback or a follow-up", detail: `${plural(records.length, "feedback cycle", "feedback cycles")} · ${format.percent(complete)} complete`, alert: delayed > 0 ? { kind: "late", text: delayedAlert() } : null };
    },
    ttessTrends: () => {
      if (!scopedTTESS.length) return { value: "–", caption: `No T-TESS evaluations ${s.name}` };
      const m = ttessMetrics(scopedTTESS);
      return { value: format.percent(m.proficientShare), caption: "T-TESS evaluations averaging Proficient or above", detail: `${m.count.toLocaleString()} evaluations · average ${format.score(m.average)} of 5` };
    },
    ttessDimensions: () => {
      const m = ttessMetrics(scopedTTESS);
      const sorted = dimensionList.filter((d) => m.dimensionAverages[d.code] != null).map((d) => [d, m.dimensionAverages[d.code]])
        .sort((a, b) => a[1] - b[1] || a[0].code.localeCompare(b[0].code));
      if (!sorted.length) return empty;
      return { value: format.score(sorted[0][1]), caption: `Lowest: ${sorted[0][0].title}`, detail: `Highest: ${sorted.at(-1)[0].title} (${format.score(sorted.at(-1)[1])})` };
    },
    ttessDataTable: () => groupGlance(scopedTTESS, settings, view, (list) => ttessMetrics(list).average),
    ttessDocumentStatus: () => documentGlance(released(filteredTTESS(data, { withUnreleased: true })), settings, "T-TESS evaluations viewed by teachers"),
  };

  // The Leader Board card leads the Observations cards (a section of its own left one card beside
  // a wide empty space), like the app.
  const sections = [
    ["Observations", [["leaderBoard", "Leader Board"], ["trends", "Trends"], ["lookFors", "Look-Fors"], ["dataTable", "Data Table"], ["documentStatus", "Document Status"], ["feedbackCycles", "Feedback Cycles"]]],
    ["T-TESS", [["ttessTrends", "T-TESS Trends"], ["ttessDimensions", "T-TESS Dimensions"], ["ttessDataTable", "T-TESS Data Table"], ["ttessDocumentStatus", "T-TESS Document Status"]]],
  ];
  const page = el("div", {},
    weeklyGoalCard(data),
    periodBar(grain, null, null, setView, routinePeriods(settings).length > 0,
      "Each card covers the latest week, month, or PM Routine with observations. Choose a date range in the filters to cover those dates instead."),
    el("p", { className: "caption-line" }, s.caption));
  for (const [title, list] of sections) {
    const shown = list.filter(([key]) => isShown(key));
    if (!shown.length) continue;
    page.append(el("h2", { className: "section-heading" }, title),
      el("div", { className: "glance-grid" }, shown.map(([key, name]) => {
        const g = cards[key]();
        // The card's own text names it for screen readers (title, number, caption).
        return el("button", { type: "button", className: "glance-card", onClick: () => openPage(key) },
          el("div", { className: "glance-title" }, name, el("span", { className: "muted", "aria-hidden": "true" }, "›")),
          el("div", { className: "glance-value" }, g.value),
          el("div", { className: "muted" }, g.caption),
          g.detail ? el("div", { className: "muted small" }, g.detail) : null,
          // A signal under the number (the number itself stays neutral, like the app).
          g.alert ? el("div", { className: `tile-alert ${g.alert.kind}` },
            el("span", { className: "symbol", "aria-hidden": "true" }, g.alert.kind === "late" ? "◷" : "⚠︎"), g.alert.text) : null);
      })));
  }
  return page;
}

