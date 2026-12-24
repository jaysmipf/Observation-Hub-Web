// Building blocks for pages: elements, tiles with changes, cards, charts, and tables.

import { palette, seriesColor, ratingColors } from "./theme.js";
import { fixed } from "./metrics.js";
export { palette, seriesColor, ratingColors };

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
    for (const chart of charts) chart.canvas.style.width = "0";
    for (const chart of charts) {
      chart.options.animation = undefined; // Back to the default (off for reduced motion).
      chart.options.devicePixelRatio = undefined;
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

/// A chart in a fixed-height box; drawn once the box is on the page.
export function chartBox(config, height = 280) {
  const canvas = el("canvas", { role: "img", "aria-label": config.label || "Chart" });
  requestAnimationFrame(() => {
    if (!canvas.isConnected) return;
    // Without a label of its own, a chart is named after its card ("Observation Count chart").
    if (!config.label) {
      const title = canvas.closest("section, .card")?.querySelector("h3, h2")?.textContent?.replace("ⓘ", "").trim();
      if (title) canvas.setAttribute("aria-label", `${title} chart`);
    }
    charts.push(new Chart(canvas, config.chart));
  });
  return el("div", { className: "chart-box", style: `height:${height}px` }, canvas);
}

/// Bars, one per period.
/// Chart.js options that call `onSelect(index)` when a bar or point is clicked (the app's
/// cross-filtering), with a pointer cursor over them.
function clickable(onSelect) {
  if (!onSelect) return {};
  return {
    onClick: (_, elements) => { if (elements[0]) onSelect(elements[0].index); },
    onHover: (event, elements) => { event.native.target.style.cursor = elements.length ? "pointer" : "default"; },
  };
}

/// Period labels along the bottom (when every label is a period), like the app's: at most about eight, level (not slanted), and
/// without the year when every label is in the same one ("Sep 21" for "Sep 21, 2026"). The hover
/// tooltip keeps the full label.
function periodAxis(labels) {
  // Only for periods (every label ends in a year); names such as campuses keep every label.
  if (!labels.length || !labels.every((l) => /\d{4}$/.test(String(l)))) return {};
  const years = new Set(labels.map((l) => String(l).match(/(\d{4})$/)?.[1]).filter(Boolean));
  const dropYear = years.size === 1;
  return {
    ticks: {
      maxRotation: 0,
      autoSkip: true,
      maxTicksLimit: 8,
      callback(value) {
        const label = String(this.getLabelForValue(value));
        return dropYear ? label.replace(/,? \d{4}$/, "") : label;
      },
    },
  };
}

/// Bars in the district's accent color, like the app's count charts.
export function barChart(labels, values, { label = "", color = palette[0], onSelect } = {}) {
  return chartBox({
    label,
    chart: {
      type: "bar",
      data: { labels, datasets: [{ label, data: values, backgroundColor: color, borderRadius: 4 }] },
      options: {
        maintainAspectRatio: false,
        ...clickable(onSelect),
        plugins: { legend: { display: false } },
        scales: { x: periodAxis(labels), y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    },
  });
}

/// Lines, one per series. `kind` "score" (1–4) and "rating" (1–5) show 2 decimals; "percent" shows 0–100%.
/// A dashed line across a chart at a value, labeled ("High Quality (3.00)"), like the app's
/// ChartReference. Chart.js has no such line built in, so this draws it after the datasets.
function referenceLine(value, text) {
  return {
    id: "referenceLine",
    afterDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;
      const y = scales.y.getPixelForValue(value);
      if (y < chartArea.top || y > chartArea.bottom) return;
      const styles = getComputedStyle(document.documentElement);
      const muted = styles.getPropertyValue("--muted").trim() || "#6e6e73";
      ctx.save();
      ctx.strokeStyle = muted;
      ctx.globalAlpha = 0.7;
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(chartArea.left, y);
      ctx.lineTo(chartArea.right, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      ctx.font = "11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif";
      ctx.textBaseline = "bottom";
      // A card-colored backing so lines passing behind the label don't cross it.
      const width = ctx.measureText(text).width;
      ctx.fillStyle = styles.getPropertyValue("--card").trim() || "#ffffff";
      ctx.globalAlpha = 0.85;
      ctx.fillRect(chartArea.left + 1, y - 15, width + 4, 13);
      ctx.globalAlpha = 1;
      ctx.fillStyle = muted;
      ctx.fillText(text, chartArea.left + 3, y - 2);
      ctx.restore();
    },
  };
}

export function lineChart(labels, series, { kind = "score", label = "", onSelect } = {}) {
  const percent = kind === "percent";
  // Every score and rating chart marks 3: High Quality for look-fors, Proficient for T-TESS.
  const reference = kind === "score" ? referenceLine(3, "High Quality (3.00)")
    : kind === "rating" ? referenceLine(3, "Proficient (3.00)") : null;
  return chartBox({
    label,
    chart: {
      type: "line",
      plugins: reference ? [reference] : [],
      data: {
        labels,
        datasets: series.map((s, index) => ({
          label: s.name,
          data: s.values.map((v) => (v == null ? null : percent ? v * 100 : v)),
          borderColor: seriesColor(index),
          backgroundColor: seriesColor(index),
          spanGaps: true,
          tension: 0,
          pointRadius: 3,
        })),
      },
      options: {
        maintainAspectRatio: false,
        ...clickable(onSelect),
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: series.length > 1, position: "bottom" },
          tooltip: { callbacks: { label: (item) => `${item.dataset.label}: ${percent ? `${fixed(item.parsed.y, 0)}%` : fixed(item.parsed.y)}` } },
        },
        scales: { x: periodAxis(labels), y: percent ? { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } } : { suggestedMin: 1, suggestedMax: kind === "rating" ? 5 : 4 } },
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
  const nameAxis = { stacked: true, ticks: { autoSkip: false } };
  return chartBox({
    label,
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
          className: [columns[index].numeric ? "number" : "", row.tints?.[index] ?? ""].join(" ").trim() || null,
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
