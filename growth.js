// Teacher Growth and Observer Calibration (the app's TeacherGrowthView and
// ObserverCalibrationView, with TeacherTrend, ObserverCalibration, and TTESSCalibration).

import { el, tile, headline, card, info, table, ratingMixChart } from "./ui.js";
import { observationMetrics, format, buckets, routinePeriods, grains, yearSpans, inThisYear, inLastYear, sharedLookFors, returningTeachers, lookFors, signed as signedNumber } from "./metrics.js";
import { scopeOf, showingBar, showingHelp } from "./showing.js";
import { applyFilters } from "./filters.js";
import { filteredTTESS, rating, dimensionList, ratingNames, proficientShare, ttessMetrics } from "./ttess.js";
import { firstLast } from "./names.js";
import { storage } from "./storage.js";
import { byName } from "./helpers.js";

const signed = (value) => (value == null ? "–" : signedNumber(value));
const percent = format.percent;

/// A choice kept in this browser (the app keeps these per device too).
function stored(key, fallback) {
  const value = Number(storage.getItem(key));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/// A small menu of choices: [[value, title]…].
function menu(label, value, choices, onChange) {
  return el("select", { "aria-label": label, onChange: (e) => onChange(Number(e.target.value)) },
    choices.map(([v, title]) => el("option", { value: v, selected: v === value }, title)));
}

// MARK: Teacher Growth

/// An observation's average across its scored look-fors, or null.
function observationAverage(observation) {
  return observationMetrics([observation]).average;
}

/// Teachers with at least two periods that each have `minimum` scored observations, with each
/// period's average (the app's TeacherTrend.trends).
export function teacherTrends(observations, grain, routines, minimum = 1) {
  const byTeacher = new Map();
  for (const o of observations) {
    const key = o.employeeID || o.teacher;
    if (!byTeacher.has(key)) byTeacher.set(key, []);
    byTeacher.get(key).push(o);
  }
  const trends = [];
  for (const [key, history] of byTeacher) {
    const points = buckets(history, grain, routines).map((bucket) => {
      const averages = bucket.observations.map(observationAverage).filter((v) => v != null);
      if (!averages.length || averages.length < minimum) return null;
      return { period: bucket.period, average: averages.reduce((a, b) => a + b, 0) / averages.length, observations: averages.length };
    }).filter(Boolean);
    if (points.length < 2) continue;
    const latest = history.reduce((a, b) => ((b.date ?? 0) > (a.date ?? 0) ? b : a));
    const last = points.at(-1), previous = points.at(-2);
    const recent = points.slice(-3).map((p) => p.average);
    trends.push({
      key, name: latest.teacher || key, campus: latest.school ?? "", employeeID: latest.employeeID ?? "",
      points, latest: last, previous, change: last.average - previous.average,
      isFalling: recent.length === 3 && recent[0] > recent[1] && recent[1] > recent[2],
    });
  }
  return trends.sort((a, b) => byName(a.name, b.name));
}

export function teacherGrowthPage({ data, view, setView, openTeacher, canOpenTeacher = true }) {
  const { settings } = data;
  const grain = view.grain;
  const grainInfo = grains.find((g) => g.key === grain) ?? grains[0];
  const noun = grainInfo.noun;
  const routines = routinePeriods(settings);
  const minimumKey = "observationHubGrowthMinimum";
  const minimum = stored(minimumKey, 1);
  const trends = teacherTrends(applyFilters(data.observations, settings), grain, routines, minimum);
  const falling = trends.filter((t) => t.isFalling).sort((a, b) => a.change - b.change);
  const improved = trends.filter((t) => t.change > 0).sort((a, b) => b.change - a.change).slice(0, 15);
  const rerender = () => setView({});

  const choices = [["week", "Week"], ["month", "Month"]];
  if (routines.length || grain === "pmRoutine") choices.push(["pmRoutine", "PM Routine"]);
  const page = el("div", {},
    el("div", { className: "period-bar" },
      el("span", { className: "muted" }, "Compare By"),
      el("div", { className: "segmented", role: "radiogroup", "aria-label": "Compare By" },
        choices.map(([key, title]) => el("button", {
          type: "button", role: "radio", "aria-checked": key === grain ? "true" : "false", className: key === grain ? "selected" : null,
          onClick: () => setView({ grain: key }),
        }, title))),
      menu(`Observations per ${grainInfo.title}`, minimum, [1, 2, 3].map((n) => [n, `${n}+ per ${noun}`]),
        (value) => { storage.setItem(minimumKey, String(value)); rerender(); }),
      info(`Each teacher's average in each ${noun} in which they were observed, comparing their latest ${noun} with the one before.`)));

  page.append(el("div", { className: "headline-row" },
    headline("Trending Down", falling.length.toLocaleString(),
      { caption: `Teachers lower in each of their last two ${noun}s, of ${trends.length.toLocaleString()} compared`,
        alert: falling.length ? { kind: "warning", text: "Worth a closer look" } : null }),
    el("div", { className: "tiles" },
      tile("Teachers Compared", trends.length.toLocaleString(), { caption: `Observed in two or more ${noun}s` }),
      tile("Most Improved", improved[0] ? signed(improved[0].change) : "–", { caption: improved[0] ? firstLast(improved[0].name) : `No teacher rose from their previous ${noun}` }))));

  const open = canOpenTeacher && openTeacher
    ? (t) => (t.employeeID ? () => openTeacher(t.employeeID) : null) : () => null;
  const narrow = (list) => table(
    [{ title: "Teacher" }, { title: "Campus" }, { title: "Previous", numeric: true }, { title: "Latest", numeric: true }, { title: "Change", numeric: true }],
    list.map((t) => ({
      cells: [t.name, t.campus, format.score(t.previous.average), format.score(t.latest.average), signed(t.change)],
      sort: [t.name, t.campus, t.previous.average, t.latest.average, t.change],
      tints: { 4: t.change >= 0.005 ? "good" : t.change <= -0.005 ? "late" : "" },
      onSelect: open(t), hint: "Open Teacher Profile",
    })));
  const empty = (text) => el("p", { className: "muted" }, text);
  page.append(el("div", { className: "card-grid" },
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Teachers Trending Down"),
        info(`Teachers whose ${noun} average was lower in each of their last two observed ${noun}s. Worth a check-in.`)),
      falling.length ? narrow(falling) : empty(`No teacher's average dropped in each of their last two ${noun}s.`)),
    card("Most Improved", improved.length ? narrow(improved) : empty(`No teacher's average rose from their previous ${noun}.`))));

  const period = grainInfo.title;
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "All Teachers"),
      info(`Teachers observed in at least two ${noun}s with ${minimum} or more scored observations each. Click a column heading to sort${canOpenTeacher ? ", and a teacher to open their Teacher Profile" : ""}.`)),
    trends.length ? table(
      [{ title: "Teacher" }, { title: "Campus" }, { title: `Previous ${period}` }, { title: "Average", numeric: true },
        { title: `Latest ${period}` }, { title: "Average", numeric: true }, { title: "Change", numeric: true }],
      trends.map((t) => ({
        cells: [t.name, t.campus, `${t.previous.period.label} (${t.previous.observations})`, format.score(t.previous.average),
          `${t.latest.period.label} (${t.latest.observations})`, format.score(t.latest.average), signed(t.change)],
        sort: [t.name, t.campus, t.previous.period.start.getTime(), t.previous.average, t.latest.period.start.getTime(), t.latest.average, t.change],
        tints: { 6: t.change >= 0.005 ? "good" : t.change <= -0.005 ? "late" : "" },
        onSelect: open(t), hint: "Open Teacher Profile",
      }))) : empty(`No teacher was observed in two ${noun}s with ${minimum} or more scored observations each.`)));

  // Returning Teachers: each teacher observed in both years (the app's ReturningTeacher).
  const everyDate = applyFilters(data.observations, settings, null, { ignoreDates: true });
  const latest = everyDate.reduce((max, o) => (o.date && (!max || o.date > max) ? o.date : max), null);
  if (latest) {
    const spans = yearSpans(latest, settings);
    const nowList = everyDate.filter((o) => inThisYear(spans, o.date)), beforeList = everyDate.filter((o) => inLastYear(spans, o.date));
    const shared = sharedLookFors(nowList, beforeList);
    const returning = beforeList.length ? returningTeachers(spans, everyDate, shared) : [];
    if (returning.length) {
      const higher = returning.filter((t) => t.change > 0.05).length, lower = returning.filter((t) => t.change < -0.05).length;
      const leftOut = lookFors.map((l) => l.name).filter((n) => !shared.includes(n));
      page.append(el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Returning Teachers: This Year vs. Last"),
          info(`Each teacher observed in both years, with their average last year and this year, lowest change first. ${spans.explanation}${leftOut.length ? ` Averages leave out ${leftOut.join(", ")}, scored in only one of the years.` : ""} Every filter applies except the date range.`)),
        el("p", { className: "muted" }, `${returning.length.toLocaleString()} teachers observed in both years: ${higher} higher this year, ${lower} lower, ${returning.length - higher - lower} about the same.`),
        table([{ title: "Teacher" }, { title: "Campus" }, { title: spans.lastName, numeric: true }, { title: spans.year.name, numeric: true },
          { title: "Change", numeric: true }, { title: `Observations ${spans.lastName}`, numeric: true }, { title: `Observations ${spans.year.name}`, numeric: true }],
          returning.map((t) => ({
            cells: [t.name, t.campus, format.score(t.lastYear), format.score(t.thisYear), signed(t.change), t.lastCount.toLocaleString(), t.thisCount.toLocaleString()],
            sort: [t.name, t.campus, t.lastYear, t.thisYear, t.change, t.lastCount, t.thisCount],
            tints: { 4: t.change >= 0.005 ? "good" : t.change <= -0.005 ? "late" : "" },
          })))));
    }
  }
  return page;
}

// MARK: Observer Calibration

/// Each observer's average, difference from everyone's, and mix of 1–4 look-for scores (the
/// app's ObserverCalibration).
export function observerCalibration(observations) {
  const overall = observationMetrics(observations).average;
  const byObserver = new Map();
  for (const o of observations) {
    if (!byObserver.has(o.observer)) byObserver.set(o.observer, []);
    byObserver.get(o.observer).push(o);
  }
  const rows = [...byObserver].map(([observer, list]) => {
    const average = observationMetrics(list).average;
    const counts = [0, 0, 0, 0];
    for (const o of list) for (const score of Object.values(o.scores)) if (score >= 1 && score <= 4) counts[score - 1] += 1;
    return { observer, observations: list.length, average, difference: average != null && overall != null ? average - overall : null, counts };
  }).sort((a, b) => byName(a.observer, b.observer));
  return { overall, rows };
}

/// The same for T-TESS: every dimension rating counts (the app's TTESSCalibration).
export function ttessCalibration(evaluations) {
  const overall = ttessMetrics(evaluations).average;
  const byObserver = new Map();
  for (const e of evaluations) {
    if (!byObserver.has(e.observer)) byObserver.set(e.observer, []);
    byObserver.get(e.observer).push(e);
  }
  const rows = [...byObserver].map(([observer, list]) => {
    const counts = [0, 0, 0, 0, 0];
    let sum = 0, total = 0;
    for (const e of list) for (const d of dimensionList) {
      const value = rating(e, d.code);
      if (value == null) continue;
      counts[value - 1] += 1; sum += value; total += 1;
    }
    const average = total ? sum / total : null;
    return { observer, observations: list.length, average, difference: average != null && overall != null ? average - overall : null,
      counts, proficientShare: proficientShare(list) };
  }).sort((a, b) => byName(a.observer, b.observer));
  return { overall, rows };
}

/// The observer farthest from everyone, above or below (ties by name).
function farthest(rows) {
  let best = null;
  for (const row of rows) {
    if (row.difference == null) continue;
    const a = Math.abs(row.difference);
    if (!best || a > Math.abs(best.difference) || (a === Math.abs(best.difference) && row.observer < best.observer)) best = row;
  }
  return best;
}

/// The link's words: "▾ Show 50 More Observers", then "▴ Show Fewer".
const moreLabel = (leftOut, showsAll) => (showsAll ? "▴ Show Fewer" : `▾ Show ${leftOut.toLocaleString()} More ${leftOut === 1 ? "Observer" : "Observers"}`);

/// Diverging bars for the 10 highest and 10 lowest observers: above everyone to the right in the
/// accent color, below to the left in violet (orange means "below 3" elsewhere). A link between
/// the two groups shows the observers left out; paper says how many there are instead.
function farthestChart(rows, noun) {
  const ranked = rows.filter((r) => r.difference != null).sort((a, b) => b.difference - a.difference);
  if (!ranked.length) return el("p", { className: "muted" }, "No observers to compare.");
  const leftOut = Math.max(ranked.length - 20, 0);
  const largest = Math.max(...ranked.map((r) => Math.abs(r.difference)), 0.05);
  const bar = (row) => {
    // The longest bar leaves 48px for its number; the rest are in proportion to it.
    const width = `calc((100% - 48px) * ${Math.min(Math.abs(row.difference) / largest, 1).toFixed(3)})`;
    const above = row.difference >= 0;
    const label = `${row.observer}: ${signed(row.difference)} from everyone's average, across ${row.observations.toLocaleString()} ${noun}`;
    return el("div", { className: "farthest-row", role: "img", "aria-label": label, title: label },
      el("span", { className: "farthest-name" }, row.observer),
      el("span", { className: "farthest-half left" },
        above ? null : el("span", { className: "farthest-value" }, signed(row.difference)),
        above ? null : el("span", { className: "farthest-bar below", style: `width:${width}` })),
      el("span", { className: "farthest-half right" },
        above ? el("span", { className: "farthest-bar above", style: `width:${width}` }) : null,
        above ? el("span", { className: "farthest-value" }, signed(row.difference)) : null));
  };
  const key = el("div", { className: "farthest-row farthest-key", "aria-hidden": "true" }, el("span"),
    el("span", { className: "muted small" }, "Lower than everyone"), el("span", { className: "muted small right" }, "Higher than everyone"));
  if (!leftOut) return el("div", { className: "farthest" }, key, ranked.map(bar));

  let showsAll = false;
  const middle = ranked.slice(10, -10).map(bar);
  const link = () => el("button", { type: "button", className: "link small print-hidden", onClick: () => { showsAll = !showsAll; update(); toggle.focus(); } });
  const toggle = link(), lower = link();
  const count = el("span", { className: "muted small farthest-count" }, `⋯ ${leftOut.toLocaleString()} more ${leftOut === 1 ? "observer" : "observers"} in between`);
  // Again at the end, so closing a long chart doesn't mean scrolling back up.
  const end = el("div", { className: "farthest-row print-hidden" }, el("span"), el("span", { className: "gap" }, lower));
  const update = () => {
    for (const row of middle) row.hidden = !showsAll;
    end.hidden = !showsAll;
    count.hidden = showsAll;
    for (const button of [toggle, lower]) {
      button.textContent = moreLabel(leftOut, showsAll);
      button.setAttribute("aria-expanded", String(showsAll));
    }
  };
  update();
  return el("div", { className: "farthest" }, key, ranked.slice(0, 10).map(bar),
    el("div", { className: "farthest-row" }, el("span"), el("span", { className: "gap" }, toggle, count)),
    middle, ranked.slice(-10).map(bar), end);
}

export function observerCalibrationPage({ data, view, setView }) {
  const usesTTESS = view.calibrationUsesTTESS === true && data.ttess.length > 0;
  const minimumKey = "observationHubCalibrationMinimum";
  const minimum = stored(minimumKey, 5);
  const noun = usesTTESS ? "evaluations" : "observations";
  // T-TESS has its own latest period with evaluations.
  const scope = scopeOf(usesTTESS ? filteredTTESS(data) : applyFilters(data.observations, data.settings), data.settings, view);
  const calibration = usesTTESS ? ttessCalibration(scope.observations) : observerCalibration(scope.observations);
  const rows = calibration.rows.filter((r) => r.observations >= minimum);

  const switcher = data.ttess.length ? el("div", { className: "segmented", role: "radiogroup", "aria-label": "Calibration of" },
    [[false, "Observations"], [true, "T-TESS"]].map(([value, title]) => el("button", {
      type: "button", role: "radio", "aria-checked": usesTTESS === value ? "true" : "false", className: usesTTESS === value ? "selected" : null,
      onClick: () => setView({ calibrationUsesTTESS: value }),
    }, title))) : null;
  const page = el("div", {},
    showingBar(view, setView, data.settings, {
      caption: scope.observations.length ? scope.caption : usesTTESS ? "No T-TESS evaluations for these filters" : scope.caption,
      extra: [switcher, menu("Minimum Observations", minimum, [1, 5, 10, 20].map((n) => [n, n === 1 ? "All observers" : `${n}+ ${noun}`]),
        (value) => { storage.setItem(minimumKey, String(value)); setView({}); })],
      explanation: `${usesTTESS ? "Observers whose T-TESS ratings sit well above or below everyone's may be rating differently." : "Observers whose averages sit well above or below everyone's may be scoring differently."} Use this to plan calibration, not to judge observers. Everything here covers ${showingHelp(view, noun)}; a month or more gives a steadier comparison than a week.`,
    }));

  const best = farthest(rows);
  const scale = usesTTESS ? "average T-TESS rating" : "observation average";
  page.append(el("div", { className: "headline-row" },
    best ? headline("Most Different Observer", signed(best.difference),
      { caption: `${firstLast(best.observer)}'s ${scale} is ${best.difference >= 0 ? "above" : "below"} everyone's`,
        alert: best.difference < 0 ? { kind: "belowPeers", text: "Lower than everyone" } : null })
      : headline("Most Different Observer", "–", { caption: `No observer has ${minimum} or more ${noun} ${scope.name}` }),
    el("div", { className: "tiles" },
      tile("Observers Shown", rows.length.toLocaleString()),
      tile(usesTTESS ? "Average Rating (1–5)" : "Observation Average", format.score(calibration.overall)))));

  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Farthest from Everyone"),
      info(usesTTESS
        ? "The 10 observers whose average T-TESS rating is highest above everyone's, and the 10 lowest below it."
        : "The 10 observers whose averages are highest above everyone's average, and the 10 lowest below it. Bars to the right are observers who score higher than everyone's average; bars to the left, lower.")),
    farthestChart(rows, noun)));

  if (usesTTESS && rows.length) {
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Rating Mix by Observer"),
        info("The share of each rating each observer gave, across every dimension they rated.")),
      ratingMixChart(rows.map((r) => ({ name: r.observer, counts: r.counts })), { label: "Rating Mix by Observer", ratingNames })));
  }

  const tint = (difference, threshold) => (difference == null || Math.abs(difference) < threshold ? "" : difference > 0 ? "higher" : "lower");
  const columns = usesTTESS
    ? [{ title: "Observer" }, { title: "Evaluations", numeric: true }, { title: "Average", numeric: true }, { title: "vs. Everyone", numeric: true },
      { title: "% Proficient or Above", numeric: true }, ...ratingNames.map((title) => ({ title, numeric: true }))]
    : [{ title: "Observer" }, { title: "Observations", numeric: true }, { title: "Average", numeric: true }, { title: "vs. Everyone", numeric: true },
      ...[1, 2, 3, 4].map((n) => ({ title: `${n}s`, numeric: true }))];
  const tableRows = rows.map((r) => {
    const total = r.counts.reduce((a, b) => a + b, 0);
    const shares = r.counts.map((c) => (total ? c / total : null));
    return {
      cells: [r.observer, r.observations.toLocaleString(), format.score(r.average), signed(r.difference),
        ...(usesTTESS ? [percent(r.proficientShare)] : []), ...shares.map(percent)],
      sort: [r.observer, r.observations, r.average ?? -9, r.difference ?? -9, ...(usesTTESS ? [r.proficientShare ?? -1] : []), ...shares.map((s) => s ?? -1)],
      tints: { 3: tint(r.difference, usesTTESS ? 0.3 : 0.25) },
    };
  });
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Observers"),
      info(usesTTESS
        ? "Click a column heading to sort. The rating columns are each rating's share of every dimension the observer rated."
        : "Click a column heading to sort. 1s through 4s are the share of each score across every look-for the observer scored.")),
    tableRows.length ? table(columns, tableRows) : el("p", { className: "muted" }, `No observer has ${minimum} or more ${noun} ${scope.name}. Choose a longer time in Showing, or fewer observations in the menu above.`)));
  return page;
}
