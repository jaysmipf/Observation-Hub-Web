// Data Table and T-TESS Data Table: one row per group (the Data Table: for the dates in Showing),
// per group and period, or per observation or evaluation, with a pinned Grand Total, sortable
// columns, column choices remembered for each view, a heatmap, formatting rules, Compare with
// Previous Period, and CSV export. Mirrors the app's DataTableView and TTESSDataTableView; each
// table keeps its own settings.

import { el, displayDate, info, csvField, keyboardRow } from "./ui.js";
import { openObservation } from "./observe.js";
import { observationMetrics, format, buckets, routinePeriods, lookFors, groupings, availableGroupings, groupValue, tierFor, tiaStatus, doiStatus, hasTeacherList, asShown, upTo, signed, signedPoints } from "./metrics.js";
import { applyFilters, compareValues, filters, save as saveFilters, dimensions } from "./filters.js";
import { scopeOf, showingBar, showingHelp } from "./showing.js";
import { ttessMetrics, filteredTTESS, domains, dimensionList } from "./ttess.js";
import { storage } from "./storage.js";

const categories = [
  { name: "Learning Environment", short: "Learning Environment" },
  { name: "Instructional Delivery", short: "Instructional Delivery" },
  { name: "Monitoring & Responding to Student Learning", short: "Monitoring & Responding" },
];

// MARK: Settings remembered in this browser

/// What differs between the observation table and the T-TESS table.
const kinds = {
  observations: {
    storageKey: "observationHubDataTable", mode: "allDates", noun: "Observation", scaleMax: 4, metrics: observationMetrics,
    sections: ["Basics", "Category Averages", "Look-Fors"],
    presets: [["Category Averages Only", (c) => c.section !== "Look-Fors"], ["Look-Fors Only", (c) => c.section !== "Category Averages"]],
  },
  ttess: {
    storageKey: "observationHubTTESSDataTable", mode: "periods", noun: "Evaluation", scaleMax: 5, metrics: ttessMetrics,
    sections: ["Basics", "Domain Averages", "Dimensions"],
    presets: [["Domain Averages Only", (c) => c.section !== "Dimensions"], ["Dimensions Only", (c) => c.section !== "Domain Averages"]],
  },
};
const tables = {};
let kind = kinds.observations;
let table;

/// Switches to one table's settings (each table remembers its own).
function use(key) {
  kind = kinds[key];
  table = tables[key] ??= load(kind);
}

function load({ storageKey, mode }) {
  const defaults = {
    mode, hidden: { periods: [], allDates: [], eachRow: [] }, heatmap: "off", compact: false,
    rules: [], compare: false, compareMode: "selected", compareMetric: "count",
  };
  try {
    const saved = JSON.parse(storage.getItem(storageKey));
    // Saved before the Data Table had Showing: its weeks or months become one row per group, for the latest.
    if (saved?.mode === "periods" && mode === "allDates" && !saved.hasShowing) saved.mode = mode;
    return { ...defaults, ...saved, hasShowing: true, hidden: { ...defaults.hidden, ...saved?.hidden } };
  } catch {
    return defaults;
  }
}

function save() {
  storage.setItem(kind.storageKey, JSON.stringify(table));
}

/// Which column set the current view uses: periods, All Dates, or Each Observation.
const columnView = () => (table.mode === "each" ? "eachRow" : table.mode === "allDates" ? "allDates" : "periods");

// MARK: Times

/// "12:31:17 PM", "8:05 AM", "13:05" → minutes after midnight (ClockTime in the app).
export function clockMinutes(text) {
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
function availableColumns(grouping, grainTitle, settings, datesTitle) {
  const columns = [{ id: "group", title: grouping.title, kind: "text", section: "Basics", value: (r) => r.name }];
  if (grouping.key === "teacher" && Object.keys(settings.tierHistory).length > 0) {
    columns.push({ id: "tier", title: "Teacher Tier", kind: "text", section: "Basics", value: (r) => r.tier });
  }
  // TIA and DOI (public, not dated), on teacher rows.
  if (grouping.key === "teacher" && hasTeacherList(settings, "tia")) {
    columns.push({ id: "tia", title: "TIA Designation", kind: "text", section: "Basics", value: (r) => (r.employeeID ? tiaStatus(r, settings) : "") });
  }
  if (grouping.key === "teacher" && hasTeacherList(settings, "doi")) {
    columns.push({ id: "doi", title: "DOI", kind: "text", section: "Basics", value: (r) => (r.employeeID ? doiStatus(r, settings) : "") });
  }
  if (table.mode === "each") {
    columns.push({ id: "period", title: "Date", kind: "text", section: "Basics", value: (r) => r.period, sortValue: (r) => r.start });
    if (grouping.key !== "teacher") columns.push({ id: "teacher", title: "Teacher", kind: "text", section: "Basics", value: (r) => r.teacher });
    if (grouping.key !== "observer") columns.push({ id: "observer", title: "Observer", kind: "text", section: "Basics", value: (r) => r.observer });
    if (kind === kinds.observations) columns.push({ id: "minutes", title: "Minutes", kind: "count", section: "Basics", value: (r) => r.minutes });
  } else {
    columns.push({ id: "period", title: table.mode === "allDates" ? datesTitle : grainTitle, kind: "text", section: "Basics", value: (r) => r.period, sortValue: (r) => r.start });
    columns.push({ id: "count", title: kind === kinds.ttess ? "Evaluations" : "Count", kind: "count", section: "Basics", value: (r) => r.metrics.count });
    if (kind === kinds.observations) columns.push({ id: "minutes", title: "Average Minutes", kind: "count", section: "Basics", value: (r) => r.minutes });
  }
  if (kind === kinds.ttess) {
    columns.push({ id: "average", title: "Average Rating", kind: "score", section: "Basics", value: (r) => r.metrics.average });
    columns.push({ id: "proficient", title: "% Proficient or Above", kind: "percent", section: "Basics", value: (r) => r.metrics.proficientShare });
    for (const d of domains) {
      columns.push({ id: `domain:${d.key}`, title: `${d.key} Average`, kind: "score", section: "Domain Averages", value: (r) => r.metrics.domainAverages[d.key] ?? null });
    }
    for (const d of dimensionList) {
      columns.push({ id: `dimension:${d.code}`, title: d.title, kind: "score", section: "Dimensions", value: (r) => r.metrics.dimensionAverages[d.code] ?? null });
    }
    return columns;
  }
  columns.push({ id: "average", title: "Observation Average", kind: "score", section: "Basics", value: (r) => r.metrics.average });
  for (const c of categories) {
    columns.push({ id: `category:${c.name}`, title: `${c.short} Average`, kind: "score", section: "Category Averages", value: (r) => r.metrics.categoryAverages[c.name] ?? null });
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

/// `dates`: what the Dates column says for one row per group.
function makeRows(observations, grouping, grain, settings, dates) {
  const name = (o) => groupValue(grouping, o, settings);
  const currentTier = (o) => (grouping.key === "teacher" ? tierFor({ ...o, date: new Date() }, settings) : "");
  const byGroup = (a, b) => compareValues(grouping.key, a.name, b.name);
  if (table.mode === "each") {
    return observations.map((o) => ({
      name: name(o),
      tier: grouping.key === "teacher" ? tierFor(o, settings) : "",
      employeeID: o.employeeID,
      period: displayDate(o.date),
      start: o.date?.getTime() ?? 0,
      teacher: o.teacher,
      observer: o.observer,
      observation: o,
      minutes: lengthMinutes(o),
      metrics: kind.metrics([o]),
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
      name: key, tier: currentTier(list[0]), employeeID: list[0].employeeID, period: dates, start: 0, minutes: averageMinutes(list), metrics: kind.metrics(list),
    })).sort(byGroup);
  }
  const rows = [];
  for (const bucket of buckets(observations, grain, routinePeriods(settings))) {
    for (const [key, list] of groupsOf(bucket.observations)) {
      rows.push({
        name: key, tier: currentTier(list[0]), employeeID: list[0].employeeID, period: bucket.period.label, start: bucket.period.start.getTime(),
        minutes: averageMinutes(list), metrics: kind.metrics(list),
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

/// The profile bars' band colors: below 2 red, 2s orange, then blues: 3–3.49 and 3.5+ for
/// look-fors (1–4); 3s, 4–4.49, and 4.5+ (navy) for T-TESS ratings (1–5).
function bandClass(average) {
  const value = asShown(average);
  if (value < 2) return "heat-1";
  if (value < 3) return "heat-2";
  if (kind.scaleMax >= 5) return value < 4 ? "heat-3" : value < 4.5 ? "heat-4" : "heat-5";
  return value < 3.5 ? "heat-3" : "heat-4";
}

function heatClass(value, average) {
  if (value == null || table.heatmap === "off") return "";
  if (table.heatmap === "score") return bandClass(value);
  if (average == null) return "";
  if (asShown(value) < asShown(average)) return "heat-below";
  return asShown(value) >= 3 ? "heat-good" : "heat-fair";
}

function heatKey() {
  const scoreEntries = kind.scaleMax >= 5
    ? [["heat-1", "Below 2"], ["heat-2", "2s"], ["heat-3", "3s"], ["heat-4", "4 to 4.49"], ["heat-5", "4.5 and up"]]
    : [["heat-1", "Below 2"], ["heat-2", "2s"], ["heat-3", "3 to 3.49"], ["heat-4", "3.5 and up"]];
  const entries = table.heatmap === "score"
    ? scoreEntries
    : [["heat-below", "Below the Grand Total"], ["heat-fair", "At or above it, below 3"], ["heat-good", "At or above it, 3 and up"]];
  return el("div", { className: "heat-key" },
    entries.map(([className, label]) => el("span", { className: "heat-entry" }, el("span", { className: `swatch ${className}` }), label)),
    el("span", { className: "muted small" }, "The Grand Total isn't colored."));
}

// MARK: Page

export function dataTablePage({ data, view, setView, rerender, ttess = false }) {
  use(ttess ? "ttess" : "observations");
  const { settings } = data;
  const all = ttess ? data.ttess : data.observations;
  const everything = ttess ? filteredTTESS(data) : applyFilters(all, settings);
  // The Data Table covers Showing's dates, except Rows › Every Week, which is each group's history.
  const scope = ttess ? null : scopeOf(everything, settings, view);
  const observations = scope && table.mode !== "periods" ? scope.observations : everything;
  const grouping = availableGroupings(settings).find((g) => g.key === view.grouping) ?? groupings[0];
  const grainTitle = { week: "Week", month: "Month", pmRoutine: "PM Routine" }[view.grain];
  const columns = availableColumns(grouping, grainTitle, settings, scope?.period ? grainTitle : "Dates");
  const hidden = new Set(table.hidden[columnView()]);
  hidden.delete("group");
  const visible = columns.filter((c) => !hidden.has(c.id));
  const rows = makeRows(observations, grouping, view.grain, settings, scope?.period?.label ?? "All");
  const total = { name: "Grand Total", tier: "", period: "", minutes: averageMinutes(observations), metrics: kind.metrics(observations), isTotal: true };
  const update = () => { save(); rerender(); };

  // Toolbar: Group By, view, columns, heatmap, compact, export
  const groupPicker = el("select", { "aria-label": "Group By", onChange: (e) => setView({ grouping: e.target.value }) },
    availableGroupings(settings).map((g) => el("option", { value: g.key, selected: g.key === grouping.key }, g.title)));
  const modeValue = table.mode === "periods" || table.compare ? view.grain : table.mode;
  const viewPicker = el("select", { "aria-label": "Period", onChange: (e) => {
    const value = e.target.value;
    if (value === "allDates" || value === "each") table.mode = value;
    else { table.mode = "periods"; view.grain = value; }
    save();
    setView({ grain: view.grain });
  } },
  [["week", "Week"], ["month", "Month"], ...(routinePeriods(settings).length ? [["pmRoutine", "PM Routine"]] : [])].map(([k, t]) => el("option", { value: k, selected: modeValue === k }, t)),
  // Comparing picks its own periods, so All Dates and Each Observation aren't offered.
  table.compare ? null : el("option", { disabled: true }, "──────"),
  table.compare ? null : el("option", { value: "allDates", selected: modeValue === "allDates" }, "All Dates"),
  table.compare ? null : el("option", { value: "each", selected: modeValue === "each" }, `Each ${kind.noun}`));
  // The Data Table's rows: one per group or observation in Showing's dates, or each group's history.
  const grainNoun = view.grain === "pmRoutine" ? "PM Routine" : view.grain;
  const rowsPicker = ttess ? null : el("select", { "aria-label": "Rows", onChange: (e) => { table.mode = e.target.value; update(); } },
    [["allDates", `One per ${grouping.title}`], ["periods", `Every ${grainTitle}`], ["each", "Each Observation"]]
      .map(([key, title]) => el("option", { value: key, selected: table.mode === key }, title)));
  const compareToggle = el("label", { className: "check" },
    el("input", { type: "checkbox", checked: table.compare, onChange: (e) => { table.compare = e.target.checked; update(); } }),
    "Compare with Previous Period");
  const heatPicker = el("select", { "aria-label": "Heatmap", onChange: (e) => { table.heatmap = e.target.value; update(); } },
    heatmaps.map((h) => el("option", { value: h.key, selected: table.heatmap === h.key }, h.key === "score" && kind.scaleMax >= 5 ? "Rating (1–5)" : h.title)));
  const columnsButton = el("button", { type: "button", className: "secondary", "aria-expanded": view.columnsOpen ? "true" : "false",
    onClick: () => setView({ columnsOpen: !view.columnsOpen }) }, "Columns…");

  if (table.compare) {
    return el("div", {},
      el("div", { className: "table-toolbar" },
        el("label", { className: "check" }, "Group By", groupPicker),
        el("label", { className: "check" }, ttess ? "Period" : "Compare By", viewPicker),
        compareToggle),
      compareView(ttess ? filteredTTESS(data, { ignoreDates: true }) : applyFilters(all, settings, null, { ignoreDates: true }), grouping, view.grain, settings, update, rerender));
  }
  const formattingButton = el("button", { type: "button", className: "secondary", "aria-expanded": view.formattingOpen ? "true" : "false",
    onClick: () => setView({ formattingOpen: !view.formattingOpen }) }, table.rules.length ? `Formatting (${table.rules.length})…` : "Formatting…");

  const toolbar = el("div", { className: "table-toolbar" },
    el("label", { className: "check" }, "Group By", groupPicker),
    ttess ? el("label", { className: "check" }, "Period", viewPicker) : el("label", { className: "check" }, "Rows", rowsPicker),
    compareToggle,
    columnsButton,
    formattingButton,
    el("label", { className: "check" }, "Heatmap", heatPicker),
    el("label", { className: "check" }, el("input", { type: "checkbox", checked: table.compact, onChange: (e) => { table.compact = e.target.checked; update(); } }), "Compact Columns"),
    el("button", { type: "button", className: "secondary", onClick: () => exportCSV(visible, rows, total, grouping, ttess) }, "Export CSV"),
    info("Click a column heading to sort; again to reverse. Click a row to filter to that " + grouping.title.toLowerCase() + ` (again to clear). Each kind of row remembers its own columns.`));

  const page = el("div", {}, ttess ? null : showingBar(view, setView, settings, {
    caption: table.mode === "periods" ? `Every ${grainNoun} in the filters` : scope.caption,
    explanation: `The table covers ${showingHelp(view)}. Rows › Every ${grainTitle} lists each group's history instead: one row for every ${grainNoun} in the filters, whatever Showing is.` }), toolbar);
  if (view.columnsOpen) page.append(columnsPanel(columns, hidden, update));
  if (view.formattingOpen) page.append(formattingPanel(columns, update));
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
  const sections = kind.sections;
  return el("section", { className: "card columns-panel" },
    el("div", { className: "row", style: "margin-top:0" },
      el("strong", {}, "Quick Choices"),
      el("button", { type: "button", className: "link", onClick: () => setHidden([]) }, "Show Default Columns"),
      kind.presets.map(([title, keep]) => el("button", { type: "button", className: "link", onClick: () => quick(keep) }, title))),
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
    const heat = c.kind === "score" && !row.isTotal ? heatClass(value, averages[c.id]) : "";
    const className = [c.kind === "text" ? "" : "number", heat].join(" ").trim();
    // A formatting rule colors a number cell the heatmap doesn't (never the Grand Total).
    const rule = !heat && !row.isTotal && c.kind !== "text" && value != null ? matchingRule(c, value) : null;
    // In the Grand Total row a cell with nothing in it is a plain cell, not an empty header.
    const text = cellText(c, row);
    return el(row.isTotal && text !== "" ? "th" : "td", {
      className: className || null,
      style: rule ? `background-color:${ruleColors[rule.color]}` : null,
      title: rule ? ruleSummary(rule, [c]) : null,
    }, text);
  });
  // An observation's row opens it (not T-TESS); a group's row filters to that group.
  const opens = (row) => row.observation && kind !== kinds.ttess;
  const body = el("tbody", {}, sorted.map((row) => {
    const action = opens(row) ? () => openObservation(row.observation) : canFilter ? () => toggleFilter(grouping.key, row.name, rerender) : null;
    return el("tr", {
      className: action ? "clickable" : null,
      title: opens(row) ? "Open the observation" : canFilter ? `Filter to ${row.name}` : null,
      onClick: action,
      ...keyboardRow(action),
    }, cells(row));
  }));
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

function exportCSV(columns, rows, total, grouping, ttess) {
  const quote = csvField;
  const line = (row) => columns.map((c) => {
    const text = cellText(c, row);
    return quote(text === "–" ? "" : text);
  }).join(",");
  const csv = [columns.map((c) => quote(c.title)).join(","), ...rows.map(line), line(total)].join("\n");
  const link = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `${ttess ? "T-TESS " : ""}Data Table by ${grouping.title}.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}


// MARK: Formatting rules (ConditionalFormatRule in the app)

const comparisons = [
  { key: "lessThan", title: "Less Than", symbol: "<", test: (n, v) => n < v },
  { key: "atMost", title: "Less Than or Equal To", symbol: "≤", test: (n, v) => n <= v },
  { key: "greaterThan", title: "Greater Than", symbol: ">", test: (n, v) => n > v },
  { key: "atLeast", title: "Greater Than or Equal To", symbol: "≥", test: (n, v) => n >= v },
  { key: "equal", title: "Equal To", symbol: "=", test: (n, v) => Math.abs(n - v) < 0.005 },
  { key: "between", title: "Between", symbol: "between", test: (n, v, u) => n >= Math.min(v, u) && n <= Math.max(v, u) },
];

// Red, Orange, and Blue are the score band colors (red below 2, amber 2s, blue 3 and up), so the
// score scale matches the profile bars and the Score heatmap, like the app's FormatColor.
const ruleColors = {
  Red: "rgba(227, 73, 72, 0.3)", Orange: "rgba(237, 161, 0, 0.32)", Yellow: "rgba(255, 204, 0, 0.32)",
  Green: "rgba(46, 125, 70, 0.26)", Blue: "rgba(16, 113, 182, 0.26)", Purple: "rgba(175, 82, 222, 0.24)",
};

/// The first rule that applies to the column and matches the number; rules are checked top to bottom.
function matchingRule(column, number) {
  return table.rules.find((rule) => {
    const applies = rule.scope === "allScores" ? column.kind === "score" : rule.scope === column.id;
    const comparison = comparisons.find((c) => c.key === rule.comparison);
    // A score is judged as it's shown: a cell reading "3.00" meets "at least 3".
    return applies && comparison?.test(column.kind === "score" && number != null ? asShown(number) : number, rule.value, rule.upper);
  }) ?? null;
}

const numberText = (v) => upTo(v, 2);

function ruleSummary(rule, columns) {
  const target = rule.scope === "allScores" ? "Score columns" : columns.find((c) => c.id === rule.scope)?.title ?? "Missing column";
  const comparison = comparisons.find((c) => c.key === rule.comparison);
  const condition = rule.comparison === "between"
    ? `between ${numberText(rule.value)} and ${numberText(rule.upper)}`
    : `${comparison.symbol} ${numberText(rule.value)}`;
  return `${target} ${condition}`;
}

/// The app's score colors: blue at 3 and above, orange in the 2s, red below 2
/// (ConditionalFormatRule.scoreScale).
const scoreScale = () => [
  { scope: "allScores", comparison: "atLeast", value: 3, upper: 3, color: "Blue" },
  { scope: "allScores", comparison: "atLeast", value: 2, upper: 3, color: "Orange" },
  { scope: "allScores", comparison: "lessThan", value: 2, upper: 3, color: "Red" },
];

function formattingPanel(columns, update) {
  const numeric = columns.filter((c) => c.kind !== "text");
  const ruleRow = (rule, index) => {
    const set = (changes) => { Object.assign(rule, changes); update(); };
    const move = (offset) => {
      const target = index + offset;
      if (target < 0 || target >= table.rules.length) return;
      [table.rules[index], table.rules[target]] = [table.rules[target], table.rules[index]];
      update();
    };
    const number = (key) => el("input", { type: "number", step: "0.1", value: rule[key], style: "width:5em", "aria-label": key === "value" ? "Value" : "Up to",
      onChange: (e) => { const v = parseFloat(e.target.value); if (!Number.isNaN(v)) set({ [key]: v }); } });
    return el("div", { className: "rule-row" },
      el("span", { className: "swatch", style: `background:${ruleColors[rule.color]}` }),
      el("select", { "aria-label": "Columns", onChange: (e) => set({ scope: e.target.value }) },
        el("option", { value: "allScores", selected: rule.scope === "allScores" }, "Score columns"),
        numeric.map((c) => el("option", { value: c.id, selected: rule.scope === c.id }, c.title))),
      el("select", { "aria-label": "Condition", onChange: (e) => set({ comparison: e.target.value }) },
        comparisons.map((c) => el("option", { value: c.key, selected: rule.comparison === c.key }, c.title))),
      number("value"),
      rule.comparison === "between" ? ["and", number("upper")] : null,
      el("select", { "aria-label": "Color", onChange: (e) => set({ color: e.target.value }) },
        Object.keys(ruleColors).map((name) => el("option", { value: name, selected: rule.color === name }, name))),
      el("button", { type: "button", className: "link", "aria-label": "Move up", disabled: index === 0, onClick: () => move(-1) }, "↑"),
      el("button", { type: "button", className: "link", "aria-label": "Move down", disabled: index === table.rules.length - 1, onClick: () => move(1) }, "↓"),
      el("button", { type: "button", className: "link", onClick: () => { table.rules.splice(index, 1); update(); } }, "Remove"));
  };
  return el("section", { className: "card" },
    el("h3", {}, "Conditional Formatting"),
    table.rules.length ? table.rules.map(ruleRow) : el("p", { className: "muted" }, "No rules yet."),
    el("div", { className: "row" },
      el("button", { type: "button", className: "secondary", onClick: () => {
        table.rules.push({ scope: "allScores", comparison: "lessThan", value: 2.5, upper: 3, color: "Red" });
        update();
      } }, "Add Rule"),
      el("button", { type: "button", className: "secondary", onClick: () => { table.rules.push(...scoreScale()); update(); } }, "Add Score Color Scale"),
      table.rules.length ? el("button", { type: "button", className: "link", onClick: () => { table.rules = []; update(); } }, "Remove All Rules") : null),
    el("p", { className: "muted small" }, "Rules are checked from top to bottom, and the first one that matches colors the cell. The color scale shades scores of 3 and up blue, the 2s orange, and below 2 red, like the profile bars. A heatmap, when on, colors score cells instead."));
}

// MARK: Compare with Previous Period (CompareTable in the app)

const ttessCompareMetrics = [
  { key: "evaluationCount", title: "Evaluation Count", value: (m) => m.count, kind: "count" },
  { key: "uniqueTeachers", title: "Unique Teachers", value: (m) => m.teachers, kind: "count" },
  { key: "averageRating", title: "Average Rating (1–5)", value: (m) => m.average, kind: "score" },
  { key: "proficient", title: "% Proficient or Above", value: (m) => m.proficientShare, kind: "percent" },
];

const compareMetrics = [
  { key: "count", title: "Observation Count", value: (m) => m.count, kind: "count" },
  { key: "uniqueTeachers", title: "Unique Teachers", value: (m) => m.uniqueTeachers, kind: "count" },
  { key: "average", title: "Observation Average", value: (m) => m.average, kind: "score" },
  { key: "highQuality", title: "High Quality", value: (m) => m.highQualityRate, kind: "percent" },
  { key: "actionStep", title: "% With Action Step", value: (m) => m.actionStepRate, kind: "percent" },
];

function metricText(metric, value) {
  if (metric.kind === "count") return format.whole(value);
  if (metric.kind === "score") return format.score(value);
  return format.percent(value);
}

function changeText(metric, before, now) {
  // An average or a share needs both periods: a group with none before didn't rise from zero.
  if (metric.kind !== "count" && (now == null || before == null)) return "–";
  const delta = (now ?? 0) - (before ?? 0);
  if (metric.kind === "count") return (delta > 0 ? "+" : "") + Math.round(delta).toLocaleString();
  return metric.kind === "score" ? signed(delta) : signedPoints(delta);
}

function changeArrow(metric, before, now) {
  const text = changeText(metric, before, now);
  if (text === "–") return null;
  const delta = (now ?? 0) - (before ?? 0);
  // A change too small to show ("+0.00") is no change.
  if (!/[1-9]/.test(text)) return el("span", { className: "change neutral" }, "=");
  return el("span", { className: `change ${delta > 0 ? "up" : "down"}`, "aria-label": delta > 0 ? "up" : "down" }, delta > 0 ? "▲" : "▼");
}

function compareView(observations, grouping, grain, settings, update, rerender) {
  const list = kind === kinds.ttess ? ttessCompareMetrics : compareMetrics;
  const metrics = grouping.key === "teacher" ? list.filter((m) => m.key !== "uniqueTeachers") : list;
  const trendMetric = metrics.find((m) => m.key === table.compareMetric) ?? metrics[0];
  const all = buckets(observations, grain, routinePeriods(settings));
  // The chosen period, or the latest.
  const chosen = all.findLastIndex((b) => b.period.start.getTime() === table.compareStart);
  const selectedIndex = chosen >= 0 ? chosen : all.length - 1;
  const window = all.slice(Math.max(0, selectedIndex - 2), selectedIndex + 1);

  const modeButtons = el("div", { className: "segmented", role: "radiogroup", "aria-label": "View" },
    [["selected", "Selected vs. Previous"], ["trend", "Three-Period Trend"]].map(([key, title]) => el("button", {
      type: "button", role: "radio", "aria-checked": table.compareMode === key ? "true" : "false",
      className: table.compareMode === key ? "selected" : null,
      onClick: () => { table.compareMode = key; update(); },
    }, title)));
  const periodPicker = el("select", { "aria-label": "Selected period", onChange: (e) => { table.compareStart = Number(e.target.value); update(); } },
    [...all].reverse().map((b) => el("option", { value: b.period.start.getTime(), selected: b === all[selectedIndex] }, b.period.label)));
  const metricPicker = table.compareMode === "trend"
    ? el("select", { "aria-label": "Metric", onChange: (e) => { table.compareMetric = e.target.value; update(); } },
      metrics.map((m) => el("option", { value: m.key, selected: m.key === trendMetric.key }, m.title)))
    : null;

  if (window.length === 0) {
    return el("section", { className: "card" }, el("p", { className: "muted" }, `No ${kind.noun.toLowerCase()}s for these filters.`));
  }
  const selected = window.at(-1);
  const previous = window.length > 1 ? window.at(-2) : null;
  const title = table.compareMode === "trend"
    ? `${trendMetric.title}: ${window.map((b) => b.period.label).join(" → ")}`
    : previous ? `${selected.period.label} vs. ${previous.period.label}` : selected.period.label;

  // Each group's metrics in each period of the window, then the Grand Total.
  const names = new Set();
  const groupsByPeriod = window.map((b) => {
    const groups = {};
    for (const o of b.observations) (groups[groupValue(grouping, o, settings)] ??= []).push(o);
    Object.keys(groups).forEach((n) => names.add(n));
    return Object.fromEntries(Object.entries(groups).map(([n, list]) => [n, kind.metrics(list)]));
  });
  const empty = kind.metrics([]);
  const rows = [...names].sort((a, b) => compareValues(grouping.key, a, b))
    .map((name) => ({ name, metrics: groupsByPeriod.map((g) => g[name] ?? empty) }));
  rows.push({ name: "Grand Total", metrics: window.map((b) => kind.metrics(b.observations)), isTotal: true });

  const canFilter = dimensions.some((d) => d.key === grouping.key);
  const rowElement = (row, cells) => {
    const action = canFilter && !row.isTotal ? () => toggleFilter(grouping.key, row.name, rerender) : null;
    return el("tr", {
      className: [row.isTotal ? "total" : "", action ? "clickable" : ""].join(" ").trim() || null,
      onClick: action,
      ...keyboardRow(action),
    }, el(row.isTotal ? "th" : "td", {}, row.name), cells);
  };

  let head;
  let body;
  if (table.compareMode === "trend") {
    head = el("tr", {}, el("th", {}, grouping.title), window.map((b) => el("th", { className: "number" }, b.period.label)));
    body = rows.map((row) => rowElement(row, row.metrics.map((m, index) => {
      const value = trendMetric.value(m);
      const before = index > 0 ? trendMetric.value(row.metrics[index - 1]) : null;
      return el(row.isTotal ? "th" : "td", { className: "number" },
        el("div", {}, metricText(trendMetric, value)),
        index > 0 ? el("div", { className: "small" }, changeArrow(trendMetric, before, value), " ", el("span", { className: "muted" }, changeText(trendMetric, before, value))) : null);
    })));
  } else {
    head = el("tr", {}, el("th", {}, grouping.title), metrics.map((m) => el("th", { className: "number" }, m.title)));
    body = rows.map((row) => {
      const now = row.metrics.at(-1);
      const before = row.metrics.length > 1 ? row.metrics.at(-2) : null;
      return rowElement(row, metrics.map((m) => el(row.isTotal ? "th" : "td", { className: "number" },
        now.count === 0 && m.kind !== "count" ? "–" : metricText(m, m.value(now)),
        before ? [" ", changeArrow(m, m.value(before), m.value(now))] : null)));
    });
  }

  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, title),
      info(`${kind === kinds.ttess ? "Average Rating: every dimension rated, from 1 (Improvement Needed) to 5 (Distinguished). % Proficient or Above: the share of evaluations averaging 3 or higher." : "High Quality: an observation whose average look-for score is 3.0 or higher. % With Action Step: the share of observations with at least one action step selected."} Comparing picks its own periods, so the date filter doesn't apply here. Click a row to filter to it.`)),
    el("div", { className: "table-toolbar" }, modeButtons, metricPicker, el("label", { className: "check" }, `Selected ${grain === "pmRoutine" ? "PM Routine" : grain[0].toUpperCase() + grain.slice(1)}`, periodPicker)),
    el("div", { className: "data-grid" }, el("table", {}, el("thead", {}, head), el("tbody", {}, body))));
}
