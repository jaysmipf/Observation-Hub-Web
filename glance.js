// At a Glance (the app's AtAGlanceView): one card per page with its headline number, for the dates
// Showing covers, so a card's number is its page's. Clicking a card opens its page. Only pages this person can open get a card.

import { el } from "./ui.js";
import { observationMetrics, format, groupings, availableGroupings, groupValue, networkDays, holidayDays, holidaysFor, delayedAlert, upTo, shortName } from "./metrics.js";
import { applyFilters } from "./filters.js";
import { ttessMetrics, filteredTTESS, dimensionList } from "./ttess.js";
import { documentState } from "./docstatus.js";
import { cycleRecord, cycleStatus, filteredRecords } from "./cycles.js";
import { scopeOf, showingBar, showingHelp } from "./showing.js";
import { leaderBoardGlance } from "./leaderboard.js";
import { otherBoardDates, shownBoard } from "./sample.js";
import { weeklyGoalCard } from "./settings.js";
import { median } from "./helpers.js";

const empty = { value: "–", caption: "Nothing to show for these filters" };
const plural = (count, one, many) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

/// "Viewed by teachers" with the median days to view and how many aren't released.
/// `waiting`: every item in the filters: those not released are counted as of today.
function documentGlance(items, settings, caption, waiting) {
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
  const notReleased = waiting.filter((i) => documentState(i) === "notReleased").length;
  return {
    value: format.percent(viewed.length / items.length),
    caption,
    detail: `Median ${m == null ? "–" : upTo(m)} ${m === 1 ? "school day" : "school days"} to view · ${notReleased.toLocaleString()} not released as of today`,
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
  const s = scopeOf(observations, settings, view);
  // T-TESS pages cover the latest period with evaluations, so their cards do; one that isn't the period named above says so.
  const t = scopeOf(filteredTTESS(data), settings, view, "evaluations");
  const scopedTTESS = t.observations;
  const from = t.period && t.period.start.getTime() !== s.period?.start.getTime() ? ` · from ${shortName(t.period, grain)}` : "";
  // Like the pages, the Document Status cards count unreleased items even when they're hidden elsewhere.
  const inScope = (scope, list) => list.filter((item) => scope.contains(item.date));
  const dated = (glance) => (glance.detail ? { ...glance, detail: glance.detail + from } : glance);

  const cards = {
    leaderBoard: () => {
      const board = shownBoard(data.ranking, view, settings, view.boardRanking === "campusTotal" ? "campusTotal" : "perLeader");
      if (!board) return empty;
      // Its page's Other Dates, when they're in use.
      if (otherBoardDates(view, settings)) {
        return board.schoolDays === 0 ? { value: "–", caption: `No school days ${board.name}` } : leaderBoardGlance(board, data.boardAccess, board.name);
      }
      // Like its page, the board follows only the dates in the filters; when the other filters leave a different latest period, name the board's.
      return leaderBoardGlance(board, data.boardAccess, view.allDates || s.start?.getTime() === board.start * 1000 ? s.name : `(${board.label})`);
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
    documentStatus: () => {
      const all = applyFilters(data.observations, settings, null, { withUnreleased: true });
      return documentGlance(inScope(s, all), settings, "Viewed by teachers", all);
    },
    feedbackCycles: () => {
      const holidays = holidayDays(settings);
      // Work still to do, so every cycle in the filters counts, like the page: only this week's would hide the ones waiting longest.
      // The shared filters the Feedback Cycles page uses: Campus, Grade, Day of Week, dates, and hidden campuses.
      const records = filteredRecords(data.cycles.map((raw) => cycleRecord(raw, settings)), settings, {}, []);
      if (!records.length) return { value: "–", caption: "No feedback cycles for these filters" };
      const statuses = records.map((r) => cycleStatus(r, holidays));
      const delayed = statuses.filter((x) => x.endsWith("Delayed")).length;
      const complete = statuses.filter((x) => x === "Complete").length / records.length;
      return { value: delayed.toLocaleString(), caption: "Waiting on feedback or a follow-up, as of today", detail: `${plural(records.length, "feedback cycle", "feedback cycles")} · ${format.percent(complete)} complete`, alert: delayed > 0 ? { kind: "late", text: delayedAlert() } : null };
    },
    ttessTrends: () => {
      if (!scopedTTESS.length) return { value: "–", caption: "No T-TESS evaluations for these filters" };
      const m = ttessMetrics(scopedTTESS);
      return { value: format.percent(m.proficientShare), caption: "T-TESS evaluations averaging Proficient or above", detail: `${plural(m.count, "evaluation", "evaluations")} · average ${format.score(m.average)} of 5${from}` };
    },
    ttessDimensions: () => {
      const m = ttessMetrics(scopedTTESS);
      const sorted = dimensionList.filter((d) => m.dimensionAverages[d.code] != null).map((d) => [d, m.dimensionAverages[d.code]])
        .sort((a, b) => a[1] - b[1] || a[0].code.localeCompare(b[0].code));
      if (!sorted.length) return empty;
      return { value: format.score(sorted[0][1]), caption: `Lowest: ${sorted[0][0].title}`, detail: `Highest: ${sorted.at(-1)[0].title} (${format.score(sorted.at(-1)[1])})${from}` };
    },
    ttessDataTable: () => dated(groupGlance(scopedTTESS, settings, view, (list) => ttessMetrics(list).average)),
    ttessDocumentStatus: () => {
      const all = filteredTTESS(data, { withUnreleased: true });
      return dated(documentGlance(inScope(t, all), settings, "T-TESS evaluations viewed by teachers", all));
    },
  };

  // The Leader Board card leads the Observations cards (a section of its own left one card beside
  // a wide empty space), like the app.
  const sections = [
    ["Observation Data", [["leaderBoard", "Leader Board"], ["trends", "Trends"], ["lookFors", "Look-Fors"], ["dataTable", "Data Table"], ["documentStatus", "Document Status"], ["feedbackCycles", "Feedback Cycles"]]],
    ["T-TESS Data", [["ttessTrends", "T-TESS Trends"], ["ttessDimensions", "T-TESS Dimensions"], ["ttessDataTable", "T-TESS Data Table"], ["ttessDocumentStatus", "T-TESS Document Status"]]],
  ];
  const page = el("div", {},
    weeklyGoalCard(data),
    showingBar(view, setView, settings, { caption: s.caption,
      explanation: `The cards cover ${showingHelp(view)}, and so does each page you open from here. Work still to do (feedback cycles waiting, documents not released) always counts everything in the filters, as of today. T-TESS cards use the latest ${grain === "pmRoutine" ? "PM Routine" : grain} with evaluations, and the Leader Board any Other Dates chosen on its page.` }));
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

