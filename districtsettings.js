// District Settings (district admins and super admins): the app's Campus Leaders,
// School Calendar, and Data Rules. Every change reads the setting fresh from Observation Hub,
// changes it, and saves only that setting through `save_district_settings` (migration 0021), so
// a change made in the app at the same time isn't overwritten. Values are written exactly as the
// app writes them (SyncedLookups): IDs as uppercase UUIDs, dates as seconds since 1970, keys left
// out when empty.

import { el, card, info, showNote } from "./ui.js";
import { routinePeriods, observationMetrics, startOfDay, addDays, readCycleTiming, schoolDaysLabel } from "./metrics.js";
import { displayName, firstLast, rawName } from "./names.js";
import { storage } from "./storage.js";
import { contactSetting, contactStatus } from "./contact.js";
import { entersObservations, usesCycles, cycleSourceTitle } from "./remote.js";
import { presets, readableHex, tint } from "./theme.js";
import { gradeBand } from "./metrics.js";
import { setupControls, setupExplanation } from "./districts.js";
import { campusDirectory } from "./campusdirectory.js";
import { guideSteps, guidePhases, aliases } from "./guides.js";
import { normalize, categoryFor } from "./actionsteps.js";
import { byName, schoolYearDates, dateProblem } from "./helpers.js";

const panes = [
  { key: "district", title: "Name and Colors" },
  { key: "campuses", title: "Campuses" },
  { key: "leaders", title: "Campus Leaders" },
  { key: "calendar", title: "School Calendar" },
  { key: "feedbackCycles", title: "Feedback Cycles" },
  { key: "dataRules", title: "Data Rules" },
  { key: "actionSteps", title: "Action Step Mapping" },
];
const paneKey = "observationHubDistrictSettingsPane";

const newID = () => crypto.randomUUID().toUpperCase();
const seconds = (date) => Math.round(startOfDay(date).getTime() / 1000);
const fromSeconds = (value) => (value == null ? null : new Date(value * 1000));
/// "2026-12-15" from an <input type="date"> as a local date (not UTC midnight).
const fromInput = (text) => { if (!text) return null; const [y, m, d] = text.split("-").map(Number); return new Date(y, m - 1, d); };
const toInput = (date) => (date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}` : "");
const shortDay = (date) => date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/// A labeled control row, like a row in the app's grouped settings.
function row(label, control, note = null) {
  return el("div", { className: "settings-row" }, el("label", {}, label), el("div", { className: "settings-control" }, control), note);
}

function footer(text) {
  return el("p", { className: "settings-footer" }, text);
}

/// `sample`: the public sample, whose changes stay in this browser.
export function districtSettingsPage({ supabase, district, data, changed, sample = false, changeSetup = null, reviewAccess = null }) {
  const page = el("div", { className: "district-settings" });
  const status = el("p", { className: "muted", role: "status" });
  // School days allowed only matter where the district uses feedback cycles.
  const shownPanes = panes.filter((p) => p.key !== "feedbackCycles" || usesCycles(district));
  let pane = shownPanes.some((p) => p.key === storage.getItem(paneKey)) ? storage.getItem(paneKey) : "district";
  const host = el("div");

  if (!district) {
    page.append(card("District Settings", el("p", { className: "muted" }, "Choose one district in the sidebar to change its settings.")));
    return page;
  }

  /// Reads one setting fresh, lets `change` return its new value (undefined = remove the key),
  /// and saves just that key. Then the pages download the change.
  async function update(key, change) {
    status.textContent = "Saving…";
    const { data: rows, error: readError } = await supabase.from("district_settings").select("settings").eq("district_id", district.id);
    if (readError) { status.textContent = `Couldn't read the settings: ${readError.message}`; return false; }
    const current = rows?.[0]?.settings?.[key];
    const next = change(current === undefined ? undefined : structuredClone(current));
    const empty = next === undefined || next === null || (Array.isArray(next) && next.length === 0 && ["leaders"].includes(key))
      || (typeof next === "object" && !Array.isArray(next) && next && Object.keys(next).length === 0);
    const { error } = await supabase.rpc("save_district_settings", empty
      ? { p_district: district.id, p_set: {}, p_remove: [key] }
      : { p_district: district.id, p_set: { [key]: next }, p_remove: [] });
    if (error) { status.textContent = `Couldn't save: ${error.message}`; return false; }
    status.textContent = sample
      ? "Saved in this browser. In your district, everyone sees the change, in the app after its next sync."
      : "Saved. Everyone in the district sees the change, in the app after its next sync.";
    await changed();
    return true;
  }

  const switcher = el("div", { className: "segmented", role: "radiogroup", "aria-label": "Settings" },
    shownPanes.map((p) => el("button", {
      type: "button", role: "radio", "aria-checked": p.key === pane ? "true" : "false", className: p.key === pane ? "selected" : null,
      onClick: () => { pane = p.key; storage.setItem(paneKey, pane); show(); },
    }, p.title)));

  function show() {
    for (const button of switcher.children) {
      const on = button.textContent === panes.find((p) => p.key === pane).title;
      button.classList.toggle("selected", on);
      button.setAttribute("aria-checked", on ? "true" : "false");
    }
    status.textContent = "";
    const raw = data.settings.copies?.[0] ?? {};
    if (pane === "district") host.replaceChildren(districtPane({ supabase, district, raw, update, changeSetup }));
    else if (pane === "campuses") host.replaceChildren(campusesPane({ supabase, district, data, raw, update }));
    else if (pane === "actionSteps") host.replaceChildren(actionStepsPane({ data, raw, update }));
    else if (pane === "leaders") host.replaceChildren(leadersPane({ supabase, district, data, raw, update }));
    else if (pane === "calendar") host.replaceChildren(calendarPane({ data, raw, update, reviewAccess }));
    else if (pane === "feedbackCycles") host.replaceChildren(feedbackCyclesPane({ raw, update }));
    else host.replaceChildren(dataRulesPane({ data, raw, update }));
  }

  page.append(el("div", { className: "period-bar" }, switcher,
    el("span", { className: "muted small" }, sample ? "Try the district settings: changes stay in this browser." : `${district.name}: everyone in the district uses these.`)), status, host);
  show();
  return page;
}

// MARK: Campus Leaders

function leadersPane({ supabase, district, data, raw, update }) {
  const leaders = [...(raw.leaders ?? [])];
  const goal = raw.leaderWeeklyGoal ?? 8;
  const wrap = el("div");

  // Goal per leader per week (1–40; 8 when not set, like the app).
  const goalInput = el("input", { type: "number", min: 1, max: 40, value: goal, "aria-label": "Goal per Leader per Week", className: "narrow" });
  goalInput.addEventListener("change", () => {
    const value = Math.min(40, Math.max(1, Math.round(Number(goalInput.value) || 8)));
    goalInput.value = value;
    update("leaderWeeklyGoal", () => value);
  });

  // This Monday–Sunday week's scored observations per leader at their campus (a leader who is a
  // person counts what they own, however it's spelled).
  const weekStart = startOfDay(new Date());
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  const weekEnd = addDays(weekStart, 7);
  const byPerson = new Map(leaders.filter((l) => l.personID).map((l) => [String(l.personID).toLowerCase(), displayName(l.name)]));
  const counts = new Map();
  for (const o of data.observations) {
    if (!o.date || o.date < weekStart || o.date >= weekEnd || observationMetrics([o]).average == null) continue;
    const name = (o.ownerID && byPerson.get(String(o.ownerID).toLowerCase())) || o.observer;
    const key = `${displayName(name).toLowerCase()}|${o.school}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const wholeGoal = (value) => Math.ceil(value - 1e-9);

  const sorted = leaders.map((l) => ({ ...l, shown: displayName(l.name) }))
    .sort((a, b) => byName(a.campus, b.campus) || byName(a.shown, b.shown));
  const table = el("table", {},
    el("thead", {}, el("tr", {}, ["Campus", "Leader", "Time", "This Week", ""].map((t) => el("th", {}, t)))),
    el("tbody", {}, sorted.length ? sorted.map((leader) => {
      const count = counts.get(`${leader.shown.toLowerCase()}|${leader.campus}`) ?? 0;
      const target = wholeGoal(goal * (leader.timeShare ?? 1));
      const time = el("select", { "aria-label": `Time for ${leader.shown}`, onChange: (e) => {
        update("leaders", (list = []) => list.map((l) => (l.id === leader.id
          ? (e.target.value === "half" ? { ...l, timeShare: 0.5 } : (({ timeShare, ...rest }) => rest)(l)) : l)));
      } }, el("option", { value: "full", selected: !(leader.timeShare < 1) }, "Full Time"), el("option", { value: "half", selected: leader.timeShare < 1 }, "Half Time"));
      return el("tr", {},
        el("td", {}, leader.campus),
        el("td", {}, leader.shown, leader.personID ? null
          : el("span", { className: "muted small", title: "Counts by name: not linked to a person yet. Their observations link them, or merge spellings on People." }, " (by name)")),
        el("td", {}, time),
        el("td", { className: count >= target ? "good" : "muted" }, `${count} of ${target}`),
        el("td", { className: "number" }, el("button", { type: "button", className: "link destructive", onClick: () => {
          if (!confirm(`Remove ${firstLast(leader.name)} from ${leader.campus}'s leaders?`)) return;
          update("leaders", (list = []) => list.filter((l) => l.id !== leader.id));
        } }, "Remove")));
    }) : [el("tr", {}, el("td", { colSpan: 5, className: "muted" }, "No leaders yet."))]));

  // Add Leader: a campus (from the data and the district's TEA campuses), a name chosen from the
  // observers or typed, and full or half time.
  const campusSelect = el("select", { "aria-label": "Campus" }, el("option", { value: "" }, "Campus…"));
  const campusNames = new Set([...data.observations, ...data.ttess].map((o) => o.school).filter(Boolean));
  const fillCampuses = () => {
    campusSelect.replaceChildren(el("option", { value: "" }, "Campus…"),
      ...[...campusNames].sort(byName).map((c) => el("option", { value: c }, c)));
  };
  fillCampuses();
  supabase.from("campuses").select("name, included").eq("district_id", district.id).then(({ data: rows }) => {
    for (const c of rows ?? []) if (c.included) campusNames.add(c.name);
    const chosen = campusSelect.value;
    fillCampuses();
    campusSelect.value = chosen;
  });
  const observers = [...new Set(data.observations.map((o) => o.observer).filter((n) => n && n !== "Unknown"))].sort(byName);
  const listID = "leader-observers";
  const nameInput = el("input", { type: "text", list: listID, placeholder: "Last, First", "aria-label": "Leader's name" });
  const timeSelect = el("select", { "aria-label": "Time" }, el("option", { value: "full" }, "Full Time"), el("option", { value: "half" }, "Half Time"));
  const add = el("button", { type: "button", onClick: async () => {
    const campus = campusSelect.value;
    const name = nameInput.value.trim();
    if (!campus || !name) { alert("Choose a campus and a leader."); return; }
    // The person whose observations use this name, when exactly one person owns them.
    const owners = new Set(data.observations.filter((o) => o.observer === name && o.ownerID).map((o) => String(o.ownerID).toUpperCase()));
    const leader = { id: newID(), name, campus, counts: "both" };
    if (owners.size === 1) leader.personID = [...owners][0];
    if (timeSelect.value === "half") leader.timeShare = 0.5;
    add.disabled = true;
    await update("leaders", (list = []) => [...list, leader]);
    add.disabled = false;
  } }, "Add Leader");

  wrap.append(
    el("section", { className: "card" }, el("h3", {}, "Leader Board Goal"),
      row("Goal per Leader per Week", goalInput),
      footer("A half-time leader's goal is half of this, rounded up to whole observations.")),
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Campus Leaders"),
        info("Each campus's leadership team for the Leader Board. Only observations count toward the goal; a half-time leader has half the goal and counts as half a leader in their campus's average. A leader linked to a person counts every observation they own, however an export spells their name. (by name) means the leader isn't linked to a person yet.")),
      el("div", { className: "table-wrap" }, table),
      el("datalist", { id: listID }, observers.map((n) => el("option", { value: n }))),
      el("div", { className: "settings-add" }, campusSelect, nameInput, timeSelect, add),
      footer("Choose an observer from the data, or type a name the way observers appear (Last, First) for someone who hasn't observed yet.")));
  return wrap;
}

// MARK: School Calendar

function calendarPane({ data, raw, update, reviewAccess }) {
  const wrap = el("div");
  const firstDay = fromSeconds(raw.schoolYearStart);

  // School Year
  // This school year's days, and the next one's once it has been started (the app's SchoolYearDates.calendar).
  const dates = schoolYearDates({ next: !!firstDay && toInput(firstDay) > schoolYearDates().max });
  const limits = { min: dates.min, max: dates.max };
  const firstProblem = el("p", { className: "small", role: "alert" });
  const firstInput = el("input", { type: "date", ...limits, value: toInput(firstDay), disabled: !firstDay, "aria-label": "First Day of School" });
  const setFirst = el("input", { type: "checkbox", checked: !!firstDay, "aria-label": "Set First Day of School", onChange: (e) => {
    if (e.target.checked) {
      // August 1 of the current school year, a starting point to adjust (the app's default).
      const now = new Date();
      const year = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
      update("schoolYearStart", () => seconds(new Date(year, 7, 1)));
    } else update("schoolYearStart", () => undefined);
  } });
  firstInput.addEventListener("change", () => { 
    const day = fromInput(firstInput.value);
    const problem = dateProblem(firstInput.value, dates, toInput(firstDay));
    firstProblem.textContent = problem ?? "";
    if (day && !problem) update("schoolYearStart", () => seconds(day)); });

  // Start a New School Year
  const newYearDates = schoolYearDates({ next: true });
  const newYearInput = el("input", { type: "date", min: newYearDates.min, max: newYearDates.max, value: toInput(suggestedFirstDay()), "aria-label": "New First Day of School" });
  const newYearNote = el("span", { className: "muted small" });
  const routines = raw.routines ?? [];
  const holidays = raw.holidays ?? [];
  const describe = () => {
    const cutoff = fromInput(newYearInput.value);
    if (!cutoff) { newYearNote.textContent = ""; return; }
    const oldRoutines = routines.filter((r) => fromSeconds(r.endDate) < cutoff).length;
    const oldHolidays = holidays.filter((h) => fromSeconds(h.end) < cutoff).length;
    newYearNote.textContent = `Moves ${oldRoutines} PM Routine${oldRoutines === 1 ? "" : "s"} and ${oldHolidays} holiday${oldHolidays === 1 ? "" : "s"} or break${oldHolidays === 1 ? "" : "s"} to Past School Years.`;
  };
  newYearInput.addEventListener("input", describe);
  describe();
  const startYear = el("button", { type: "button", className: "secondary", onClick: async () => {
    const cutoff = fromInput(newYearInput.value);
    if (!cutoff) return;
    const problem = dateProblem(newYearInput.value, newYearDates);
    if (problem) { alert(problem); return; }
    if (!confirm(`Start a new school year on ${shortDay(cutoff)}? Last year's first day, PM Routines, and holidays move to Past School Years. Observations, tiers, and campus leaders are kept.`)) return;
    startYear.disabled = true;
    const limit = seconds(cutoff);
    // Keep last year first, so nothing is lost if a later step fails.
    const kept = await update("pastSchoolYears", (past = []) => archiveSchoolYear(past, { cutoff: limit, schoolYearStart: raw.schoolYearStart ?? null, routines, holidays }));
    if (kept) {
      await update("routines", (list = []) => list.filter((r) => r.endDate >= limit));
      await update("holidays", (list = []) => list.filter((h) => h.end >= limit));
      const done = await update("schoolYearStart", () => limit);
      if (done && reviewAccess && confirm("The new school year is set. Some people may have left or changed jobs. Review who still needs access now? You can also do it later on People.")) {
        reviewAccess();
        return;
      }
      // Where there's no question, the note says it's set.
      if (done && !reviewAccess) showNote("New school year started", { done: true });
    }
    startYear.disabled = false;
  } }, "Start a New School Year…");

  // Holidays & Breaks
  const holidayRows = [...holidays].sort((a, b) => a.start - b.start).map((h) => {
    const start = fromSeconds(h.start), end = fromSeconds(h.end);
    const dates = startOfDay(start).getTime() === startOfDay(end).getTime() ? shortDay(start) : `${shortDay(start)} – ${shortDay(end)}`;
    return el("li", {}, el("span", {}, h.name), el("span", { className: "muted" }, dates),
      el("button", { type: "button", className: "link destructive", onClick: () => {
        if (confirm(`Remove ${h.name}?`)) update("holidays", (list = []) => list.filter((x) => x.id !== h.id));
      } }, "Remove"));
  });
  const holidayName = el("input", { type: "text", placeholder: "e.g. Thanksgiving Break", "aria-label": "Holiday name" });
  const holidayStart = el("input", { type: "date", ...limits, "aria-label": "First Day Off" });
  const holidayEnd = el("input", { type: "date", ...limits, "aria-label": "Last Day Off (for a break)" });
  const addHoliday = el("button", { type: "button", onClick: async () => {
    const start = fromInput(holidayStart.value);
    if (!start) { alert("Choose the first day off."); return; }
    const problem = dateProblem(holidayStart.value, dates) ?? dateProblem(holidayEnd.value, dates);
    if (problem) { alert(problem); return; }
    const end = fromInput(holidayEnd.value);
    const holiday = { id: newID(), name: holidayName.value.trim() || "Holiday", start: seconds(start), end: seconds(end && end > start ? end : start) };
    addHoliday.disabled = true;
    await update("holidays", (list = []) => [...list, holiday]);
    addHoliday.disabled = false;
  } }, "Add");

  // PM Routines, newest first, each with the days it covers.
  const periods = routinePeriods({ routines, schoolYearStart: firstDay });
  const byEnd = [...routines].sort((a, b) => a.endDate - b.endDate);
  const routineRows = periods.map((p, index) => ({ period: p, routine: byEnd[index] })).reverse().map(({ period, routine }) =>
    el("li", {}, el("span", {}, period.label), el("span", { className: "muted" }, `${shortDay(period.start)} – ${shortDay(addDays(period.end, -1))}`),
      el("button", { type: "button", className: "link destructive", onClick: () => {
        if (confirm(`Remove ${routine.name}?`)) update("routines", (list = []) => list.filter((x) => x.id !== routine.id));
      } }, "Remove")));
  const suggested = `PM Routine ${routines.length + 1}`;
  const routineName = el("input", { type: "text", placeholder: `e.g. ${suggested}`, "aria-label": "PM Routine name" });
  const routineEnd = el("input", { type: "date", ...limits, value: toInput(new Date()), "aria-label": "Ends On" });
  const addRoutine = el("button", { type: "button", onClick: async () => {
    const end = fromInput(routineEnd.value);
    if (!end) { alert("Choose the day it ends."); return; }
    const problem = dateProblem(routineEnd.value, dates);
    if (problem) { alert(problem); return; }
    addRoutine.disabled = true;
    await update("routines", (list = []) => [...list, { id: newID(), name: routineName.value.trim() || suggested, endDate: seconds(end) }]);
    addRoutine.disabled = false;
  } }, "Add Routine");

  wrap.append(
    el("section", { className: "card" }, el("h3", {}, "School Year"),
      row(el("span", {}, setFirst, " Set First Day of School"), firstInput, firstProblem),
      footer("The first Performance Management Routine (PM Routine) starts on this day. Without it, the first routine starts July 1."),
      el("div", { className: "settings-add" }, el("span", {}, "New year starting"), newYearInput, startYear, newYearNote),
      footer("At the end of a year: set the new first day of school. Last year's first day, PM Routines, and holidays move to Past School Years below, so last year's PM Routines still work in the date choices and charts. Observations, tiers, and campus leaders are kept.")),
    el("section", { className: "card" }, el("h3", {}, "Holidays & Breaks"),
      holidayRows.length ? el("ul", { className: "settings-list" }, holidayRows) : el("p", { className: "muted" }, "No holidays yet."),
      el("div", { className: "settings-add" }, holidayName, el("span", { className: "muted small" }, "First day off"), holidayStart,
        el("span", { className: "muted small" }, "Last day off (a break)"), holidayEnd, addHoliday),
      footer("Days off don't count as school days in feedback cycle statuses (Feedback Delayed, Follow-Up Delayed) and timing, This Week's visits due, and Document Status timing. Leave the last day blank for a single day.")),
    el("section", { className: "card" }, el("h3", {}, "Performance Management Routines"),
      routineRows.length ? el("ul", { className: "settings-list" }, routineRows) : el("p", { className: "muted" }, "No Performance Management Routines yet."),
      el("div", { className: "settings-add" }, routineName, el("span", { className: "muted small" }, "Ends on"), routineEnd, addRoutine),
      footer("Each Performance Management Routine runs from the day after the previous one ends through its end date. Observations after the last end date aren't in any routine until you add the next one.")),
    // Nothing when no past years are kept (`append` would write a null as text).
    ...[pastYearsCard(raw.pastSchoolYears ?? [], update)].filter(Boolean));
  return wrap;
}

/// Past School Years: each kept year's first day, PM Routines, and holidays (read-only), with Remove.
function pastYearsCard(years, update) {
  if (!years.length) return null;
  const yearName = (y) => `${y.startYear}–${String(y.startYear + 1).slice(2)}`;
  const rows = [...years].sort((a, b) => b.startYear - a.startYear).map((year) => {
    const periods = routinePeriods({ routines: year.routines ?? [], schoolYearStart: fromSeconds(year.firstDay) });
    const parts = [year.firstDay != null ? `First day ${shortDay(fromSeconds(year.firstDay))}` : null,
      ...periods.map((p) => `${p.label}: ${shortDay(p.start)} – ${shortDay(addDays(p.end, -1))}`),
      `${(year.holidays ?? []).length} holiday${(year.holidays ?? []).length === 1 ? "" : "s"} or break${(year.holidays ?? []).length === 1 ? "" : "s"}`].filter(Boolean);
    return el("li", {}, el("span", {}, `${yearName(year)} School Year`), el("span", { className: "muted" }, parts.join(" · ")),
      el("button", { type: "button", className: "link destructive", onClick: () => {
        if (confirm(`Remove the ${yearName(year)} school year's calendar? Its PM Routines leave the date choices and charts.`)) {
          update("pastSchoolYears", (list = []) => { const left = list.filter((y) => y.startYear !== year.startYear); return left.length ? left : undefined; });
        }
      } }, "Remove"));
  });
  return el("section", { className: "card" }, el("h3", {}, "Past School Years"),
    el("ul", { className: "settings-list" }, rows),
    footer("Kept by Start a New School Year. Their PM Routines appear in the date choices and charts with the year in their names, and their holidays still count in school days for those dates."));
}

/// Start a New School Year (the app's PastSchoolYear.archiving): what ended before the new first
/// day moves into the past year it belongs to (the old first day's school year, else the last
/// routine's or holiday's), merged with that year if it's already kept. Dates are seconds since 1970.
export function archiveSchoolYear(past, { cutoff, schoolYearStart, routines, holidays }) {
  const oldRoutines = routines.filter((r) => r.endDate < cutoff);
  const oldHolidays = holidays.filter((h) => h.end < cutoff);
  const oldFirstDay = schoolYearStart != null && schoolYearStart < cutoff ? schoolYearStart : null;
  if (!oldRoutines.length && !oldHolidays.length && oldFirstDay == null) return past.length ? past : undefined;
  const anchor = oldFirstDay ?? (oldRoutines.length ? Math.max(...oldRoutines.map((r) => r.endDate)) : null)
    ?? (oldHolidays.length ? Math.max(...oldHolidays.map((h) => h.end)) : cutoff - 86400);
  const date = new Date(anchor * 1000);
  const startYear = date.getMonth() >= 6 ? date.getFullYear() : date.getFullYear() - 1;
  const years = past.map((y) => ({ ...y }));
  const existing = years.find((y) => y.startYear === startYear);
  if (existing) {
    if (existing.firstDay == null && oldFirstDay != null) existing.firstDay = oldFirstDay;
    const routineIDs = new Set((existing.routines ?? []).map((r) => String(r.id).toUpperCase()));
    existing.routines = [...(existing.routines ?? []), ...oldRoutines.filter((r) => !routineIDs.has(String(r.id).toUpperCase()))];
    const holidayIDs = new Set((existing.holidays ?? []).map((h) => String(h.id).toUpperCase()));
    existing.holidays = [...(existing.holidays ?? []), ...oldHolidays.filter((h) => !holidayIDs.has(String(h.id).toUpperCase()))];
  } else {
    years.push({ startYear, ...(oldFirstDay != null ? { firstDay: oldFirstDay } : {}), routines: oldRoutines, holidays: oldHolidays });
  }
  // The app's shape: sorted, empty lists left out.
  return years.sort((a, b) => a.startYear - b.startYear).map((y) => {
    const out = { startYear: y.startYear };
    if (y.firstDay != null) out.firstDay = y.firstDay;
    if (y.routines?.length) out.routines = [...y.routines].sort((a, b) => a.endDate - b.endDate);
    if (y.holidays?.length) out.holidays = [...y.holidays].sort((a, b) => a.start - b.start);
    return out;
  });
}

/// Mid-August of this year, or next year once August has passed (the app's suggestion).
function suggestedFirstDay() {
  const now = new Date();
  return new Date(now.getFullYear() + (now.getMonth() > 7 ? 1 : 0), 7, 15);
}

// MARK: Data Rules

function dataRulesPane({ data, raw, update }) {
  const wrap = el("div");
  const culture = el("input", { type: "checkbox", checked: raw.classroomCulture === true, "aria-label": "Classroom Culture", onChange: (e) => {
    update("classroomCulture", () => (e.target.checked ? true : undefined));
  } });

  const corrections = raw.nameCorrections ?? {};
  const keys = Object.keys(corrections).sort(byName);
  const correctionRows = keys.map((key) => el("li", {},
    el("span", { className: "muted" }, key.replace(/(^|[\s,'-])\p{L}/gu, (m) => m.toUpperCase())), el("span", {}, corrections[key]),
    el("button", { type: "button", className: "link destructive", onClick: () => {
      update("nameCorrections", (map = {}) => { delete map[key]; return map; });
    } }, "Remove")));

  // Add: a teacher or observer name as imported, and how to show it.
  // Names exactly as imported (corrections are keyed by those), from each observation's record.
  const names = new Set();
  for (const o of data.observations) {
    const item = o.raw;
    if (!item) continue;
    if (item.staffLastName || item.staffFirstName) names.add(rawName(item.staffLastName, item.staffFirstName));
    if (item.evaluatorLastName || item.evaluatorFirstName) names.add(rawName(item.evaluatorLastName, item.evaluatorFirstName));
  }
  const listID = "correction-names";
  const original = el("input", { type: "text", list: listID, placeholder: "Name in the data (Last, First)", "aria-label": "Name in the data" });
  const shownAs = el("input", { type: "text", placeholder: "Show as (Last, First)", "aria-label": "Show as" });
  original.addEventListener("change", () => { if (!shownAs.value) shownAs.value = displayName(original.value); });
  const add = el("button", { type: "button", onClick: async () => {
    const from = original.value.trim(), to = shownAs.value.trim();
    if (!from || !to) { alert("Choose a name and type how to show it."); return; }
    add.disabled = true;
    await update("nameCorrections", (map = {}) => ({ ...map, [from.toLowerCase()]: to }));
    add.disabled = false;
  } }, "Add Correction");

  wrap.append(
    el("section", { className: "card" }, el("h3", {}, "Observation Forms"),
      row(el("span", {}, culture, " Classroom Culture"), null),
      footer("Adds the Classroom Culture look-for to every observation form, after the other Learning Environment look-fors. It isn't one of TEA's look-fors; turn it on if your district uses it.")),
    el("section", { className: "card" }, el("h3", {}, "Name Corrections"),
      correctionRows.length ? el("ul", { className: "settings-list" }, correctionRows) : el("p", { className: "muted" }, "No corrections yet."),
      el("datalist", { id: listID }, [...names].sort(byName).slice(0, 2000).map((n) => el("option", { value: n }))),
      el("div", { className: "settings-add" }, original, shownAs, add),
      footer("All-caps and lowercase names are capitalized automatically. Add a correction for a misspelling or preferred name; only how it's shown changes. Keep the \"Last, First\" order; cards that show \"First Last\" flip it.")));
  return wrap;
}

// MARK: Feedback Cycles

/// The app's Settings › Feedback Cycles: school days feedback and the follow-up each get before a
/// cycle is Feedback Delayed / Follow-Up Delayed. Saved as `cycleTiming` (both keys always written,
/// like the app), and removed while both are the standard 2.
function feedbackCyclesPane({ raw, update }) {
  const timing = readCycleTiming(raw.cycleTiming);
  const save = (key, days) => update("cycleTiming", (current) => {
    const next = { ...readCycleTiming(current), [key]: days };
    return next.feedbackDays === 2 && next.followUpDays === 2 ? undefined : next;
  });
  const picker = (label, key) => el("select", { "aria-label": label, onChange: (e) => save(key, Number(e.target.value)) },
    Array.from({ length: 10 }, (_, i) => i + 1).map((n) => el("option", { value: String(n), selected: timing[key] === n }, schoolDaysLabel(n))));
  const standard = timing.feedbackDays === 2 && timing.followUpDays === 2;
  return el("section", { className: "card" }, el("h3", {}, "School Days Allowed"),
    row("Feedback", picker("Feedback: school days allowed", "feedbackDays")),
    row("Follow-Up", picker("Follow-up: school days allowed", "followUpDays")),
    standard ? null : row("", el("button", { type: "button", className: "link", onClick: () => update("cycleTiming", () => undefined) }, "Use the Standard 2 School Days")),
    footer("Feedback is due this many school days after the observation, and the follow-up this many after the feedback. After that, the cycle shows as Feedback Delayed or Follow-Up Delayed, and its observer and assignee get an Inbox message the next school day. Weekends and the holidays and breaks in the School Calendar don't count. A change applies to every cycle right away, including earlier ones; messages already sent stay in the Inbox."));
}

// MARK: District

/// The sample's setup, to try each choice in this browser (the app's SampleSetupSection).
function sampleSetupCard(district, changeSetup) {
  const controls = setupControls({ observation_entry: district.observation_entry, cycle_source: district.cycle_source });
  for (const control of [controls.entry, controls.cycles]) control.addEventListener("change", () => changeSetup(controls.value()));
  return el("section", { className: "card" }, el("h3", {}, "Setup"),
    row("Entering Observations", controls.entry), row("Feedback Cycles", controls.cycles),
    footer(`${setupExplanation} In your district, only super admins choose these. Try them here: Uploaded shows a made-up tracker sheet's cycles.`));
}

/// Who the district's people are told to ask, to look at (the app's DistrictContactSummary).
function contactSummary(supabase, district) {
  const card = el("section", { className: "card", hidden: true });
  contactSetting(supabase, district.id).then((setting) => {
    card.hidden = false;
    card.append(el("h3", {}, "District Contact"),
      row("Name", el("span", { className: "muted" }, setting.name ?? "Not Set")),
      row("Email", el("span", { className: "muted" }, setting.email ?? "Not Set")),
      footer(`${contactStatus(setting)} Only super admins can change it, in Observation Hub Admin › Districts.`));
  }).catch(() => {});
  return card;
}

/// `changeSetup`: in the sample, saves another setup to try.
function districtPane({ supabase, district, raw, update, changeSetup }) {
  const wrap = el("div");
  const number = raw.districtNumber ?? district.tea_number ?? "";

  // Colors: one of the app's presets (each readable with white text). A custom set made in the
  // app shows as Custom and stays until another is chosen.
  const current = raw.colors ?? null;
  const match = current ? presets.find((p) => p.primary === current.primary && p.accent === current.accent && p.success === current.success) : null;
  const hex = (rgb) => `#${rgb.toString(16).padStart(6, "0")}`;
  const preview = el("div", { className: "color-preview" });
  const showPreview = (colors) => {
    preview.replaceChildren(
      el("strong", { style: `color:${readableHex(colors.primary)}` }, district.name ?? "District Name"),
      el("span", { className: "badge-preview", style: `color:${readableHex(colors.success, [tint(colors.success, 0x1f / 255), tint(colors.success, 0x1f / 255, 0xf2f2f7), tint(colors.success, 0x1f / 255, 0x1e1f22)])};background:${hex(colors.success)}1f` }, "Goal Met"),
      el("span", { className: "button-preview", style: `background:${hex(colors.accent)}` }, "Button"));
  };
  showPreview(current ?? presets[0]);
  const colorSelect = el("select", { "aria-label": "District Colors", onChange: async (e) => {
    const preset = presets.find((p) => p.name === e.target.value);
    if (!preset) return;
    showPreview(preset);
    await update("colors", () => ({ primary: preset.primary, accent: preset.accent, success: preset.success }));
  } },
  current && !match ? el("option", { value: "Custom", selected: true }, "Custom (from the app)") : null,
  !current ? el("option", { value: "", selected: true }, "Not Set (each browser chooses)") : null,
  presets.map((p) => el("option", { value: p.name, selected: match?.name === p.name }, p.name)));

  wrap.append(
    el("section", { className: "card" }, el("h3", {}, "Name"),
      row("District Name", el("span", { className: "muted" }, district.name || "Not Set")),
      row("District Number", el("span", { className: "muted" }, number || "Not Set")),
      footer("Shown at the top of the sidebar and on exported PDFs. The name and number come from TEA's directory. Only super admins can change the name, in Observation Hub Admin › Districts.")),
    changeSetup ? sampleSetupCard(district, changeSetup) : el("section", { className: "card" }, el("h3", {}, "Setup"),
      row("Entering Observations", el("span", { className: "muted" }, entersObservations(district) ? "On" : "Off")),
      row("Feedback Cycles", el("span", { className: "muted" }, cycleSourceTitle(district))),
      footer("With Entering Observations off, every observation comes from an upload. Feedback cycles are made from each observation with an action step, uploaded from the district's tracker sheet (to look at, not change), or not used at all. Only Observation Hub's super admins can change these, in Observation Hub Admin › Districts.")),
    ...(changeSetup ? [] : [contactSummary(supabase, district)]),
    el("section", { className: "card" }, el("h3", {}, "Colors"),
      row("District Colors", colorSelect), preview,
      footer("Everyone in the district sees these colors in the app and on the website. Every choice keeps white text readable on buttons. Custom colors and the logo are set in the app.")));
  return wrap;
}

// MARK: Campuses

/// "EE-05" → "EE–5", "09-12" → "9–12" (the app's GradeSpan label).
function gradeLabel(text) {
  return String(text ?? "").split("-").map((part) => (/^\d+$/.test(part) ? String(Number(part)) : part)).filter(Boolean).join("–");
}
const kindNames = { R: "Regular", A: "Alternative", D: "DAEP", J: "JJAEP" };
const statusNames = { A: "Active", U: "Under Construction", C: "Closed" };

function campusesPane({ supabase, district, data, raw, update }) {
  const wrap = el("div", {}, el("p", { className: "muted" }, "Loading the district's campuses…"));
  const choices = raw.campusChoices ?? {};
  Promise.all([
    supabase.from("campuses").select("id, name, tea_number, included").eq("district_id", district.id).order("name"),
    campusDirectory(),
  ]).catch((error) => {
    wrap.replaceChildren(el("p", { className: "error" }, `Couldn't load the campuses: ${error.message ?? error}`));
    return null;
  }).then((result) => {
    if (!result) return;
    const [{ data: rows, error }, dir] = result;
    if (error) { wrap.replaceChildren(el("p", { className: "error" }, `Couldn't load the campuses: ${error.message}`)); return; }
    const campuses = (rows ?? []).filter((c) => c.tea_number).map((c) => {
      const [grades = "", kind = "R", status = "A"] = (dir.campuses[c.tea_number] ?? "").split("|");
      const known = dir.campuses[c.tea_number] != null;
      const byDefault = known ? kind === "R" && status === "A" : c.included;
      const on = choices[c.tea_number] ?? byDefault;
      const detail = [grades ? `Grades ${gradeLabel(grades)}` : null, kind !== "R" ? kindNames[kind] : null,
        status !== "A" ? statusNames[status] : null, c.tea_number].filter(Boolean).join(" · ");
      return { ...c, byDefault, on, detail: `${gradeBand(c.name, data.settings)} · ${detail}` };
    });
    if (!campuses.length) {
      wrap.replaceChildren(card("Campuses", el("p", { className: "muted" }, "This district has no TEA campuses in Observation Hub. A super admin sets them up with the district.")));
      return;
    }
    const search = el("input", { type: "search", placeholder: "Search Campuses", "aria-label": "Search Campuses" });
    const list = el("div");
    const count = campuses.filter((c) => c.on).length;
    const fill = () => {
      const q = search.value.trim().toLowerCase();
      const shown = campuses.filter((c) => !q || c.name.toLowerCase().includes(q) || c.tea_number.startsWith(q));
      const rowFor = (c) => el("label", { className: "campus-toggle" },
        el("input", { type: "checkbox", checked: c.on, onChange: async (e) => {
          const on = e.target.checked;
          e.target.disabled = true;
          const saved = await update("campusChoices", (map = {}) => {
            if (on === c.byDefault) delete map[c.tea_number]; else map[c.tea_number] = on;
            return map;
          });
          // The campuses table's flag follows, for the People page's menus.
          if (saved) await supabase.from("campuses").update({ included: on }).eq("id", c.id);
          e.target.disabled = false;
        } }),
        el("span", {}, el("span", { className: "campus-name" }, c.name), el("span", { className: "muted small" }, c.detail)));
      const regular = shown.filter((c) => c.byDefault), other = shown.filter((c) => !c.byDefault);
      list.replaceChildren(...[
        regular.length ? el("section", { className: "card" }, el("h3", {}, "Campuses"), el("div", { className: "campus-toggles" }, regular.map(rowFor))) : null,
        other.length ? el("section", { className: "card" }, el("h3", {}, "Alternative and Other Campuses"), el("div", { className: "campus-toggles" }, other.map(rowFor)),
          footer("Alternative, DAEP, JJAEP, and campuses under construction start off. Turn one on to include it.")) : null,
        shown.length ? null : el("p", { className: "muted" }, `No campuses match “${search.value}”.`)].filter(Boolean));
    };
    search.addEventListener("input", fill);
    fill();
    wrap.replaceChildren(
      el("section", { className: "card" }, el("h3", {}, "Campuses"),
        row("Campuses Included", el("span", {}, `${count} of ${campuses.length}`)),
        footer(`The district's campuses from TEA's directory (AskTED, updated ${dir.updated}). Included campuses are offered in Campus Leaders and the People page.`),
        el("div", { className: "settings-add" }, search)),
      list);
  });
  return wrap;
}

// MARK: Action Step Mapping

const stepCategories = ["Learning Environment", "Instructional Delivery", "Monitoring & Responding to Student Learning"];
const shortCategory = { "Learning Environment": "Learning Environment", "Instructional Delivery": "Instructional Delivery", "Monitoring & Responding to Student Learning": "Monitoring & Responding" };
const stepPhases = ["Instructional Internalization", "Instructional Implementation", "Instructional Delivery"];

function actionStepsPane({ data, raw, update }) {
  const wrap = el("div");
  const map = raw.categoryMap ?? { overrides: {} };
  const overrides = map.overrides ?? {};
  const phaseOverrides = map.phaseOverrides ?? {};

  // Every guide step, then steps in the data that aren't in the guides (with the first phase seen).
  const steps = guideSteps.map(([name, category]) => ({ name, key: normalize(name), category, phase: guidePhases[name] ?? "Instructional Delivery" }));
  const known = new Set(steps.map((s) => s.key));
  for (const o of data.observations) {
    for (const step of o.actionSteps) {
      const key = normalize(step.name);
      // Known misspellings of guide steps count as the guide step (the app's aliases).
      if (known.has(key) || aliases[key]) continue;
      known.add(key);
      steps.push({ name: step.name, key, category: categoryFor(step.name, {}), phase: step.phase ?? "Instructional Delivery" });
    }
  }

  const change = (step, kind, value) => update("categoryMap", (current = { overrides: {} }) => {
    current.overrides ??= {};
    if (kind === "category") {
      if (value === step.category) delete current.overrides[step.key]; else current.overrides[step.key] = value;
    } else {
      current.phaseOverrides ??= {};
      if (value === step.phase) delete current.phaseOverrides[step.key]; else current.phaseOverrides[step.key] = value;
      if (!Object.keys(current.phaseOverrides).length) delete current.phaseOverrides;
    }
    return current;
  });

  const reset = el("button", { type: "button", className: "secondary destructive", disabled: !Object.keys(overrides).length && !Object.keys(phaseOverrides).length,
    onClick: () => {
      if (!confirm("Put every action step back in its guide category and phase?")) return;
      update("categoryMap", (current = { overrides: {} }) => { current.overrides = {}; delete current.phaseOverrides; return current; });
    } }, "Reset to Action Step Guides");
  wrap.append(el("section", { className: "card" }, el("h3", {}, "Action Step Mapping"),
    footer("Categories and phases come from the Content Agnostic, Math, and RLA Action Step Guides. A phase written in an observation file is used for that observation unless you change the step's phase here."),
    el("div", { className: "settings-add" }, reset)));

  for (const category of stepCategories) {
    const inCategory = steps.filter((s) => (overrides[s.key] ?? s.category) === category).sort((a, b) => byName(a.name, b.name));
    if (!inCategory.length) continue;
    wrap.append(el("section", { className: "card" }, el("h3", {}, category),
      el("ul", { className: "settings-list mapping" }, inCategory.map((step) => {
        const changed = overrides[step.key] != null || phaseOverrides[step.key] != null;
        return el("li", {},
          el("span", {}, step.name, changed ? el("span", { className: "muted small block" }, "Changed from guide") : null),
          el("select", { "aria-label": `Category for ${step.name}`, onChange: (e) => change(step, "category", e.target.value) },
            stepCategories.map((c) => el("option", { value: c, selected: (overrides[step.key] ?? step.category) === c }, shortCategory[c]))),
          el("select", { "aria-label": `Phase for ${step.name}`, onChange: (e) => change(step, "phase", e.target.value) },
            stepPhases.map((p) => el("option", { value: p, selected: (phaseOverrides[step.key] ?? step.phase) === p }, p.replace("Instructional ", "")))));
      }))));
  }
  return wrap;
}
