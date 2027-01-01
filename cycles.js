// Feedback Cycles (the app's FeedbackCyclesView): the district's feedback cycle records with the
// app's statuses (school days, NETWORKDAYS rules), charts by category, status, weekday, month,
// subject, and grade, what's waiting, timing by observer and campus, and every record.

import { el, displayDate, tile, headline, card, info, table, barChart, chartBox, seriesColor, periodAxis, colorFor, cycleBadge } from "./ui.js";
import { networkDays, holidayDays, holidaysFor, routinePeriods, cycleTimingFor, sharedCycleTiming, schoolDaysLabel, delayedAlert, format, upTo, wholePercent } from "./metrics.js";
import { displayName } from "./names.js";
import { scopeOf, showingBar, showingHelp, everyDateNote, asOfToday } from "./showing.js";
import { applyFilters, filters, dateBounds, toggleValue, compareValues } from "./filters.js";
import { dayTimeGrid, dayTimeExplanation, startHour } from "./timeofday.js";
import { observationContext } from "./observe.js";
import { actionRequiredCard, openCycle, openUploadedCycle } from "./cycledetail.js";
import { weekdayNames, median } from "./helpers.js";

/// Someone's name by their person ID, or "Name Not Available" when this browser doesn't have it.
/// The sample's people are its observers.
export function personLabel(id, data) {
  const key = String(id).toLowerCase();
  const name = data.personNames?.[key] ?? data.samplePeople?.[key];
  return name ? displayName(name) : "Name Not Available";
}

/// Who a cycle is assigned to: "Me", their name, or "Not Assigned".
export function assigneeName(record, data) {
  const id = record.cycle?.assignedTo;
  if (!id) return record.cycle ? "Not Assigned" : "";
  const me = observationContext().personID();
  return me && String(id).toLowerCase() === String(me).toLowerCase() ? "Me" : personLabel(id, data);
}

/// This page's own filters shown as chips: Observer, Status, and PM Routine always; the others
/// once chosen from More Filters (kept while the page redraws) or while they hold a value.
const primaryPageFilters = ["cycleObserver"];
const addedPageFilters = new Set();

/// The cycle list's search and Open Cycles Only, kept while the page redraws.
let listSearch = "";
let openOnly = false;

export const statuses = ["In Progress", "Feedback Delayed", "Assigned", "Follow-Up Delayed", "Complete", "Observation Date Blank"].map((key) => ({ key }));

/// The statuses a chart or legend shows: Observation Date Blank only when a cycle has it (only a
/// tracker sheet's rows usually can). The app's CycleStatus.shown(in:).
const shownStatuses = (counts) => statuses.filter((s) => s.key !== "Observation Date Blank" || counts[s.key]);

/// What a status means, with the district's timing (the app's CycleStatus.explanation). In All
/// Districts whose districts differ, "the school days the district allows" stands in for the number.
export function statusHelp(key, timing = sharedCycleTiming()) {
  const feedback = timing ? `within ${schoolDaysLabel(timing.feedbackDays)} of the observation` : "within the school days the district allows after the observation";
  const followUp = timing ? `within ${schoolDaysLabel(timing.followUpDays)} of the feedback` : "within the school days the district allows after the feedback";
  switch (key) {
    case "In Progress": return `Waiting for feedback, which is due ${feedback}`;
    case "Feedback Delayed": return `No feedback ${feedback}`;
    case "Assigned": return `Feedback given; the follow-up is due ${followUp}`;
    case "Follow-Up Delayed": return `No follow-up ${followUp}`;
    case "Observation Date Blank": return "No observation date, so nothing can be counted";
    default: return "Feedback given and followed up";
  }
}

/// A status's chart color, like the app's CycleStatus.chartColor, from the bright chart series:
/// In Progress the chart blue, Assigned sky, Feedback Delayed raspberry, Follow-Up Delayed purple,
/// Complete lime (at least 15 ΔE apart with color blindness simulated). Read when drawing, so dark
/// mode and the district's colors apply.
export function statusColor(key) {
  const dark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  switch (key) {
    case "In Progress": return seriesColor(0);
    case "Assigned": return dark ? "#91ceee" : "#179ce7";
    case "Feedback Delayed": return dark ? "#ee548c" : "#e0306f";
    case "Follow-Up Delayed": return dark ? "#b93eee" : "#991de7";
    case "Complete": return dark ? "#b0dc81" : "#5e9a0c";
    default: return "#8e8e93";
  }
}

const toDate = (seconds) => (seconds != null ? new Date(seconds * 1000) : null);

/// A feedback cycle record as the pages use it, with names shown like the app's (observer
/// names matched to observers in Data Quality).
export function cycleRecord(raw, settings) {
  const observerKey = (raw.observer ?? "").trim().toLowerCase();
  // Teachers matched in Data Quality by campus and the sheet's name (NameStyle.feedbackTeacher).
  const matchedTeacher = settings.teacherAliases?.[`${raw.campus ?? ""}|${(raw.teacher ?? "").trim().toLowerCase()}`];
  return {
    campus: raw.campus ?? "",
    teacher: displayName(matchedTeacher ?? raw.teacher ?? ""),
    observer: settings.observerAliases?.[observerKey] ?? displayName(raw.observer ?? ""),
    grade: gradeName(raw.gradeLevel ?? ""),
    subject: raw.subject ?? "",
    category: raw.actionStepCategory ?? "",
    actionStep: raw.actionStep ?? "",
    observationDate: toDate(raw.observationDate),
    feedbackDate: toDate(raw.feedbackDate),
    followUpDate: toDate(raw.followUpDate),
    // How the feedback was given ("in_person", "email"), for cycles from Observation Hub.
    feedbackMethod: raw.cycle?.feedbackMethod ?? null,
    // Cycles from Observation Hub (assignee, observer, links, notes); none for tracker records.
    cycle: raw.cycle ?? null,
    // From a tracker sheet: the rest of the row, and the teacher when the upload was certain.
    classPeriod: raw.classPeriod ?? "",
    progress: raw.progress ?? "",
    notes: raw.cycle ? "" : raw.notes ?? "",
    teacherEmployeeID: raw.cycle?.teacherEmployeeID ?? raw.teacherEmployeeID ?? null,
  };
}

/// The sheet's formula: Complete with a follow-up date; Feedback Delayed when feedback hasn't
/// happened the district's school days (2 unless changed) after the observation; Follow-Up Delayed
/// the same after the feedback; otherwise Assigned (feedback given) or In Progress.
export function cycleStatus(record, allHolidays, today = new Date()) {
  const holidays = holidaysFor(record.campus, allHolidays);
  // The sheet's formula looks at the date first: without one nothing else can be counted.
  if (!record.observationDate) return "Observation Date Blank";
  if (record.followUpDate) return "Complete";
  const timing = cycleTimingFor(record.campus);
  if (!record.feedbackDate && networkDays(record.observationDate, today, holidays) - 1 >= timing.feedbackDays) return "Feedback Delayed";
  if (record.feedbackDate && networkDays(record.feedbackDate, today, holidays) - 1 >= timing.followUpDays) return "Follow-Up Delayed";
  return record.feedbackDate ? "Assigned" : "In Progress";
}

const gradeWords = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth"];

/// The sheet's grades in the observation system's words: "5" → "Fifth", "K" → "Kindergarten".
function gradeName(grade) {
  const trimmed = grade.trim();
  const name = trimmed.toLowerCase();
  if (["k", "kg", "kinder", "kindergarten"].includes(name)) return "Kindergarten";
  if (["pk", "pre-k", "prek", "pre-kindergarten", "prekindergarten"].includes(name)) return "Pre-K";
  const digits = name.replace(/\D/g, "");
  const rest = name.replace(/\d/g, "").replace("grade", "").trim();
  const number = parseInt(digits, 10);
  if (number >= 1 && number <= 12 && ["", "st", "nd", "rd", "th"].includes(rest)) return gradeWords[number - 1];
  return trimmed;
}

const notSet = "Not Set";

const monthOf = (date) => (date ? date.toLocaleDateString(undefined, { month: "long", year: "numeric" }) : notSet);

/// This page's own filters, like the app's Feedback Cycles filters (CycleDimension): each
/// reads a record's value. Campus, Grade, Day of Week, and the dates are shared with the other pages.
function pageFilters(routines) {
  const routineOf = (date) => (date ? routines.find((p) => date >= p.start && date < p.end)?.label ?? notSet : notSet);
  return [
    { key: "cycleObserver", title: "Observer", all: "All Observers", value: (r) => r.observer || notSet },
    { key: "cycleSubject", title: "Subject", all: "All Subjects", value: (r) => r.subject || notSet },
    { key: "cycleCategory", title: "Action Step Category", all: "All Categories", value: (r) => r.category || notSet },
    { key: "cycleStatus", title: "Status", all: "All Statuses", value: (r) => r.status,
      sort: (a, b) => statuses.findIndex((s) => s.key === a) - statuses.findIndex((s) => s.key === b) },
    { key: "cycleMonth", title: "Month", all: "All Months", value: (r) => monthOf(r.observationDate), sortValue: (r) => r.observationDate?.getTime() ?? 0 },
    ...(routines.length ? [{ key: "cycleRoutine", title: "PM Routine", all: "All PM Routines", value: (r) => routineOf(r.observationDate),
      sort: (a, b) => routines.findIndex((p) => p.label === a) - routines.findIndex((p) => p.label === b) }] : []),
  ];
}

/// The records the shared filters keep (Campus, Grade, Day of Week, and the dates, by observation date) and
/// this page's own choices; `except` leaves one of the page's filters out, for its own list.
export function filteredRecords(records, settings, view, choices, except = null) {
  const campuses = filters.selections.campus ? new Set(filters.selections.campus) : null;
  // All Districts: the District filter, shared with the other pages.
  const districts = filters.selections.district && settings.districtByCampus ? new Set(filters.selections.district) : null;
  const grades = filters.selections.grade ? new Set(filters.selections.grade) : null;
  const weekdays = filters.selections.weekday ? new Set(filters.selections.weekday) : null;
  const bounds = dateBounds(settings);
  const hidden = new Set(filters.hiddenCampuses);
  return records.filter((r) => {
    if (hidden.has(r.campus)) return false;
    if (campuses && !campuses.has(r.campus || notSet)) return false;
    if (districts && !districts.has(settings.districtByCampus[r.campus] || notSet)) return false;
    if (grades && !grades.has(r.grade || notSet)) return false;
    if (weekdays && !weekdays.has(r.observationDate ? weekdayNames[r.observationDate.getDay()] : notSet)) return false;
    if (bounds && (!r.observationDate || r.observationDate < bounds.start || r.observationDate >= bounds.end)) return false;
    return choices.every((f) => f.key === except || !view[f.key] || f.value(r) === view[f.key]);
  });
}

/// Slices may carry their own `color` (statuses); others use the chart series colors.
function donut(label, slices, onSelect) {
  const shown = slices.filter((s) => s.count > 0);
  const total = shown.reduce((a, s) => a + s.count, 0);
  return chartBox({
    label,
    numbers: { kind: "donut", always: true },
    chart: {
      type: "doughnut",
      data: { labels: shown.map((s) => s.name), datasets: [{ data: shown.map((s) => s.count), backgroundColor: shown.map((s) => s.color ?? colorFor(s.name, s.order)) }] },
      options: {
        maintainAspectRatio: false,
        onClick: (_, elements) => { if (elements[0] && onSelect) onSelect(shown[elements[0].index].name); },
        plugins: {
          legend: { position: "bottom" },
          tooltip: { callbacks: { label: (item) => `${item.label}: ${item.parsed.toLocaleString()} (${wholePercent(item.parsed / total)})` } },
        },
      },
    },
  });
}

/// The page's records with their statuses, worked out once for the page and its filters.
const recordsOf = new WeakMap();
function statusRecords(data, holidays = holidayDays(data.settings), today = new Date()) {
  if (!recordsOf.has(data.cycles)) {
    recordsOf.set(data.cycles, data.cycles.map((raw) => {
      const record = cycleRecord(raw, data.settings);
      record.status = cycleStatus(record, holidays, today);
      return record;
    }));
  }
  return recordsOf.get(data.cycles);
}

/// This page's own filters for the page's one filter bar (app.js renderFilterBar), beside the shared
/// ones: { chips, more: [{ key, title }], add(key), isActive, clear(), summary }. They're the page's
/// own because the feedback cycles write observers and subjects their own way.
export function cycleFilterBar({ data, view, setView }) {
  const { settings } = data;
  const all = statusRecords(data);
  const choices = pageFilters(routinePeriods(settings));
  const shows = (f) => primaryPageFilters.includes(f.key) || view[f.key] || addedPageFilters.has(f.key);
  const chip = (f) => {
    // Each list offers the values the other choices leave, like the app's filters.
    const available = filteredRecords(all, settings, view, choices, f.key);
    let values = [...new Set(available.map(f.value))];
    if (f.sortValue) {
      const first = new Map();
      for (const r of available) { const v = f.value(r); first.set(v, Math.min(first.get(v) ?? Infinity, f.sortValue(r))); }
      values.sort((a, b) => first.get(a) - first.get(b));
    } else {
      values.sort(f.sort ?? ((a, b) => (a === notSet) - (b === notSet) || a.localeCompare(b)));
    }
    if (view[f.key] && !values.includes(view[f.key])) values.push(view[f.key]);
    // Named like the shared filters' chips ("Observer") until a value is chosen.
    return el("select", { className: `chip${view[f.key] ? " active" : ""}`, "aria-label": f.title, onChange: (e) => setView({ [f.key]: e.target.value }) },
      el("option", { value: "", selected: !view[f.key] }, view[f.key] ? f.all : f.title),
      values.map((v) => el("option", { value: v, selected: view[f.key] === v }, v)));
  };
  const chosen = choices.filter((f) => view[f.key]);
  return {
    chips: choices.filter(shows).map(chip),
    more: choices.filter((f) => !shows(f)).map(({ key, title }) => ({ key, title })),
    add: (key) => { addedPageFilters.add(key); },
    isActive: chosen.length > 0,
    clear: () => { addedPageFilters.clear(); setView(Object.fromEntries(choices.map((f) => [f.key, ""]))); },
    summary: chosen.map((f) => `${f.title}: ${view[f.key]}`).join(" · "),
  };
}

export function cyclesPage({ data, view, setView, changed = async () => {}, openTeacher = null, makesCycles = true }) {
  const { settings } = data;
  const holidays = holidayDays(settings);
  const today = new Date();
  const all = statusRecords(data, holidays, today);
  if (!all.length) {
    return el("section", { className: "card" }, el("h3", {}, "No Feedback Cycles Yet"),
      el("p", { className: "muted" }, makesCycles
        ? "Every observation with a next action step starts a feedback cycle. They appear here once observations are entered or imported."
        : "They appear here once the district's admins upload the tracker sheet on Data Imports."));
  }
  const choices = pageFilters(routinePeriods(settings));
  const everything = filteredRecords(all, settings, view, choices);
  // The breakdowns and list: the same dates as the other pages, or the latest period with a cycle
  // when the district has no observations (only an uploaded tracker sheet).
  const scope = scopeOf(data.observations.length ? applyFilters(data.observations, settings) : everything.map((r) => ({ date: r.observationDate })), settings, view);
  const records = everything.filter((r) => scope.contains(r.observationDate));
  const countOf = (list) => Object.fromEntries(statuses.map((s) => [s.key, list.filter((r) => r.status === s.key).length]));
  const counts = countOf(records);
  const allCounts = countOf(everything);
  const delayed = allCounts["Feedback Delayed"] + allCounts["Follow-Up Delayed"];

  const page = el("div", {});

  // The person's own open cycles first (all of them, whatever this page's filters say).
  const open = (r) => (r.cycle ? openCycle(r, { data, changed }) : openUploadedCycle(r));
  const required = makesCycles ? actionRequiredCard(all, { data, changed }) : null;
  if (required) page.append(required);
  // Admins: open cycles assigned to someone who can't sign in yet (waiting for an email or activation).
  const waitingIDs = new Set((data.waitingPeople ?? []).map((p) => String(p.personID).toLowerCase()));
  const stuck = waitingIDs.size ? all.filter((r) => r.status !== "Complete" && r.cycle?.assignedTo && waitingIDs.has(String(r.cycle.assignedTo).toLowerCase())) : [];
  if (stuck.length) {
    const people = new Set(stuck.map((r) => String(r.cycle.assignedTo).toLowerCase())).size;
    page.append(el("section", { className: "card notice" },
      el("p", {}, `${stuck.length.toLocaleString()} open ${stuck.length === 1 ? "cycle is" : "cycles are"} assigned to ${people === 1 ? "someone who" : `${people.toLocaleString()} people who`} can't sign in yet. Give them access on People, or reassign the cycles.`)));
  }

  page.append(el("div", { className: "headline-row" },
    headline("Delayed", delayed.toLocaleString(), {
      caption: delayedAlert(),
      alert: delayed > 0 ? { kind: "late", text: "Needs attention" } : null,
    }),
    el("div", { className: "tiles" },
      tile("Feedback Cycles", everything.length.toLocaleString(), { caption: "As of today" }),
      tile("Complete", format.percent(everything.length ? allCounts.Complete / everything.length : null)),
      tile("Feedback Delayed", allCounts["Feedback Delayed"].toLocaleString()),
      tile("Follow-Up Delayed", allCounts["Follow-Up Delayed"].toLocaleString()))));

  const days = (start, end) => (start && end ? Math.max(networkDays(start, end, holidays) - 1, 0) : null);
  // Waiting on feedback or follow-up
  const waiting = everything.filter((r) => r.status === "Feedback Delayed" || r.status === "Follow-Up Delayed")
    .map((r) => ({ r, waited: days(r.status === "Feedback Delayed" ? r.observationDate : r.feedbackDate, today) }))
    .sort((a, b) => (b.waited ?? 0) - (a.waited ?? 0));
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Waiting on Feedback or Follow-Up"),
      info("Feedback Delayed and Follow-Up Delayed cycles, longest wait first. School days don't count weekends or holidays.")),
    everyDateNote(asOfToday),
    waiting.length
      ? table([{ title: "Teacher" }, { title: "Campus" }, { title: "Observer" }, { title: "Waiting On" }, { title: "School Days", numeric: true }],
        waiting.map(({ r, waited }) => ({
          cells: [r.teacher, r.campus, r.observer, r.status === "Feedback Delayed" ? "Feedback" : "Follow-Up", String(waited ?? "–")],
          sort: [r.teacher, r.campus, r.observer, r.status, waited ?? -1],
          onSelect: () => open(r), hint: "Opens the feedback cycle",
        })))
      : el("p", { className: "muted" }, "Nothing is delayed.")));

  // Above, what's still waiting as of today; below, the cycles from Showing's dates.
  page.append(showingBar(view, setView, settings, { caption: scope.caption,
    explanation: `The breakdowns, timing, and list below cover cycles whose observation was in ${showingHelp(view, data.observations.length ? "observations" : "cycles")}. The numbers and the waiting list above always count every cycle in the filters, as of today, and Status by Month shows every month.` }));

  // Charts
  const byKey = (key) => {
    const map = new Map();
    for (const r of records) map.set(r[key] || notSet, (map.get(r[key] || notSet) ?? 0) + 1);
    return map;
  };
  // Each cycle's hour from its observation (Observation Hub cycles), looked up once.
  const hourByObservation = new Map(data.observations.map((o) => [o.id, startHour(o)]));
  const subjects = [...byKey("subject")].sort((a, b) => b[1] - a[1]);
  const grades = [...byKey("grade")].sort(([a], [b]) => compareValues("grade", a, b));
  const months = new Map();
  for (const r of everything) {
    if (!r.observationDate) continue;
    const start = new Date(r.observationDate.getFullYear(), r.observationDate.getMonth(), 1).getTime();
    const entry = months.get(start) ?? Object.fromEntries(statuses.map((s) => [s.key, 0]));
    entry[r.status] += 1;
    months.set(start, entry);
  }
  const monthKeys = [...months.keys()].sort((a, b) => a - b);
  const monthLabels = monthKeys.map((k) => new Date(k).toLocaleDateString(undefined, { month: "short", year: "numeric" }));
  page.append(el("div", { className: "card-grid" },
    card("Action Step Category", donut("Action Step Category", [...byKey("category")].sort().map(([name, count], order) => ({ name, count, order })),
      (name) => setView({ cycleCategory: view.cycleCategory === name ? "" : name }))),
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Action Step Status"),
        info(`${shownStatuses(counts).map((s) => `${s.key}: ${statusHelp(s.key)}.`).join(" ")} Statuses count school days, skipping weekends and holidays. Showing's dates go by the observation's date.`)),
      donut("Action Step Status", shownStatuses(counts).map((s, order) => ({ name: s.key, count: counts[s.key], order, color: statusColor(s.key) })),
        (name) => setView({ cycleStatus: view.cycleStatus === name ? "" : name }))),
    card("Status by Month", chartBox({
      label: "Status by Month",
      numbers: { kind: "counts" },
      chart: {
        type: "bar",
        data: {
          labels: monthLabels,
          datasets: shownStatuses(allCounts).filter((s) => s.key !== "Observation Date Blank").map((s) => ({ label: s.key, data: monthKeys.map((k) => months.get(k)[s.key]), backgroundColor: statusColor(s.key) })),
        },
        options: { maintainAspectRatio: false, plugins: { legend: { position: "bottom" } }, scales: { x: { ...periodAxis(monthLabels), stacked: true }, y: { stacked: true, ticks: { precision: 0 } } } },
      },
    })),
    card("By Subject", barChart(subjects.map(([s]) => s), subjects.map(([, c]) => c), { label: "Feedback Cycles", byName: true })),
    grades.some(([g]) => g !== notSet) ? card("By Grade Level", barChart(grades.map(([g]) => g), grades.map(([, c]) => c), { label: "Feedback Cycles", byName: true })) : null));
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "By Day and Time"),
      info(`${dayTimeExplanation("feedback cycles' observations", "began")} Click a day to filter to it.`)),
    dayTimeGrid(records.filter((r) => r.observationDate)
      .map((r) => ({ date: r.observationDate, hour: hourByObservation.get(r.cycle?.observationID) ?? null })), "feedback cycles",
    (day) => { toggleValue("weekday", day); setView({}); })));

  // Timing by observer and campus (median school days)
  const timing = (key, title) => {
    const groups = new Map();
    for (const r of records) {
      const name = r[key] || notSet;
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(r);
    }
    return table([{ title }, { title: "Feedback Cycles", numeric: true }, { title: "Days to Feedback", numeric: true }, { title: "Days to Follow-Up", numeric: true }],
      [...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([name, list]) => {
        const toFeedback = median(list.map((r) => days(r.observationDate, r.feedbackDate)).filter((v) => v != null));
        const toFollowUp = median(list.map((r) => days(r.feedbackDate, r.followUpDate)).filter((v) => v != null));
        const text = (v) => (v == null ? "–" : upTo(v));
        return { cells: [name, list.length.toLocaleString(), text(toFeedback), text(toFollowUp)], sort: [name, list.length, toFeedback ?? -1, toFollowUp ?? -1] };
      }));
  };
  page.append(el("div", { className: "card-grid two" },
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Timing by Observer"),
        info("Median school days from the observation to feedback, and from feedback to the follow-up. Half of cycles took less time and half took more.")),
      timing("observer", "Observer")),
    el("section", { className: "card" }, el("h3", {}, "Timing by Campus"), timing("campus", "Campus"))));

  // How Feedback Was Given (In Person / By Email), when any cycle recorded it.
  if (records.some((r) => r.feedbackMethod)) {
    const methodTable = (key, title) => {
      const given = records.filter((r) => r.feedbackDate);
      const groups = new Map();
      for (const r of given) { const name = r[key] || "Not Set"; if (!groups.has(name)) groups.set(name, []); groups.get(name).push(r); }
      const row = (name, list, total = false) => {
        const inPerson = list.filter((r) => r.feedbackMethod === "in_person").length;
        const email = list.filter((r) => r.feedbackMethod === "email").length;
        const recorded = inPerson + email;
        return { total, cells: [name, list.length.toLocaleString(), inPerson.toLocaleString(), email.toLocaleString(), (list.length - recorded).toLocaleString(),
          format.percent(recorded ? inPerson / recorded : null)], sort: [name, list.length, inPerson, email, list.length - recorded, recorded ? inPerson / recorded : -1] };
      };
      return table([{ title }, { title: "Feedback Given", numeric: true }, { title: "In Person", numeric: true }, { title: "By Email", numeric: true },
        { title: "Not Recorded", numeric: true }, { title: "% In Person", numeric: true }],
        [...[...groups].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([name, list]) => row(name, list)), row("Grand Total", given, true)]);
    };
    page.append(el("div", { className: "card-grid two" },
      el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "How Feedback Was Given by Observer"),
          info("Of the feedback given, how much was In Person and how much By Email, by the observation's observer. % In Person counts only feedback where how it was given was recorded; feedback dates from an export's Document Status are Not Recorded.")),
        methodTable("observer", "Observer")),
      el("section", { className: "card" }, el("h3", {}, "How Feedback Was Given by Campus"), methodTable("campus", "Campus"))));
  }

  // Every record
  const shortDate = displayDate;
  const sorted = [...records].sort((a, b) => (b.observationDate?.getTime() ?? 0) - (a.observationDate?.getTime() ?? 0));
  const assignees = new Map(sorted.map((r) => [r, assigneeName(r, data)]));
  const listHost = el("div");
  const count = el("span", { className: "muted small" });
  const fillList = () => {
    const query = listSearch.trim().toLowerCase();
    const shown = sorted.filter((r) => (!openOnly || r.status !== "Complete")
      && (!query || [r.teacher, r.campus, r.observer, assignees.get(r),
        // "Me" is still found by name.
        r.cycle?.assignedTo ? personLabel(r.cycle.assignedTo, data) : "", r.actionStep].some((v) => (v ?? "").toLowerCase().includes(query))));
    count.textContent = `${shown.length.toLocaleString()} of ${sorted.length.toLocaleString()}`;
    listHost.replaceChildren(table([{ title: "Campus" }, { title: "Teacher" }, { title: "Observer" }, ...(makesCycles ? [{ title: "Assigned To" }] : []), { title: "Observed" }, { title: "Action Step" },
      { title: "Feedback" }, { title: "Follow-Up" }, { title: "Status" }],
      shown.map((r) => ({
        // The teacher's name opens their Teacher Profile (the row opens the cycle).
        cells: [r.campus, openTeacher && r.teacherEmployeeID
          ? el("button", { type: "button", className: "link", title: "Open this teacher's Teacher Profile",
            onClick: (e) => { e.stopPropagation(); openTeacher(r.teacherEmployeeID); } }, r.teacher)
          : r.teacher, r.observer, ...(makesCycles ? [assignees.get(r) || "–"] : []), shortDate(r.observationDate), r.actionStep, shortDate(r.feedbackDate), shortDate(r.followUpDate), cycleBadge(r.status)],
        sort: [r.campus, r.teacher, r.observer, ...(makesCycles ? [assignees.get(r)] : []), r.observationDate?.getTime() ?? 0, r.actionStep, r.feedbackDate?.getTime() ?? 0, r.followUpDate?.getTime() ?? 0, r.status],
        onSelect: () => open(r), hint: "Opens the feedback cycle",
      }))));
  };
  const searchBox = el("input", { type: "search", placeholder: makesCycles ? "Search Teacher, Campus, Observer, or Assigned To" : "Search Teacher, Campus, Observer, or Action Step", "aria-label": "Search Feedback Cycles", value: listSearch });
  searchBox.addEventListener("input", () => { listSearch = searchBox.value; fillList(); });
  const openBox = el("input", { type: "checkbox", checked: openOnly, onChange: (e) => { openOnly = e.target.checked; fillList(); } });
  fillList();
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Feedback Cycles"),
      info(makesCycles
        ? "Every feedback cycle from the dates in Showing, newest first. Click one to see who it's assigned to and, if you're the assignee, the observer, or a district admin, change it. The teacher's name opens their Teacher Profile."
        : "Every feedback cycle from the dates in Showing, newest first, from the district's tracker sheet. Click one to see all of it; changes are made in the sheet.")),
    el("div", { className: "page-actions" }, searchBox, el("label", { className: "check" }, openBox, "Open Cycles Only"), el("span", { className: "spacer" }), count),
    listHost));
  return page;
}

/// Feedback Follow-Through for a profile: whether its observations reached teachers, and its
/// feedback cycle records' statuses (ProfileTiles.followThroughTable in the app).
export function followThroughRows(observations, rawCycles, settings, documentState) {
  const holidays = holidayDays(settings);
  const rows = [];
  if (observations.some((o) => o.documentStatus)) {
    const total = Math.max(observations.length, 1);
    for (const [key, name] of [["viewed", "Viewed"], ["released", "Released, Not Viewed"], ["notReleased", "Not Released"]]) {
      const count = observations.filter((o) => documentState(o) === key).length;
      rows.push({ cells: [`Observations: ${name}`, count.toLocaleString(), format.percent(count / total)], sort: [name, count, count] });
    }
  }
  const records = rawCycles.map((raw) => cycleRecord(raw, settings));
  const cycles = Math.max(records.length, 1);
  for (const s of statuses) {
    const count = records.filter((r) => cycleStatus(r, holidays) === s.key).length;
    if (count) rows.push({ cells: [`Feedback Cycles: ${s.key}`, count.toLocaleString(), format.percent(count / cycles)], sort: [s.key, count, count] });
  }
  return rows;
}

