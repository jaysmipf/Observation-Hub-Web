// Action Steps (the app's ActionStepsView): every action step assigned in the filtered
// observations, by category (from the Action Step Guides, with the admin's changes), phase,
// weekday, month, subject, and time of day; Did the Action Step Work? (the category average from
// the assigning observation to its follow-up, beside the typical change); and Same Step Again and Again.

import { el, displayDate, headline, card, info, table, barChart, chartBox, seriesColor, periodAxis, colorFor } from "./ui.js";
import { lookFors, format, signed } from "./metrics.js";
import { scopeOf, showingBar, showingHelp, everyDateNote } from "./showing.js";
import { applyFilters, dateBounds, toggleValue } from "./filters.js";
import { dayTimeGrid, dayTimeExplanation } from "./timeofday.js";
import { clockMinutes } from "./datatable.js";
import { guideSteps, guidePhases, aliases, environmentKeys, monitoringKeys } from "./guides.js";

const categories = [
  { name: "Learning Environment", short: "Learning Environment" },
  { name: "Instructional Delivery", short: "Instructional Delivery" },
  { name: "Monitoring & Responding to Student Learning", short: "Monitoring & Responding" },
];
const shortCategory = (name) => categories.find((c) => c.name === name)?.short ?? name;
const phases = ["Instructional Internalization", "Instructional Implementation", "Instructional Delivery"];
/// For a step the observer wrote that isn't in the Action Step Guides.
const writtenPhase = "Written by Observer";

/// "Teach Routines & Procedures" → "teach routines and procedures" (ActionStep.normalize).
export function normalize(name) {
  return name.toLowerCase().replaceAll("&", "and").replaceAll("-", " ").split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ");
}

const guide = new Map(guideSteps.map(([name, category]) => [normalize(name), category]));

/// The guides' phase for a step, if it's in the guides.
const phaseByKey = new Map(guideSteps.map(([name]) => [normalize(name), guidePhases[name]]));
const guidePhase = (name) => { const key = normalize(name); return phaseByKey.get(key) ?? phaseByKey.get(aliases[key] ?? ""); };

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

export function actionStepsPage({ data, view, setView }) {
  const { settings } = data;
  const overrides = settings.categoryOverrides ?? {};
  const observations = applyFilters(data.observations, settings);
  const scope = scopeOf(observations, settings, view);
  // A step the observer wrote counts too, as on the profiles and in % With Action Step. Only a step
  // in the guides has a phase.
  const stepsOf = (o) => [...o.actionSteps, ...(o.nextActionStep
    ? [{ name: o.nextActionStep, phase: guidePhase(o.nextActionStep) ?? writtenPhase }] : [])];
  const assigned = (list) => list.flatMap((o) => stepsOf(o).map((step) => ({
    // The phase set in the app's Action Step Mapping, if the district changed it.
    step: step.name, phase: settings.phaseOverrides?.[normalize(step.name)] ?? step.phase, category: categoryFor(step.name, overrides), campus: o.school, date: o.date,
    subject: o.subject || "Not Set", hour: clockMinutes(o.beginTime) != null ? Math.floor(clockMinutes(o.beginTime) / 60) : null,
  })));
  const assignments = assigned(scope.observations);
  // The charts by month show every month in the filters.
  const everyAssignment = assigned(observations);

  const counts = new Map();
  for (const a of assignments) counts.set(a.step, (counts.get(a.step) ?? 0) + 1);
  const most = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const page = el("div", {},
    showingBar(view, setView, settings, { caption: scope.caption,
      explanation: `The number, the Action Steps table, and the subject and day and time breakdowns cover ${showingHelp(view)}. The charts by month, Did the Action Step Work?, and Same Step Again and Again need history, so they always cover every date in the filters.` }),
    el("div", { className: "headline-row single" },
      headline("Action Steps", assignments.length.toLocaleString(), { caption: most ? `Most assigned: ${most[0]} (${most[1].toLocaleString()})` : `None assigned ${scope.name}` })));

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
      : el("p", { className: "muted" }, `No action steps assigned ${scope.name}.`)));

  // Charts
  const monthKey = (d) => new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const months = [...new Set(everyAssignment.filter((a) => a.date).map((a) => monthKey(a.date)))].sort((a, b) => a - b);
  const monthLabels = months.map((m) => new Date(m).toLocaleDateString(undefined, { month: "short", year: "numeric" }));
  // Phases take colors by position; categories keep their own (see colorFor).
  const stacked = (label, groups, groupOf, color = seriesColor) => chartBox({
    label,
    numbers: { kind: "counts" },
    chart: {
      type: "bar",
      data: {
        labels: monthLabels,
        datasets: groups.map((g, i) => ({ label: shortCategory(g), backgroundColor: color(i, g),
          data: months.map((m) => everyAssignment.filter((a) => a.date && monthKey(a.date) === m && groupOf(a) === g).length) })),
      },
      options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } }, scales: { x: { ...periodAxis(monthLabels), stacked: true }, y: { stacked: true, ticks: { precision: 0 } } } },
    },
  });
  const subjects = [...assignments.reduce((m, a) => m.set(a.subject, (m.get(a.subject) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
  const grid = el("div", { className: "card-grid" },
    card("By Month and Phase", stacked("By Month and Phase", everyAssignment.some((a) => a.phase === writtenPhase) ? [...phases, writtenPhase] : phases, (a) => a.phase)),
    card("By Month and Category", stacked("By Month and Category", categories.map((c) => c.name), (a) => a.category, (i, g) => colorFor(g, i))),
    card("By Subject", barChart(subjects.map(([s]) => s), subjects.map(([, c]) => c), { label: "Action Steps", byName: true })));
  page.append(grid);
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "By Day and Time"),
      info(`${dayTimeExplanation("action steps", "were assigned")} Click a day to filter to it.`)),
    dayTimeGrid(assignments.filter((a) => a.date).map((a) => ({ date: a.date, hour: a.hour })), "action steps",
      (day) => { toggleValue("weekday", day); setView({}); })));

  // Did the action step work? Follow-ups and typical changes come from every date.
  const bounds = dateBounds(settings);
  const isAssignment = (o) => !bounds || (o.date && o.date >= bounds.start && o.date < bounds.end);
  const everyDate = applyFilters(data.observations, settings, null, { ignoreDates: true });
  const categoryOf = (step) => categoryFor(step.name, overrides);
  const pairs = actionStepPairs(everyDate, { categoryOf, followUps: followUpObservations(data.cycles), isAssignment });
  const onlyWellSampled = view.impactAll !== true;
  const grouping = groupings.includes(view.impactGroup) ? view.impactGroup : "Action Step";
  const byStep = grouping === "Action Step";
  const impact = impactRows(pairs, grouping).filter((r) => !onlyWellSampled || r.pairs >= 5);
  const change = (v) => (v == null ? "Not Set" : signed(v));
  const pct = (v) => (v == null ? "Not Set" : format.percent(v));
  const tint = (v) => (v == null ? "" : v >= 0.005 ? "good" : v <= -0.005 ? "late" : "");
  const offset = byStep ? 1 : 0;
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Did the Action Step Work?"),
      el("label", { className: "check" }, "Group By",
        el("select", { "aria-label": "Group By", onChange: (e) => setView({ impactGroup: e.target.value }) },
          groupings.map((g) => el("option", { value: g, selected: g === grouping }, g)))),
      el("label", { className: "check" }, el("input", { type: "checkbox", checked: onlyWellSampled, onChange: (e) => setView({ impactAll: !e.target.checked }) }), "Only 5 or more follow-ups"),
      info("For each action step assigned in the filtered dates: the teacher's average for the step's category (Learning Environment, Instructional Delivery, or Monitoring & Responding) where it was assigned, and at the follow-up (the feedback cycle's follow-up observation when one is linked, else the teacher's next observation). Steps usually follow low scores, which tend to rise on their own, so Typical is how much the category usually changes from the same starting score between visits with no step in it, and Beyond Typical is the step's change minus that: above 0 means more growth than usual. Higher, Same, and Lower split the follow-ups (Same is within 0.05). Held is the share where the visit after the follow-up is still above where the teacher started. One visit is a snapshot, so read these alongside the number of follow-ups.")),
    everyDateNote(),
    impact.length
      ? table([{ title: grouping }, ...(byStep ? [{ title: "Category" }] : []), { title: "Follow-Ups", numeric: true }, { title: "Average Change", numeric: true },
        { title: "Typical", numeric: true }, { title: "Beyond Typical", numeric: true }, { title: "Higher", numeric: true }, { title: "Same", numeric: true },
        { title: "Lower", numeric: true }, { title: "Held", numeric: true }],
        impact.map((r) => ({
          cells: [r.name, ...(byStep ? [shortCategory(r.category)] : []), r.pairs.toLocaleString(), change(r.averageChange), change(r.typicalChange),
            change(r.beyondTypical), pct(r.higher), pct(r.same), pct(r.lower), pct(r.held)],
          sort: [r.name, ...(byStep ? [r.category] : []), r.pairs, r.averageChange, r.typicalChange ?? -99, r.beyondTypical ?? -99, r.higher, r.same, r.lower, r.held ?? -1],
          tints: { [2 + offset]: tint(r.averageChange), [4 + offset]: tint(r.beyondTypical) },
        })))
      : el("p", { className: "muted" }, onlyWellSampled ? "Nothing here has 5 follow-ups yet. Uncheck the box to see them all." : "No action steps have a follow-up yet.")));

  // Same Step Again and Again
  const repeated = repeatedSteps(everyDate, { categoryOf, isAssignment });
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Same Step Again and Again"),
      info("Teachers given the same action step at 3 or more observations, the latest in the filtered dates, whose average for the step's category hasn't risen since the first time (Change is the latest minus the first; Not Set when either visit had no scores in that category). A different step, more modeling, or a conversation may help.")),
    everyDateNote(),
    repeated.length
      ? table([{ title: "Teacher" }, { title: "Campus" }, { title: "Action Step" }, { title: "Times", numeric: true }, { title: "First" }, { title: "Latest" }, { title: "Change", numeric: true }],
        repeated.map((r) => ({
          cells: [r.teacher, r.campus, r.step, r.times.toLocaleString(), displayDate(r.first), displayDate(r.latest), change(r.change)],
          sort: [r.teacher, r.campus, r.step, r.times, r.first.getTime(), r.latest.getTime(), r.change ?? -99],
          tints: { 6: tint(r.change) },
        })))
      : el("p", { className: "muted" }, "No teacher has been given the same step 3 or more times without their category average rising.")));
  return page;
}

// MARK: Did the Action Step Work? (the app's ActionStepImpact and RepeatedStep)

const groupings = ["Action Step", "Category", "Observer", "Campus"];
/// Changes smaller than this count as Same.
const sameBand = 0.05;
const minimumBaseline = 5;
const teacherKey = (o) => o.employeeID || o.teacher;
const baselineKey = (category, score) => `${category}|${Math.round(score * 2) / 2}`;
const byDate = (a, b) => (a.date - b.date) || String(a.id).localeCompare(String(b.id));
/// One key for every spelling of a step ("Plan Critical Routines & Procedures" and "… and …",
/// known misspellings), like the app's corrected names.
const stepKey = (name) => { const key = normalize(name); return aliases[key] ?? key; };
/// The guide's exact name for a step, else the name as written.
const guideNames = new Map(guideSteps.map(([name]) => [normalize(name), name]));
export const stepName = (name) => guideNames.get(stepKey(name)) ?? name;

/// Each observation's feedback cycle follow-up observation, when one is linked.
export function followUpObservations(cycles) {
  const map = new Map();
  for (const c of cycles ?? []) {
    const id = c.cycle?.observationID, followUp = c.cycle?.followUpObservationID;
    if (id && followUp && !map.has(id)) map.set(id, followUp);
  }
  return map;
}

/// One entry per action step with a follow-up: the category average then and at the follow-up,
/// the typical change from that starting score (visits with no step in the category), and
/// whether the visit after the follow-up is still above the start.
export function actionStepPairs(observations, { categoryOf, followUps = new Map(), isAssignment = () => true }) {
  const history = new Map();
  for (const o of observations) {
    if (!o.date) continue;
    const key = teacherKey(o);
    if (!history.has(key)) history.set(key, []);
    history.get(key).push(o);
  }
  for (const list of history.values()) list.sort(byDate);

  const baseline = new Map();
  for (const list of history.values()) {
    list.forEach((o, index) => {
      const next = list.slice(index + 1).find((x) => x.date > o.date);
      if (!next) return;
      const stepped = new Set(o.actionSteps.map(categoryOf));
      for (const { name: category } of categories) {
        if (stepped.has(category)) continue;
        const before = categoryAverage(o, category), after = categoryAverage(next, category);
        if (before == null || after == null) continue;
        const entry = baseline.get(baselineKey(category, before)) ?? { sum: 0, count: 0 };
        entry.sum += after - before; entry.count += 1;
        baseline.set(baselineKey(category, before), entry);
      }
    });
  }
  const expected = (category, before) => {
    const found = baseline.get(baselineKey(category, before));
    return found && found.count >= minimumBaseline ? found.sum / found.count : null;
  };

  const pairs = [];
  for (const [key, list] of history) {
    const byID = new Map(list.map((o) => [o.id, o]));
    list.forEach((o, index) => {
      if (!o.actionSteps.length || !isAssignment(o)) return;
      const linked = byID.get(followUps.get(o.id));
      const followUp = linked && linked.date >= o.date && linked.id !== o.id ? linked : list.slice(index + 1).find((x) => x.date > o.date);
      if (!followUp) return;
      const after = list.find((x) => x.date > followUp.date);
      for (const step of o.actionSteps) {
        const category = categoryOf(step);
        const before = categoryAverage(o, category), then = categoryAverage(followUp, category);
        if (before == null || then == null) continue;
        const later = after ? categoryAverage(after, category) : null;
        pairs.push({ observationID: o.id, step, category, teacherKey: key, teacher: o.teacher, campus: o.school, observer: o.observer,
          assignedOn: o.date, followUpOn: followUp.date, before, after: then, change: then - before, expected: expected(category, before),
          held: later == null ? null : later > before });
      }
    });
  }
  return pairs.sort((a, b) => (a.assignedOn - b.assignedOn) || `${a.observationID}|${a.step.name}`.localeCompare(`${b.observationID}|${b.step.name}`));
}

export function impactRows(pairs, grouping) {
  const name = (p) => grouping === "Category" ? shortCategory(p.category) : grouping === "Observer" ? p.observer : grouping === "Campus" ? p.campus : stepName(p.step.name);
  const groups = new Map();
  for (const p of pairs) {
    const key = name(p) || "Not Set";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
  return [...groups].map(([key, list]) => {
    const compared = list.filter((p) => p.expected != null);
    const held = list.filter((p) => p.held != null);
    const share = (test) => list.filter(test).length / list.length;
    return { name: key, category: grouping === "Action Step" ? list[0].category : null, pairs: list.length,
      averageChange: mean(list.map((p) => p.change)), typicalChange: mean(compared.map((p) => p.expected)),
      beyondTypical: mean(compared.map((p) => p.change - p.expected)),
      higher: share((p) => p.change > sameBand), same: share((p) => Math.abs(p.change) <= sameBand), lower: share((p) => p.change < -sameBand),
      held: held.length ? held.filter((p) => p.held).length / held.length : null };
  }).sort((a, b) => (b.pairs - a.pairs) || (b.averageChange - a.averageChange) || a.name.localeCompare(b.name));
}

/// Teachers given the same step at 3 or more observations (the latest in `isAssignment`) whose
/// category average hasn't risen since the first.
export function repeatedSteps(observations, { categoryOf, minimum = 3, isAssignment = () => true }) {
  const history = new Map();
  for (const o of observations) {
    if (!o.date) continue;
    const key = teacherKey(o);
    if (!history.has(key)) history.set(key, []);
    history.get(key).push(o);
  }
  const found = [];
  for (const [key, list] of history) {
    const bySteps = new Map();
    for (const o of list) {
      for (const step of o.actionSteps) {
        const key = stepKey(step.name);
        if (!bySteps.has(key)) bySteps.set(key, { step, visits: new Map() });
        bySteps.get(key).visits.set(o.id, o);
      }
    }
    for (const { step, visits } of bySteps.values()) {
      if (visits.size < minimum) continue;
      const sorted = [...visits.values()].sort(byDate);
      const first = sorted[0], latest = sorted.at(-1);
      if (!isAssignment(latest)) continue;
      const category = categoryOf(step);
      const start = categoryAverage(first, category), end = categoryAverage(latest, category);
      const change = start == null || end == null ? null : end - start;
      if (change != null && change > sameBand) continue;
      found.push({ teacherKey: key, teacher: latest.teacher, campus: latest.school, step: stepName(step.name), category, times: sorted.length,
        first: first.date, latest: latest.date, change });
    }
  }
  return found.sort((a, b) => (b.times - a.times) || (b.latest - a.latest) || `${a.teacherKey}|${a.step}`.localeCompare(`${b.teacherKey}|${b.step}`));
}
