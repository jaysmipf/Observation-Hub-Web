// Building blocks for pages: elements, tiles with changes, cards, charts, and tables.

import { palette, seriesColor, ratingColors } from "./theme.js";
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

/// A change from the period before: "▲ 0.06 since last week". Quality measures are green when
/// up and red when down; counts stay gray (the app's TileChange).
export function changeLine(change) {
  if (!change) return null;
  const { now, before, text, colored = true, since } = change;
  if (now == null || before == null) return null;
  const difference = now - before;
  const flat = Math.abs(difference) < 0.0005;
  const arrow = flat ? "=" : difference > 0 ? "▲" : "▼";
  const tone = !colored || flat ? "neutral" : difference > 0 ? "up" : "down";
  return el("div", { className: `change ${tone}` }, `${arrow} ${text(Math.abs(difference))} ${since}`);
}

export function tile(title, value, { caption, change } = {}) {
  return el("div", { className: "tile" },
    el("div", { className: "title" }, title),
    el("div", { className: "value" }, value),
    caption ? el("div", { className: "muted small" }, caption) : null,
    changeLine(change));
}

/// The page's headline number, larger and tinted like the app's HeadlineTile.
export function headline(title, value, { caption, change } = {}) {
  return el("div", { className: "tile headline" },
    el("div", { className: "title" }, title),
    el("div", { className: "value" }, value),
    caption ? el("div", { className: "muted small" }, caption) : null,
    changeLine(change));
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


/// Redraws every chart at its box's size (printing changes the page width).
// People who ask their system for reduced motion get charts that appear without animating.
if (typeof matchMedia === "function" && typeof Chart !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
  Chart.defaults.animation = false;
}

/// While printing, animation is off so the printout never catches a chart mid-animation.
export function resizeCharts({ printing = false } = {}) {
  for (const chart of charts) {
    chart.options.animation = printing ? false : undefined;
    chart.resize();
    chart.update("none");
  }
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
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    },
  });
}

/// Lines, one per series. `kind` "score" (1–4) and "rating" (1–5) show 2 decimals; "percent" shows 0–100%.
export function lineChart(labels, series, { kind = "score", label = "", onSelect } = {}) {
  const percent = kind === "percent";
  return chartBox({
    label,
    chart: {
      type: "line",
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
          tooltip: { callbacks: { label: (item) => `${item.dataset.label}: ${percent ? `${item.parsed.y.toFixed(1)}%` : item.parsed.y.toFixed(2)}` } },
        },
        scales: { y: percent ? { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } } : { suggestedMin: 1, suggestedMax: kind === "rating" ? 5 : 4 } },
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
              label: (item) => `${item.dataset.label}: ${item.parsed[horizontal ? "x" : "y"].toFixed(1)}% (${item.dataset.counts[item.dataIndex].toLocaleString()})`,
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
      const key = (row) => row.sort?.[sortIndex] ?? row.cells[sortIndex];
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
        className: row.total ? "total" : row.onSelect ? "clickable" : null,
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
  const wrap = el("div", { className: "table-wrap" }, el("table", {}, el("thead", {}, head), tbody));
  if (!csv || !rows.length) return collapses ? el("div", {}, wrap, toggle) : wrap;
  // Every row, in the order shown (exports always include every row, like the app).
  const exporter = el("button", { type: "button", className: "link table-csv", title: "Download this table as a CSV file",
    onClick: (e) => downloadCSV(csvName(e.currentTarget), columns.map((c) => c.title), [...ordered, ...rows.filter((r) => r.total)].map((r) => r.cells)) },
    "Export CSV");
  return el("div", {}, wrap, el("div", { className: "table-footer" }, collapses ? toggle : null, exporter));
}
