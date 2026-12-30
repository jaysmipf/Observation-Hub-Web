// Building blocks for pages: elements, tiles with changes, cards, charts, and tables.

import { palette, seriesColor, colorFor, paperColor, ratingColors } from "./theme.js";
import { fixed } from "./metrics.js";
export { palette, seriesColor, colorFor, ratingColors };

/// Builds an element: el("p", { className: "muted" }, "Text", child…). Text is always set as
/// text, never as HTML, since names and campuses come from the data.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in node) {
      // Some settings can only be attributes (an input's `list`, for one): setting them as a
      // property throws, so they're set as attributes instead.
      try { node[key] = value; } catch { node.setAttribute(key, value); }
    } else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/// A change from the period before as a small pill, "▲ 0.24" (the app's ChangePill): green up and
/// red down for quality measures, gray for counts. "since last week" is in its hover text and read
/// aloud, not shown. Percentages change in percentage points ("19.2 pts"), never a relative %.
export function changeLine(change) {
  if (!change) return null;
  const { now, before, text, colored = true, since } = change;
  if (now == null || before == null) return null;
  const difference = now - before;
  // A change too small to show ("0.00") is no change.
  const flat = !/[1-9]/.test(text(Math.abs(difference)));
  const arrow = flat ? "=" : difference > 0 ? "▲" : "▼";
  const tone = !colored || flat ? "neutral" : difference > 0 ? "up" : "down";
  const word = flat ? "no change" : difference > 0 ? "up" : "down";
  return el("span", { className: `pill ${tone}`, title: since ? since[0].toUpperCase() + since.slice(1) : null },
    el("span", { "aria-hidden": "true" }, `${arrow} ${flat ? "0" : text(Math.abs(difference))}`),
    el("span", { className: "visually-hidden" }, flat ? `no change ${since ?? ""}` : `${word} ${text(Math.abs(difference))} ${since ?? ""}`));
}

/// A signal under a tile's value: a colored symbol and a short gray line, such as "Below the 70%
/// goal" (the app's TileAlert). The value itself stays neutral. Kinds: "late" (red clock),
/// "warning" (yellow triangle), "belowPeers" (violet arrow).
function alertLine(alert) {
  if (!alert) return null;
  const symbol = { late: "◷", warning: "⚠︎", belowPeers: "↓" }[alert.kind] ?? "⚠︎";
  return el("div", { className: `tile-alert ${alert.kind}` },
    el("span", { className: "symbol", "aria-hidden": "true" }, symbol), alert.text);
}

const svgNS = "http://www.w3.org/2000/svg";
function svg(tag, attributes) {
  const node = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

/// A small line of recent values with a soft fill beneath, no axes (the app's Sparkline). Nulls are
/// skipped; fewer than two values draw nothing.
export function sparkline(values) {
  const points = (values ?? []).slice(-12).map((v, i) => [i, v]).filter(([, v]) => v != null && Number.isFinite(v));
  if (points.length < 2) return null;
  const width = 160, height = 28, last = points.at(-1)[0] || 1;
  const numbers = points.map(([, v]) => v);
  const low = Math.min(...numbers), high = Math.max(...numbers);
  const pad = Math.max((high - low) * 0.15, Math.abs(high) * 0.02, 0.0001);
  const x = (i) => (i / last) * (width - 4) + 2;
  const y = (v) => height - 2 - ((v - (low - pad)) / (high - low + 2 * pad)) * (height - 4);
  const line = points.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const root = svg("svg", { class: "sparkline", viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "none", "aria-hidden": "true", focusable: "false" });
  root.append(
    svg("polygon", { class: "area", points: `${x(points[0][0]).toFixed(1)},${height} ${line} ${x(points.at(-1)[0]).toFixed(1)},${height}` }),
    svg("polyline", { class: "line", points: line, "vector-effect": "non-scaling-stroke" }));
  return root;
}

/// One tile of a metric strip (the app's MetricTile): gray label, neutral value with its change
/// pill, then an optional caption, alert, and sparkline (`spark`: recent values, oldest first).
export function tile(title, value, { caption, change, spark, alert } = {}) {
  return el("div", { className: "tile" },
    el("div", { className: "title" }, title),
    el("div", { className: "value-row" }, el("div", { className: "value" }, value), changeLine(change)),
    caption ? el("div", { className: "muted small" }, caption) : null,
    alertLine(alert),
    sparkline(spark));
}

/// The page's headline: the first tile of the strip (`.headline-row` lays it out with the others).
export function headline(title, value, options = {}) {
  const node = tile(title, value, options);
  node.classList.add("headline");
  return node;
}

/// A short status in a tinted capsule ("Released", "Feedback Delayed"), like the app's StatusBadge:
/// done in green, late in red, anything still moving along in gray.
export function badge(text, tone = "neutral") {
  return el("span", { className: `badge ${tone}` }, text);
}

/// A feedback cycle's status as a badge: Complete green, Feedback or Follow-Up Delayed red.
export function cycleBadge(status) {
  if (!status) return "–";
  return badge(status, /Delayed$/.test(status) ? "late" : status === "Complete" ? "up" : "neutral");
}

let noteTimer = null;

/// A short note at the bottom of the window for a few seconds (read aloud by screen readers).
/// `done`: something worked, with the green checkmark. Errors stay in their window instead.
export function showNote(text, { done = false } = {}) {
  const note = document.getElementById("floating-note");
  if (!note) return;
  clearTimeout(noteTimer);
  note.replaceChildren(...(done ? [el("span", { className: "note-check", "aria-hidden": "true" }, "✓")] : []), text);
  note.classList.add("shown");
  noteTimer = setTimeout(() => {
    note.classList.remove("shown");
    // Let it fade before its words go.
    noteTimer = setTimeout(() => { note.textContent = ""; }, 300);
  }, 4000);
}

/// "Observation for Pat Lee submitted" ("Observation submitted" without a name), like the app's
/// ActionNotes. `name` as shown, first name first.
export function doneNote(thing, name, verb) {
  showNote(name && name !== "Unknown" ? `${thing} for ${name} ${verb}` : `${thing} ${verb}`, { done: true });
}

/// "Dec 18, 2026": the one way a single date is written on screen (the app's Date.displayDate).
export function displayDate(date) {
  return date ? date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "–";
}

/// A cell's date when it's written like `displayDate` ("Dec 18, 2026"), for sorting by date.
const displayDatePattern = /^[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}$/;
function dateValue(cell) {
  if (typeof cell !== "string" || !displayDatePattern.test(cell)) return null;
  const time = Date.parse(cell);
  return Number.isNaN(time) ? null : time;
}

export function card(title, ...content) {
  return el("section", { className: "card" }, el("h3", {}, title), ...content);
}

/// An ⓘ that shows an explanation when clicked (the app's InfoButton).
export function info(text) {
  return el("details", { className: "info" },
    el("summary", { "aria-label": "About this" }, "ⓘ"),
    el("div", { className: "info-text" }, text));
}

// MARK: Charts (Chart.js)

const charts = [];

/// Destroys the previous page's charts before drawing a new page.
export function clearCharts() {
  while (charts.length) charts.pop().destroy();
}

// People who ask their system for reduced motion get charts that appear without animating.
if (typeof matchMedia === "function" && typeof Chart !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
  Chart.defaults.animation = false;
}

// MARK: Printing (Export PDF)

/// The room inside a card on a printed Letter page, in CSS pixels (12 mm margins). Browsers send
/// `beforeprint` while the page still has its screen width, so nothing can be measured then.
const paperWidth = { portrait: 690, landscape: 930 };
/// Charts at most this tall print at `shortChart`, so three fit on a page.
const tallestShortened = 320, shortChart = 220, tallestChart = 880;
let putBack = [];

/// Gets the page ready for paper: collapsed tables and Leader Board campuses opened, charts drawn
/// at the page's own width (the print styles only ever scale them evenly, so they can't stretch),
/// and tables wider than the page shrunk to fit. `restoreAfterPrint` undoes it.
export function prepareForPrint(root, { landscape = false } = {}) {
  restoreAfterPrint();
  // Paper is white, so its charts use the light text and gridlines even in dark mode.
  chartLook({ paper: true });
  const width = landscape ? paperWidth.landscape : paperWidth.portrait;
  document.documentElement.classList.add("printing");
  putBack.push(() => document.documentElement.classList.remove("printing"));
  for (const button of root.querySelectorAll("button.show-all[aria-expanded='false']")) {
    button.click();
    putBack.push(() => { if (button.isConnected) button.click(); });
  }
  for (const row of root.querySelectorAll("details.board-row:not([open])")) {
    row.open = true;
    putBack.push(() => { row.open = false; });
  }
  for (const chart of charts) {
    const height = chart.canvas.parentElement?.clientHeight || 280;
    const sideways = chart.options.indexAxis === "y";
    chart.stop();
    // No animation, so the printout never catches a chart partway; sharp enough for paper.
    chart.options.animation = false;
    chart.options.devicePixelRatio = 2;
    showNumbers(chart, true);
    // Each axis keeps its own copy of the text and gridline colors it was made with.
    for (const axis of Object.values(chart.options.scales ?? {})) {
      const tickColor = axis.ticks.color, gridColor = axis.grid.color;
      axis.ticks.color = Chart.defaults.color;
      axis.grid.color = Chart.defaults.borderColor;
      putBack.push(() => { axis.ticks.color = tickColor; axis.grid.color = gridColor; });
    }
    for (const set of chart.data.datasets) {
      const { backgroundColor, borderColor } = set;
      set.backgroundColor = paperColor(backgroundColor);
      if (borderColor) set.borderColor = paperColor(borderColor);
      putBack.push(() => { set.backgroundColor = backgroundColor; if (borderColor) set.borderColor = borderColor; });
    }
    chart.resize(width, height <= tallestShortened && !sideways ? Math.min(height, shortChart) : Math.min(height, tallestChart));
    chart.update("none");
    // Paper gets a flat copy: Chrome replays a chart's own drawing into the PDF, and the clearing
    // in it wiped a patch off the top corner of the page.
    const copy = el("canvas", { className: "print-copy", width: chart.canvas.width, height: chart.canvas.height, "aria-hidden": "true" });
    copy.getContext("2d").drawImage(chart.canvas, 0, 0);
    chart.canvas.after(copy);
    putBack.push(() => copy.remove());
  }
  putBack.push(() => {
    // Narrowed first: a paper-width canvas would hold its column open and be measured too wide.
    chartLook();
    for (const chart of charts) chart.canvas.style.width = "0";
    for (const chart of charts) {
      chart.options.animation = undefined; // Back to the default (off for reduced motion).
      chart.options.devicePixelRatio = undefined;
      showNumbers(chart, false);
      chart.resize();
      chart.update("none");
    }
  });
  // Headings repeat on every page a table continues on, but the sort buttons in them only print
  // once, so on paper each heading is its text (the print styles).
  for (const button of root.querySelectorAll("thead th button.sort")) {
    const heading = button.parentElement;
    heading.dataset.title = button.textContent.trim();
    putBack.push(() => { delete heading.dataset.title; });
  }
  for (const node of root.querySelectorAll(".table-wrap > table, .data-grid > table")) {
    const { width: oldWidth, zoom: oldZoom } = node.style;
    node.style.width = "min-content";
    const needed = node.offsetWidth;
    node.style.width = oldWidth;
    if (needed <= width) continue;
    node.style.zoom = String(Math.max(width / needed, 0.4));
    putBack.push(() => { node.style.zoom = oldZoom; });
  }
}

export function restoreAfterPrint() {
  const steps = putBack;
  putBack = [];
  for (const step of steps) step();
}

/// Row attributes that make a clickable table row work from the keyboard too (Tab to it, then
/// Enter or Space), as ui.table's rows do.
export function keyboardRow(action) {
  if (!action) return {};
  return { tabIndex: 0, onKeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); action(); } } };
}

// MARK: How charts look

/// Text, gridlines, and legends for every chart, from the page's colors (so dark mode reads well).
function chartLook({ paper = false } = {}) {
  const styles = getComputedStyle(document.documentElement);
  const color = (name, light) => (paper ? light : styles.getPropertyValue(name).trim() || light);
  Chart.defaults.color = color("--muted", "#6e6e73");
  Chart.defaults.borderColor = color("--line", "#e5e5ea");
  Chart.defaults.elements.arc.borderColor = color("--card", "#ffffff"); // The gaps between donut slices.
  Chart.defaults.font.family = chartFont;
  Chart.defaults.font.size = 12;
  // Small dots in legends, not blocks.
  Object.assign(Chart.defaults.plugins.legend.labels, { usePointStyle: true, pointStyle: "circle", boxWidth: 8, boxHeight: 8 });
}

const chartFont = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/// Charts drawn with their numbers: on paper and in copied images there is no hovering.
const withNumbers = new WeakSet();
/// Each chart's `numbers` (see chartBox).
const chartNumbers = new WeakMap();

/// Turns a chart's printed numbers on or off (the caller updates the chart). A chart of several
/// lines prints each line's latest value in its legend, with a note saying so.
function showNumbers(chart, on) {
  if (on) withNumbers.add(chart); else withNumbers.delete(chart);
  const latest = chartNumbers.get(chart)?.kind === "lines" ? chart.data.labels.at(-1) : null;
  if (latest == null) return;
  chart.options.plugins.subtitle = { display: on, position: "bottom", align: "start", padding: { top: 4 },
    font: { size: 11, weight: "normal" }, text: `Numbers are each line's latest, through ${latest}.` };
}

/// Runs `draw` while the charts inside `node` show their numbers (Copy as Image).
export function drawWithNumbers(node, draw) {
  const inside = charts.filter((chart) => node.contains(chart.canvas));
  const redraw = (on) => {
    for (const chart of inside) { chart.stop(); showNumbers(chart, on); chart.update("none"); }
  };
  redraw(true);
  try { return draw(); } finally { redraw(false); }
}

/// White or near-black, whichever reads better on a color ("#1071b6").
function inkOn(fill) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(String(fill).slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? "#1d1d1f" : "#ffffff";
}

/// Draws a chart's numbers, by kind (the app's rules, Docs/Style Guide.md): "bars" above each
/// bar; "line" at each point (at the labeled dates when there are more than 14); "lines" in the
/// legend; "shares" inside parts of 8% or more, up to 20 bars, without the % past 12; "counts"
/// inside parts tall enough; "donut" in slices of 5% or more. `always` shows them on screen too.
function numbersPlugin({ kind, always = false, text = (v) => v.toLocaleString() }) {
  return {
    id: "numbers",
    afterDatasetsDraw(chart) {
      if (!always && !withNumbers.has(chart)) return;
      const { ctx, chartArea } = chart;
      const styles = getComputedStyle(document.documentElement);
      const paper = document.documentElement.classList.contains("printing");
      const ink = paper ? "#1d1d1f" : styles.getPropertyValue("--text").trim() || "#1d1d1f";
      const behind = paper ? "#ffffff" : styles.getPropertyValue("--card").trim() || "#ffffff";
      ctx.save();
      ctx.font = `600 11px ${chartFont}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const widthOf = (t) => ctx.measureText(t).width;
      const drawAbove = (t, x, y) => {
        const half = widthOf(t) / 2;
        // Kept off the numbers down the side and inside the picture.
        const at = Math.min(Math.max(x, chartArea.left + half - 2), chart.width - half - 2);
        ctx.lineJoin = "round";
        ctx.lineWidth = 3;
        ctx.strokeStyle = behind;
        ctx.strokeText(t, at, y - 9);
        ctx.fillStyle = ink;
        ctx.fillText(t, at, y - 9);
      };
      if (kind === "bars" || kind === "line") {
        const elements = chart.getDatasetMeta(0).data;
        const values = chart.data.datasets[0].data;
        const slot = chartArea.width / Math.max(values.length, 1);
        const widest = Math.max(0, ...values.map((v) => (v == null ? 0 : widthOf(text(v)))));
        // Too many bars for a number on each: every second or third, always with the latest.
        const every = Math.max(1, Math.ceil((widest + 4) / slot));
        const labeled = kind === "line" && values.length > 14 ? new Set(chart.scales.x.ticks.map((t) => t.value)) : null;
        values.forEach((value, index) => {
          if (value == null || (kind === "bars" && !value)) return;
          if (labeled ? !labeled.has(index) : (values.length - 1 - index) % every !== 0) return;
          const { x, y } = elements[index].getProps(["x", "y"], true);
          drawAbove(text(value), x, y);
        });
      } else if (kind === "shares" || kind === "counts") {
        const sideways = chart.options.indexAxis === "y";
        const bars = chart.data.labels.length;
        if (kind === "shares" && bars > 20) { ctx.restore(); return; }
        chart.data.datasets.forEach((set, level) => {
          if (!chart.isDatasetVisible(level)) return;
          chart.getDatasetMeta(level).data.forEach((bar, index) => {
            const value = set.data[index];
            if (!value || (kind === "shares" && value < 8)) return;
            const t = kind === "shares" ? `${fixed(value, 0)}${bars > 12 ? "" : "%"}` : text(value);
            const { x, y, base, width, height } = bar.getProps(["x", "y", "base", "width", "height"], true);
            const [w, h] = sideways ? [Math.abs(x - base), height] : [width, Math.abs(y - base)];
            if (h < 12 || widthOf(t) + 2 > w) return;
            ctx.fillStyle = inkOn(set.backgroundColor);
            if (sideways) ctx.fillText(t, (x + base) / 2, y); else ctx.fillText(t, x, (y + base) / 2);
          });
        });
      } else if (kind === "donut") {
        const [set] = chart.data.datasets;
        const total = set.data.reduce((a, b) => a + b, 0);
        chart.getDatasetMeta(0).data.forEach((arc, index) => {
          const share = total ? (set.data[index] / total) * 100 : 0;
          if (share < 5 || !chart.getDataVisibility(index)) return;
          const { x, y } = arc.getCenterPoint();
          ctx.fillStyle = inkOn(set.backgroundColor[index]);
          ctx.fillText(`${fixed(share, 0)}%`, x, y);
        });
      }
      ctx.restore();
    },
  };
}

/// A chart in a fixed-height box; drawn once the box is on the page. `numbers` ({ kind, always?,
/// text? }) says which numbers it prints: see `numbersPlugin`. Every chart needs one.
export function chartBox(config, height = 280) {
  const canvas = el("canvas", { role: "img", "aria-label": config.label || "Chart" });
  requestAnimationFrame(() => {
    if (!canvas.isConnected) return;
    // Without a label of its own, a chart is named after its card ("Observation Count chart").
    if (!config.label) {
      const title = canvas.closest("section, .card")?.querySelector("h3, h2")?.textContent?.replace("ⓘ", "").trim();
      if (title) canvas.setAttribute("aria-label", `${title} chart`);
    }
    chartLook();
    const settings = config.chart;
    if (config.numbers) settings.plugins = [...(settings.plugins ?? []), numbersPlugin(config.numbers)];
    const chart = new Chart(canvas, settings);
    if (config.numbers) chartNumbers.set(chart, config.numbers);
    charts.push(chart);
  });
  return el("div", { className: "chart-box", style: `height:${height}px` }, canvas);
}

/// Chart.js options that call `onSelect(index)` when a bar or point is clicked (the app's
/// cross-filtering), with a pointer cursor over them.
function clickable(onSelect) {
  if (!onSelect) return {};
  return {
    onClick: (_, elements) => { if (elements[0]) onSelect(elements[0].index); },
    onHover: (event, elements) => { event.native.target.style.cursor = elements.length ? "pointer" : "default"; },
  };
}

/// Period labels along the bottom (when every label is a period), like the app's: at most about
/// eight, always the latest, level (not slanted), and without the year when every label is in the
/// same one ("Sep 21" for "Sep 21, 2026"). The hover tooltip keeps the full label.
export function periodAxis(labels) {
  // Only for periods (every label ends in a year); names such as campuses keep every label.
  if (!labels.length || !labels.every((l) => /\d{4}$/.test(String(l)))) return {};
  const years = new Set(labels.map((l) => String(l).match(/(\d{4})$/)?.[1]).filter(Boolean));
  const dropYear = years.size === 1;
  const short = labels.map((l) => (dropYear ? String(l).replace(/,? \d{4}$/, "") : String(l)));
  const room = Math.max(...short.map((l) => l.length)) * 6.5 + 14;
  return {
    ticks: {
      maxRotation: 0,
      autoSkip: false,
      callback(value, index) {
        const fits = Math.max(1, Math.min(8, Math.floor((this.chart.width - 50) / room)));
        const every = Math.ceil(labels.length / fits);
        // Counted back from the latest, so it's always labeled.
        return (labels.length - 1 - index) % every === 0 ? short[index] : null;
      },
    },
  };
}

/// Bars in the chart blue, like the app's count charts: one per period, or (`byName`) one per
/// subject, grade level, and so on, with their counts shown on screen too.
export function barChart(labels, values, { label = "", color = palette[0], onSelect, byName = false } = {}) {
  return chartBox({
    label,
    numbers: { kind: "bars", always: byName },
    chart: {
      type: "bar",
      data: { labels, datasets: [{ label, data: values, backgroundColor: color, borderRadius: 4 }] },
      options: {
        maintainAspectRatio: false,
        ...clickable(onSelect),
        layout: { padding: { top: 16 } }, // Room for the number above the tallest bar.
        plugins: { legend: { display: false } },
        scales: { x: periodAxis(labels), y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    },
  });
}

/// A dashed line across a chart at a value, like the app's ChartReference. Chart.js has no such
/// line built in, so this draws it after the datasets. `referenceKey` names it above the chart.
function referenceLine(value) {
  return {
    id: "referenceLine",
    afterDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;
      const y = scales.y.getPixelForValue(value);
      if (y < chartArea.top || y > chartArea.bottom) return;
      ctx.save();
      ctx.strokeStyle = Chart.defaults.color;
      ctx.globalAlpha = 0.7;
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(chartArea.left, y);
      ctx.lineTo(chartArea.right, y);
      ctx.stroke();
      ctx.restore();
    },
  };
}

/// The dashed line's name above the chart ("– –  High Quality (3.00)"), where no line crosses it.
const referenceKey = (text) => ({ display: true, position: "top", align: "start", text: `– –  ${text}`, font: { size: 12, weight: "normal" }, padding: { top: 0, bottom: 12 } });

/// Lines, one per series. `kind` "score" (1–4) and "rating" (1–5) show 2 decimals; "percent" shows 0–100%.
export function lineChart(labels, series, { kind = "score", label = "", onSelect } = {}) {
  const percent = kind === "percent";
  // Every score and rating chart marks 3: High Quality for look-fors, Proficient for T-TESS.
  const reference = kind === "score" ? "High Quality (3.00)" : kind === "rating" ? "Proficient (3.00)" : null;
  const valueText = (v) => (percent ? `${fixed(v, 0)}%` : fixed(v));
  return chartBox({
    label,
    numbers: { kind: series.length > 1 ? "lines" : "line", text: valueText },
    chart: {
      type: "line",
      plugins: reference ? [referenceLine(3)] : [],
      data: {
        labels,
        datasets: series.map((s, index) => ({
          label: s.name,
          data: s.values.map((v) => (v == null ? null : percent ? v * 100 : v)),
          borderColor: colorFor(s.name, index),
          backgroundColor: colorFor(s.name, index),
          spanGaps: true,
          tension: 0,
          pointRadius: 3,
        })),
      },
      options: {
        maintainAspectRatio: false,
        ...clickable(onSelect),
        layout: { padding: { top: reference ? 0 : 12 } },
        interaction: { mode: "index", intersect: false },
        plugins: {
          ...(reference ? { title: referenceKey(reference) } : {}),
          legend: {
            display: series.length > 1, position: "bottom",
            labels: {
              generateLabels(chart) {
                const items = Chart.defaults.plugins.legend.labels.generateLabels(chart);
                if (!withNumbers.has(chart)) return items;
                return items.map((item) => {
                  const latest = chart.data.datasets[item.datasetIndex].data.findLast((v) => v != null);
                  return latest == null ? item : { ...item, text: `${item.text}  ${valueText(latest)}` };
                });
              },
            },
          },
          tooltip: { callbacks: { label: (item) => `${item.dataset.label}: ${valueText(item.parsed.y)}` } },
        },
        scales: { x: periodAxis(labels), y: percent ? { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } } : { min: 1, max: kind === "rating" ? 5 : 4, ticks: { stepSize: 1, callback: (v) => fixed(v) } } },
      },
    },
  });
}


/// Bars split by rating, each bar adding to 100%. `rows`: { name, counts: [count of 1s, 2s…] }.
/// Horizontal (one bar per look-for) or vertical (one bar per period).
export function ratingMixChart(rows, { horizontal = true, label = "", ratingNames } = {}) {
  const levels = rows[0]?.counts.length ?? 4;
  const names = ratingNames ?? Array.from({ length: levels }, (_, i) => `${i + 1}s`);
  const totals = rows.map((r) => r.counts.reduce((a, b) => a + b, 0));
  const datasets = names.map((name, level) => ({
    label: name,
    data: rows.map((r, i) => (totals[i] ? (r.counts[level] / totals[i]) * 100 : 0)),
    counts: rows.map((r) => r.counts[level]),
    backgroundColor: ratingColors[level],
    borderWidth: 0,
  }));
  const valueAxis = { stacked: true, min: 0, max: 100, ticks: { callback: (v) => `${v}%` } };
  const nameAxis = { ticks: { autoSkip: false }, ...(horizontal ? {} : periodAxis(rows.map((r) => r.name))), stacked: true };
  return chartBox({
    label,
    numbers: { kind: "shares" },
    chart: {
      type: "bar",
      data: { labels: rows.map((r) => r.name), datasets },
      options: {
        indexAxis: horizontal ? "y" : "x",
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom" },
          tooltip: {
            mode: "index",
            callbacks: {
              label: (item) => `${item.dataset.label}: ${fixed(item.parsed[horizontal ? "x" : "y"], 0)}% (${item.dataset.counts[item.dataIndex].toLocaleString()})`,
            },
          },
        },
        scales: horizontal ? { x: valueAxis, y: nameAxis } : { x: nameAxis, y: valueAxis },
      },
    },
  }, horizontal ? Math.max(240, rows.length * 34 + 60) : 300);
}

// MARK: Tables

/// A date in a cell ("Dec 18", "Dec 18, 2026", "Dec 18, 2026 (3)"), which stays on one line.
const dateCell = /^[A-Z][a-z]{2,8}\.? \d{1,2}(, \d{4})?( \(\d+\))?$/;

/// A table with sortable columns (click a heading; again to reverse). The Grand Total row
/// stays last. Columns: { title, numeric, sortValue? }; rows: { cells, total?, onSelect?, hint? }
/// (a row with onSelect can be clicked, or chosen with Return, to filter or open something).
/// Long tables show their first 10 rows (in the chosen sort) until Show All, like the app;
/// pass { limit: null } for tables that expand another way (Metrics by…).
/// A cell's text for CSV (cells may be elements).
const cellText = (cell) => (cell instanceof Node ? cell.textContent : String(cell ?? "")).trim();

/// Saves rows as a CSV file (with a byte-order mark so Excel reads accents), blanks for "–".
/// One CSV cell: quoted when it holds a comma, quote, or line break. Text a spreadsheet would run as
/// a formula (a name or note starting with =, +, -, or @) gets a leading apostrophe so it opens as
/// text; numbers such as -0.25 stay numbers.
export function csvField(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text) && !/^[+-]?\d[\d,]*(\.\d+)?%?$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function downloadCSV(fileName, header, rows) {
  const quote = csvField;
  const line = (cells) => cells.map((cell) => { const text = cellText(cell); return quote(text === "–" ? "" : text); }).join(",");
  const csv = "\uFEFF" + [line(header), ...rows.map(line)].join("\r\n");
  const safe = fileName.replace(/[\\/:*?"<>|]/g, "-").trim() || "Table";
  const link = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `${safe}.csv` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/// The CSV's name: the title of the card the table sits in (the app names exports by card).
function csvName(node) {
  const heading = node.closest("section, dialog")?.querySelector("h3, h2");
  const page = document.getElementById("page-title")?.textContent?.trim();
  const title = heading?.textContent?.replace("ⓘ", "").trim();
  return [page, title].filter(Boolean).filter((v, i, all) => all.indexOf(v) === i).join(" - ") || "Table";
}

/// Options: { limit } (rows before Show All; null for none) and { csv } (false hides Export CSV).
export function table(columns, rows, { limit = 10, csv = true } = {}) {
  let sortIndex = null;
  let ascending = true;
  let showsAll = false;
  const tbody = el("tbody");
  const head = el("tr");
  const bodyCount = rows.filter((r) => !r.total).length;
  const collapses = limit != null && bodyCount > limit;
  const toggle = el("button", { type: "button", className: "link show-all", onClick: () => { showsAll = !showsAll; fill(); } });
  let ordered = rows;

  function fill() {
    const body = rows.filter((r) => !r.total);
    if (sortIndex != null) {
      // Dates written like "Dec 18, 2026" sort by date, not by their text.
      const key = (row) => row.sort?.[sortIndex] ?? dateValue(row.cells[sortIndex]) ?? row.cells[sortIndex];
      body.sort((a, b) => {
        const x = key(a), y = key(b);
        const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
        return ascending ? order : -order;
      });
    }
    ordered = body;
    const shown = collapses && !showsAll ? body.slice(0, limit) : body;
    toggle.textContent = showsAll ? "▴ Show Fewer" : `▾ Show All ${bodyCount.toLocaleString()}`;
    toggle.setAttribute("aria-expanded", String(showsAll));
    tbody.replaceChildren(...[...shown, ...rows.filter((r) => r.total)].map((row) =>
      el("tr", {
        className: [row.total ? "total" : row.onSelect ? "clickable" : "", row.printOnly ? "print-only" : ""].join(" ").trim() || null,
        onClick: row.onSelect && !row.total ? row.onSelect : null,
        onKeydown: row.onSelect && !row.total ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); row.onSelect(); } } : null,
        tabIndex: row.onSelect && !row.total ? 0 : null,
        title: row.onSelect && !row.total ? row.hint ?? null : null,
      },
        row.cells.map((cell, index) => el(row.total ? "th" : "td", {
          className: [columns[index].numeric ? "number" : "", typeof cell === "string" && dateCell.test(cell) ? "date" : "", row.tints?.[index] ?? ""].join(" ").trim() || null,
        }, cell)))));
  }

  columns.forEach((column, index) => {
    head.append(el("th", { className: column.numeric ? "number" : null },
      el("button", { type: "button", className: "sort", onClick: () => {
        ascending = sortIndex === index ? !ascending : !column.numeric;
        sortIndex = index;
        fill();
      } }, column.title)));
  });
  fill();
  const tableNode = el("table", {}, el("thead", {}, head), tbody);
  // For the card's Export CSV icon (exports.js): every row in the chosen sort, even those behind Show All.
  tableNode.exportRows = () => [
    columns.map((c) => c.title),
    ...[...ordered.filter((r) => !r.total), ...rows.filter((r) => r.total)].map((row) => row.cells.map((cell) => { const text = cellText(cell); return text === "–" ? "" : text; })),
  ];
  if (!csv) tableNode.dataset.noCsv = "true";
  const wrap = el("div", { className: "table-wrap" }, tableNode);
  if (!csv || !rows.length) return collapses ? el("div", {}, wrap, toggle) : wrap;
  // A text link where the table isn't on a dashboard card (those have the icon instead).
  const exporter = el("button", { type: "button", className: "link table-csv", title: "Download this table as a CSV file",
    onClick: (e) => downloadCSV(csvName(e.currentTarget), columns.map((c) => c.title), [...ordered, ...rows.filter((r) => r.total)].map((r) => r.cells)) },
    "Export CSV");
  return el("div", {}, wrap, el("div", { className: "table-footer" }, collapses ? toggle : null, exporter));
}
