// Action Steps (the app's CoachingTrackerView): every action step assigned in the filtered
// observations, by category (from the Action Step Guides, with the admin's changes), phase,
// weekday, month, subject, and time of day, and Did the Action Step Work? (the category
// average from the assigning observation to the teacher's next one).

import { el, headline, card, info, table, barChart, chartBox, seriesColor } from "./ui.js";
import { lookFors } from "./metrics.js";
import { applyFilters, dateBounds } from "./filters.js";
import { clockMinutes } from "./datatable.js";
import { guideSteps, aliases, environmentKeys, monitoringKeys } from "./guides.js";

const categories = [
  { name: "Learning Environment", short: "Learning Environment" },
  { name: "Instructional Delivery", short: "Instructional Delivery" },
  { name: "Monitoring & Responding to Student Learning", short: "Monitoring & Responding" },
];
const shortCategory = (name) => categories.find((c) => c.name === name)?.short ?? name;
const phases = ["Instructional Internalization", "Instructional Implementation", "Instructional Delivery"];

/// "Teach Routines & Procedures" → "teach routines and procedures" (ActionStep.normalize).
export function normalize(name) {
  return name.toLowerCase().replaceAll("&", "and").replaceAll("-", " ").split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ");
}

const guide = new Map(guideSteps.map(([name, category]) => [normalize(name), category]));

/// A step's category: the admin's choice, then the guides, then words in its name.
export function categoryFor(stepName, overrides) {
  const key = normalize(stepName);
  if (overrides[key]) return overrides[key];
  const fromGuide = guide.get(key) ?? guide.get(aliases[key] ?? "");
  if (fromGuide) return fromGuide;
  if (environmentKeys.some((k) => key.includes(k))) return "Learning Environment";
  if (monitoringKeys.some((k) => key.includes(k))) return "Monitoring & Responding to Student Learning";
  return "Instructional Delivery";
}

/// An observation's average for one category's look-fors.
function categoryAverage(observation, category) {
  const values = lookFors.filter((l) => l.category === category).map((l) => observation.scores[l.name]).filter((v) => v != null);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

function hourLabel(hour) {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${hour < 12 ? "AM" : "PM"}`;
}

export function actionStepsPage({ data, view, setView }) {
  const { settings } = data;
  const overrides = settings.categoryOverrides ?? {};
  const observations = applyFilters(data.observations, settings);
  const assignments = observations.flatMap((o) => o.actionSteps.map((step) => ({
    // The phase set in the app's Action Step Mapping, if the district changed it.
    step: step.name, phase: settings.phaseOverrides?.[normalize(step.name)] ?? step.phase, category: categoryFor(step.name, overrides), campus: o.school, date: o.date,
    subject: o.subject || "Not Set", hour: clockMinutes(o.beginTime) != null ? Math.floor(clockMinutes(o.beginTime) / 60) : null,
  })));

  const counts = new Map();
  for (const a of assignments) counts.set(a.step, (counts.get(a.step) ?? 0) + 1);
  const most = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const page = el("div", {},
    el("div", { className: "headline-row single" },
      headline("Action Steps", assignments.length.toLocaleString(), { caption: most ? `Most assigned: ${most[0]} (${most[1].toLocaleString()})` : "Assigned in these filters" })));

  // The steps, most assigned first (optionally by campus)
  const showsCampus = Boolean(view.actionStepsByCampus);
  const rows = new Map();
  for (const a of assignments) {
    const key = `${a.category}|${a.phase}|${a.step}${showsCampus ? `|${a.campus}` : ""}`;
    const row = rows.get(key) ?? { ...a, count: 0 };
    row.count += 1;
    rows.set(key, row);
  }
  const columns = [{ title: "Alignment" }, { title: "Category" }, { title: "Action Step" }];
  if (showsCampus) columns.push({ title: "Campus" });
  columns.push({ title: "Count", numeric: true });
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Action Steps"),
      el("label", { className: "check" }, el("input", { type: "checkbox", checked: showsCampus, onChange: (e) => setView({ actionStepsByCampus: e.target.checked }) }), "Show Campus"),
      info("Alignment is the look-for category the step supports (from the Action Step Guides, or the district's own choice); Category is the step's phase.")),
    assignments.length
      ? table(columns, [...rows.values()].sort((a, b) => b.count - a.count || a.step.localeCompare(b.step)).map((r) => {
        const cells = [shortCategory(r.category), r.phase, r.step];
        if (showsCampus) cells.push(r.campus);
        cells.push(r.count.toLocaleString());
        return { cells, sort: [...cells.slice(0, -1), r.count] };
      }))
      : el("p", { className: "muted" }, "No action steps in these filters.")));

  // Charts
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const byWeekday = weekdays.map(() => 0);
  for (const a of assignments) if (a.date && a.date.getDay() >= 1 && a.date.getDay() <= 5) byWeekday[a.date.getDay() - 1] += 1;
  const monthKey = (d) => new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const months = [...new Set(assignments.filter((a) => a.date).map((a) => monthKey(a.date)))].sort((a, b) => a - b);
  const monthLabels = months.map((m) => new Date(m).toLocaleDateString(undefined, { month: "short", year: "numeric" }));
  const stacked = (label, groups, groupOf) => chartBox({
    label,
    chart: {
      type: "bar",
      data: {
        labels: monthLabels,
        datasets: groups.map((g, i) => ({ label: shortCategory(g), backgroundColor: seriesColor(i),
          data: months.map((m) => assignments.filter((a) => a.date && monthKey(a.date) === m && groupOf(a) === g).length) })),
      },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } }, scales: { x: { stacked: true }, y: { stacked: true, ticks: { precision: 0 } } } },
    },
  });
  const subjects = [...assignments.reduce((m, a) => m.set(a.subject, (m.get(a.subject) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
  const grid = el("div", { className: "card-grid" },
    card("By Day of Week", barChart(weekdays, byWeekday, { label: "Action Steps" })),
    card("By Month and Phase", stacked("By Month and Phase", phases, (a) => a.phase)),
    card("By Month and Category", stacked("By Month and Category", categories.map((c) => c.name), (a) => a.category)),
    card("By Subject", barChart(subjects.map(([s]) => s), subjects.map(([, c]) => c), { label: "Action Steps" })));
  const hours = assignments.map((a) => a.hour).filter((h) => h != null);
  if (hours.length) {
    const keys = [...new Set(hours)].sort((a, b) => a - b);
    grid.append(card("By Time of Day", barChart(keys.map(hourLabel), keys.map((h) => hours.filter((x) => x === h).length), { label: "Action Steps" })));
  }
  page.append(grid);

  // Did the action step work? Any later observation of the teacher counts as the follow-up.
  const bounds = dateBounds(settings);
  const isAssignment = (o) => !bounds || (o.date && o.date >= bounds.start && o.date < bounds.end);
  const history = new Map();
  for (const o of applyFilters(data.observations, settings, null, { ignoreDates: true })) {
    if (!o.date) continue;
    const key = o.employeeID || o.teacher;
    if (!history.has(key)) history.set(key, []);
    history.get(key).push(o);
  }
  const changes = new Map();
  for (const list of history.values()) {
    list.sort((a, b) => a.date - b.date);
    list.forEach((o, index) => {
      if (!o.actionSteps.length || !isAssignment(o)) return;
      const next = list.slice(index + 1).find((x) => x.date > o.date);
      if (!next) return;
      for (const step of o.actionSteps) {
        const category = categoryFor(step.name, overrides);
        const before = categoryAverage(o, category), after = categoryAverage(next, category);
        if (before == null || after == null) continue;
        const key = `${step.phase}|${step.name}`;
        const entry = changes.get(key) ?? { step: step.name, category, values: [] };
        entry.values.push(after - before);
        changes.set(key, entry);
      }
    });
  }
  const onlyWellSampled = view.impactAll !== true;
  const impact = [...changes.values()].filter((c) => !onlyWellSampled || c.values.length >= 5).map((c) => ({
    ...c, pairs: c.values.length, average: c.values.reduce((a, b) => a + b, 0) / c.values.length,
    improved: c.values.filter((v) => v > 0).length / c.values.length,
  })).sort((a, b) => b.average - a.average || a.step.localeCompare(b.step));
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Did the Action Step Work? (Beta)"),
      el("label", { className: "check" }, el("input", { type: "checkbox", checked: onlyWellSampled, onChange: (e) => setView({ impactAll: !e.target.checked }) }), "Only steps with 5 or more follow-ups"),
      info("For each action step assigned in the filtered dates, the change in the teacher's average for the step's category from the observation where it was assigned to their next observation. One observation is a snapshot, so treat these as early signals, especially for steps with few follow-ups. Improved is the share of follow-ups where the category average went up.")),
    impact.length
      ? table([{ title: "Action Step" }, { title: "Category" }, { title: "Follow-Ups", numeric: true }, { title: "Average Change", numeric: true }, { title: "Improved", numeric: true }],
        impact.map((r) => ({
          cells: [r.step, shortCategory(r.category), r.pairs.toLocaleString(), `${r.average >= 0 ? "+" : ""}${r.average.toFixed(2)}`, `${Math.round(r.improved * 100)}%`],
          sort: [r.step, r.category, r.pairs, r.average, r.improved],
          tints: { 3: r.average >= 0.005 ? "good" : r.average <= -0.005 ? "late" : "" },
        })))
      : el("p", { className: "muted" }, onlyWellSampled ? "No action step has 5 follow-ups yet. Turn off the filter to see them all." : "No action steps have a later observation yet.")));
  return page;
}
