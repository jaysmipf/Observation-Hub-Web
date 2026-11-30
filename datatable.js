// Data Table: one row per group and period (Week, Month, PM Routine), per group for All Dates,
// or per observation, with a pinned Grand Total, sortable columns, column choices remembered
// for each view, a heatmap, and CSV export. Mirrors the app's DataTableView (part 1: formatting
// rules and Compare come next).

import { el, info } from "./ui.js";
import { observationMetrics, format, buckets, routinePeriods, lookFors, groupings, groupValue, tierFor } from "./metrics.js";
import { applyFilters, compareValues, filters, save as saveFilters, dimensions } from "./filters.js";

const categories = [
  { name: "Learning Environment", short: "Learning Environment" },
  { name: "Instructional Delivery", short: "Instructional Delivery" },
  { name: "Monitoring & Responding to Student Learning", short: "Monitoring & Responding" },
];

// MARK: Settings remembered in this browser

const storageKey = "observationInsightsDataTable";
const table = load();

function load() {
  const defaults = { mode: "periods", hidden: { periods: [], allDates: [], eachRow: [] }, heatmap: "off", compact: false };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return { ...defaults, ...saved, hidden: { ...defaults.hidden, ...saved?.hidden } };
  } catch {
    return defaults;
  }
}

function save() {
  localStorage.setItem(storageKey, JSON.stringify(table));
}

/// Which column set the current view uses: periods, All Dates, or Each Observation.
const columnView = () => (table.mode === "each" ? "eachRow" : table.mode === "allDates" ? "allDates" : "periods");

// MARK: Times

/// "12:31:17 PM", "8:05 AM", "13:05" → minutes after midnight (ClockTime in the app).
function clockMinutes(text) {
  let clock = (text ?? "").trim().toUpperCase();
  if (!clock) return null;
  let meridiem = null;
  for (const suffix of ["AM", "PM"]) {
    if (clock.endsWith(suffix)) {
      meridiem = suffix;
      clock = clock.slice(0, -2).trim();
    }
  }
  const parts = clock.split(":");
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => /^\d{1,2}$/.test(p))) return null;
  let hour = Number(parts[0]);
  const minute = Number(parts[1]);
  if (minute >= 60) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === "AM" && hour === 12) hour = 0;
    if (meridiem === "PM" && hour !== 12) hour += 12;
  } else if (hour >= 24) {
    return null;
  }
  return hour * 60 + minute;
}

function lengthMinutes(observation) {
  const begin = clockMinutes(observation.beginTime);
  const end = clockMinutes(observation.endTime);
  return begin != null && end != null && end >= begin ? end - begin : null;
}

// MARK: Columns

/// Every column for the current Group By and view, in the app's order. `value(row)` gives the
/// number (or text) a cell shows.
function availableColumns(grouping, grainTitle, settings) {
  const columns = [{ id: "group", title: grouping.title, kind: "text", section: "Basics", value: (r) => r.name }];
  if (grouping.key === "teacher" && Object.keys(settings.tierHistory).length > 0) {
    columns.push({ id: "tier", title: "Teacher Tier", kind: "text", section: "Basics", value: (r) => r.tier });
  }
  if (table.mode === "each") {
    columns.push({ id: "period", title: "Date", kind: "text", section: "Basics", value: (r) => r.period, sortValue: (r) => r.start });
    if (grouping.key !== "teacher") columns.push({ id: "teacher", title: "Teacher", kind: "text", section: "Basics", value: (r) => r.teacher });
    if (grouping.key !== "observer") columns.push({ id: "observer", title: "Observer", kind: "text", section: "Basics", value: (r) => r.observer });
    columns.push({ id: "minutes", title: "Minutes", kind: "count", section: "Basics", value: (r) => r.minutes });
  } else {
    columns.push({ id: "period", title: table.mode === "allDates" ? "Dates" : grainTitle, kind: "text", section: "Basics", value: (r) => r.period, sortValue: (r) => r.start });
    columns.push({ id: "count", title: "Count", kind: "count", section: "Basics", value: (r) => r.metrics.count });
    columns.push({ id: "minutes", title: "Avg Minutes", kind: "count", section: "Basics", value: (r) => r.minutes });
  }
  columns.push({ id: "average", title: "Observation Average", kind: "score", section: "Basics", value: (r) => r.metrics.average });
  for (const c of categories) {
    columns.push({ id: `category:${c.name}`, title: `${c.short} Avg`, kind: "score", section: "Category Averages", value: (r) => r.metrics.categoryAverages[c.name] ?? null });
  }
  for (const l of lookFors) {
    columns.push({ id: `lookFor:${l.name}`, title: l.name, kind: "score", section: "Look-Fors", value: (r) => r.metrics.lookForAverages[l.name] ?? null });
  }
  return columns;
}

function cellText(column, row) {
  const value = column.value(row);
  if (column.kind === "text") return value || "";
  if (column.kind === "count") return format.whole(value);
  if (column.kind === "percent") return format.percent(value);
  return format.score(value);
}

// MARK: Rows

function averageMinutes(observations) {
  const minutes = observations.map(lengthMinutes).filter((m) => m != null);
  return minutes.length ? minutes.reduce((a, b) => a + b, 0) / minutes.length : null;
}

function makeRows(observations, grouping, grain, settings) {
  const name = (o) => groupValue(grouping, o, settings);
  const currentTier = (o) => (grouping.key === "teacher" ? tierFor({ ...o, date: new Date() }, settings) : "");
  const byGroup = (a, b) => compareValues(grouping.key, a.name, b.name);
  if (table.mode === "each") {
    return observations.map((o) => ({
      name: name(o),
      tier: grouping.key === "teacher" ? tierFor(o, settings) : "",
      period: o.date ? o.date.toLocaleDateString() : "–",
      start: o.date?.getTime() ?? 0,
      teacher: o.teacher,
      observer: o.observer,
      minutes: lengthMinutes(o),
      metrics: observationMetrics([o]),
    })).sort((a, b) => byGroup(a, b) || b.start - a.start);
  }
  const groupsOf = (list) => {
    const groups = new Map();
    for (const o of list) {
      const key = name(o);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(o);
    }
    return groups;
  };
  if (table.mode === "allDates") {
    return [...groupsOf(observations)].map(([key, list]) => ({
      name: key, tier: currentTier(list[0]), period: "All", start: 0, minutes: averageMinutes(list), metrics: observationMetrics(list),
    })).sort(byGroup);
  }
  const rows = [];
  for (const bucket of buckets(observations, grain, routinePeriods(settings))) {
    for (const [key, list] of groupsOf(bucket.observations)) {
      rows.push({
        name: key, tier: currentTier(list[0]), period: bucket.period.label, start: bucket.period.start.getTime(),
        minutes: averageMinutes(list), metrics: observationMetrics(list),
      });
    }
  }
  return rows.sort((a, b) => byGroup(a, b) || a.start - b.start);
}

// MARK: Heatmap (HeatmapScale in the app)

const heatmaps = [
  { key: "off", title: "Off" },
  { key: "score", title: "Score (1–4)" },
  { key: "average", title: "Compared to Average" },
];

/// The profile bars' band colors: below 2 red, 2s orange, 3–3.49 light blue, 3.5 and up blue.
function bandClass(value) {
  if (value < 2) return "heat-1";
  if (value < 3) return "heat-2";
  if (value < 3.5) return "heat-3";
  return "heat-4";
}

function heatClass(value, average) {
  if (value == null || table.heatmap === "off") return "";
  if (table.heatmap === "score") return bandClass(value);
  if (average == null) return "";
  if (value < average - 0.005) return "heat-below";
  return value >= 3 ? "heat-good" : "heat-fair";
}

function heatKey() {
  const entries = table.heatmap === "score"
    ? [["heat-1", "Below 2"], ["heat-2", "2s"], ["heat-3", "3 to 3.49"], ["heat-4", "3.5 and up"]]
    : [["heat-below", "Below the Grand Total"], ["heat-fair", "At or above it, below 3"], ["heat-good", "At or above it, 3 and up"]];
  return el("div", { className: "heat-key" },
    entries.map(([className, label]) => el("span", { className: "heat-entry" }, el("span", { className: `swatch ${className}` }), label)),
    el("span", { className: "muted small" }, "The Grand Total isn't colored."));
}

// MARK: Page

export function dataTablePage({ data, view, setView, rerender }) {
  const { observations: all, settings } = data;
  const observations = applyFilters(all, settings);
  const grouping = groupings.find((g) => g.key === view.grouping) ?? groupings[0];
  const grainTitle = { week: "Week", month: "Month", pmRoutine: "PM Routine" }[view.grain];
  const columns = availableColumns(grouping, grainTitle, settings);
  const hidden = new Set(table.hidden[columnView()]);
  hidden.delete("group");
  const visible = columns.filter((c) => !hidden.has(c.id));
  const rows = makeRows(observations, grouping, view.grain, settings);
  const total = { name: "Grand Total", tier: "", period: "", minutes: averageMinutes(observations), metrics: observationMetrics(observations), isTotal: true };
  const update = () => { save(); rerender(); };

  // Toolbar: Group By, view, columns, heatmap, compact, export
  const groupPicker = el("select", { "aria-label": "Group By", onChange: (e) => setView({ grouping: e.target.value }) },
    groupings.map((g) => el("option", { value: g.key, selected: g.key === grouping.key }, g.title)));
  const modeValue = table.mode === "periods" ? view.grain : table.mode;
  const viewPicker = el("select", { "aria-label": "Period", onChange: (e) => {
    const value = e.target.value;
    if (value === "allDates" || value === "each") table.mode = value;
    else { table.mode = "periods"; view.grain = value; }
    save();
    setView({ grain: view.grain });
  } },
  [["week", "Week"], ["month", "Month"], ...(routinePeriods(settings).length ? [["pmRoutine", "PM Routine"]] : [])].map(([k, t]) => el("option", { value: k, selected: modeValue === k }, t)),
  el("option", { disabled: true }, "──────"),
  el("option", { value: "allDates", selected: modeValue === "allDates" }, "All Dates"),
  el("option", { value: "each", selected: modeValue === "each" }, "Each Observation"));
  const heatPicker = el("select", { "aria-label": "Heatmap", onChange: (e) => { table.heatmap = e.target.value; update(); } },
    heatmaps.map((h) => el("option", { value: h.key, selected: table.heatmap === h.key }, h.title)));
  const columnsButton = el("button", { type: "button", className: "secondary", "aria-expanded": view.columnsOpen ? "true" : "false",
    onClick: () => setView({ columnsOpen: !view.columnsOpen }) }, "Columns…");

  const toolbar = el("div", { className: "table-toolbar" },
    el("label", { className: "check" }, "Group By", groupPicker),
    el("label", { className: "check" }, "Period", viewPicker),
    columnsButton,
    el("label", { className: "check" }, "Heatmap", heatPicker),
    el("label", { className: "check" }, el("input", { type: "checkbox", checked: table.compact, onChange: (e) => { table.compact = e.target.checked; update(); } }), "Compact Columns"),
    el("button", { type: "button", className: "secondary", onClick: () => exportCSV(visible, rows, total, grouping) }, "Export CSV"),
    info("Click a column heading to sort; again to reverse. Click a row to filter to that " + grouping.title.toLowerCase() + " (again to clear). Each view (periods, All Dates, Each Observation) remembers its own columns."));

  const page = el("div", {}, toolbar);
  if (view.columnsOpen) page.append(columnsPanel(columns, hidden, update));
  const hiddenCount = columns.filter((c) => hidden.has(c.id)).length;
  if (hiddenCount) {
    page.append(el("div", { className: "hidden-bar muted small" },
      `${hiddenCount} ${hiddenCount === 1 ? "column" : "columns"} hidden · `,
      el("button", { type: "button", className: "link", onClick: () => { table.hidden[columnView()] = []; update(); } }, "Show All"),
      " · ",
      el("button", { type: "button", className: "link", onClick: () => setView({ columnsOpen: true }) }, "Choose Columns…")));
  }
  if (table.heatmap !== "off") page.append(heatKey());
  page.append(grid(visible, rows, total, grouping, rerender));
  return page;
}

function columnsPanel(columns, hidden, update) {
  const setHidden = (ids) => { table.hidden[columnView()] = [...ids]; update(); };
  const quick = (keep) => setHidden(columns.filter((c) => !keep(c)).map((c) => c.id));
  const sections = ["Basics", "Category Averages", "Look-Fors"];
  return el("section", { className: "card columns-panel" },
    el("div", { className: "row", style: "margin-top:0" },
      el("strong", {}, "Quick Choices"),
      el("button", { type: "button", className: "link", onClick: () => setHidden([]) }, "Show Default Columns"),
      el("button", { type: "button", className: "link", onClick: () => quick((c) => c.section !== "Look-Fors") }, "Category Averages Only"),
      el("button", { type: "button", className: "link", onClick: () => quick((c) => c.section !== "Category Averages") }, "Look-Fors Only")),
    el("div", { className: "columns-sections" }, sections.map((section) => {
      const list = columns.filter((c) => c.section === section && c.id !== "group");
      if (!list.length) return null;
      const allShown = list.every((c) => !hidden.has(c.id));
      return el("div", {},
        el("div", { className: "row", style: "margin-top:0" },
          el("strong", {}, section),
          el("button", { type: "button", className: "link", onClick: () => {
            const ids = new Set(hidden);
            list.forEach((c) => (allShown ? ids.add(c.id) : ids.delete(c.id)));
            setHidden(ids);
          } }, allShown ? "Hide All" : "Show All")),
        list.map((c) => el("label", { className: "check" },
          el("input", { type: "checkbox", checked: !hidden.has(c.id), onChange: (e) => {
            const ids = new Set(hidden);
            if (e.target.checked) ids.delete(c.id); else ids.add(c.id);
            setHidden(ids);
          } }), c.title)));
    })),
    el("p", { className: "muted small" }, "These columns are for this view; the other views keep their own."));
}

/// Sort state lasts while the page is open.
let sort = { id: null, ascending: true };

function grid(columns, rows, total, grouping, rerender) {
  const sorted = [...rows];
  if (sort.id) {
    const column = columns.find((c) => c.id === sort.id);
    if (column) {
      const key = (r) => (column.sortValue ? column.sortValue(r) : column.value(r));
      sorted.sort((a, b) => {
        const x = key(a), y = key(b);
        if (x == null || x === "") return 1;
        if (y == null || y === "") return -1;
        const order = typeof x === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
        return sort.ascending ? order : -order;
      });
    }
  }
  const averages = Object.fromEntries(columns.map((c) => [c.id, c.kind === "score" ? c.value(total) : null]));
  const canFilter = dimensions.some((d) => d.key === grouping.key);
  const head = el("tr", {}, columns.map((c) => el("th", { className: c.kind === "text" ? null : "number", scope: "col",
    "aria-sort": sort.id === c.id ? (sort.ascending ? "ascending" : "descending") : null },
    el("button", { type: "button", className: "sort", onClick: () => {
      sort = { id: c.id, ascending: sort.id === c.id ? !sort.ascending : c.kind === "text" };
      rerender();
    } }, c.title, sort.id === c.id ? (sort.ascending ? " ▲" : " ▼") : ""))));
  const cells = (row) => columns.map((c) => {
    const value = c.value(row);
    const className = [c.kind === "text" ? "" : "number", c.kind === "score" && !row.isTotal ? heatClass(value, averages[c.id]) : ""].join(" ").trim();
    return el(row.isTotal ? "th" : "td", { className: className || null }, cellText(c, row));
  });
  const body = el("tbody", {}, sorted.map((row) => el("tr", {
    className: canFilter ? "clickable" : null,
    title: canFilter ? `Filter to ${row.name}` : null,
    onClick: canFilter ? () => toggleFilter(grouping.key, row.name, rerender) : null,
  }, cells(row))));
  return el("div", { className: `data-grid${table.compact ? " compact" : ""}` },
    el("table", {}, el("thead", {}, head), body, el("tfoot", {}, el("tr", { className: "total" }, cells(total)))));
}

/// Clicking a row keeps only that value in the matching filter; clicking it again clears it.
function toggleFilter(key, value, rerender) {
  const current = filters.selections[key];
  if (current && current.length === 1 && current[0] === value) delete filters.selections[key];
  else filters.selections[key] = [value];
  saveFilters();
  rerender();
}

function exportCSV(columns, rows, total, grouping) {
  const quote = (text) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  const line = (row) => columns.map((c) => {
    const text = cellText(c, row);
    return quote(text === "–" ? "" : text);
  }).join(",");
  const csv = [columns.map((c) => quote(c.title)).join(","), ...rows.map(line), line(total)].join("\n");
  const link = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `Data Table by ${grouping.title}.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

