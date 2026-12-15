// District Settings (district admins and super admins): the app's Settings › Campus Leaders,
// School Calendar, and Data Rules. Every change reads the setting fresh from Observation Hub,
// changes it, and saves only that setting through `save_district_settings` (migration 0021), so
// a change made in the app at the same time isn't overwritten. Values are written exactly as the
// app writes them (SyncedLookups): IDs as uppercase UUIDs, dates as seconds since 1970, keys left
// out when empty.

import { el, card, info } from "./ui.js";
import { routinePeriods, observationMetrics, startOfDay, addDays } from "./metrics.js";
import { displayName, firstLast, rawName } from "./names.js";
import { storage } from "./storage.js";

const panes = [
  { key: "leaders", title: "Campus Leaders" },
  { key: "calendar", title: "School Calendar" },
  { key: "dataRules", title: "Data Rules" },
];
const paneKey = "observationHubDistrictSettingsPane";

const newID = () => crypto.randomUUID().toUpperCase();
const seconds = (date) => Math.round(startOfDay(date).getTime() / 1000);
const fromSeconds = (value) => (value == null ? null : new Date(value * 1000));
/// "2026-12-15" from an <input type="date"> as a local date (not UTC midnight).
const fromInput = (text) => { if (!text) return null; const [y, m, d] = text.split("-").map(Number); return new Date(y, m - 1, d); };
const toInput = (date) => (date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}` : "");
const shortDay = (date) => date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/// A labeled control row, like a row in the app's grouped settings.
function row(label, control, note = null) {
  return el("div", { className: "settings-row" }, el("label", {}, label), el("div", { className: "settings-control" }, control), note);
}

function footer(text) {
  return el("p", { className: "settings-footer" }, text);
}

export function districtSettingsPage({ supabase, district, data, changed }) {
  const page = el("div", { className: "district-settings" });
  const status = el("p", { className: "muted", role: "status" });
  let pane = panes.some((p) => p.key === storage.getItem(paneKey)) ? storage.getItem(paneKey) : "leaders";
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
    status.textContent = "Saved. Everyone in the district sees the change, in the app after its next sync.";
    await changed();
    return true;
  }

  const switcher = el("div", { className: "segmented", role: "radiogroup", "aria-label": "Settings" },
    panes.map((p) => el("button", {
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
    if (pane === "leaders") host.replaceChildren(leadersPane({ supabase, district, data, raw, update }));
    else if (pane === "calendar") host.replaceChildren(calendarPane({ data, raw, update }));
    else host.replaceChildren(dataRulesPane({ data, raw, update }));
  }

  page.append(el("div", { className: "period-bar" }, switcher,
    el("span", { className: "muted small" }, `${district.name}: everyone in the district uses these.`)), status, host);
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

function calendarPane({ data, raw, update }) {
  const wrap = el("div");
  const firstDay = fromSeconds(raw.schoolYearStart);

  // School Year
  const firstInput = el("input", { type: "date", value: toInput(firstDay), disabled: !firstDay, "aria-label": "First Day of School" });
  const setFirst = el("input", { type: "checkbox", checked: !!firstDay, "aria-label": "Set First Day of School", onChange: (e) => {
    if (e.target.checked) {
      // August 1 of the current school year, a starting point to adjust (the app's default).
      const now = new Date();
      const year = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
      update("schoolYearStart", () => seconds(new Date(year, 7, 1)));
    } else update("schoolYearStart", () => undefined);
  } });
  firstInput.addEventListener("change", () => { const day = fromInput(firstInput.value); if (day) update("schoolYearStart", () => seconds(day)); });

  // Start a New School Year
  const newYearInput = el("input", { type: "date", value: toInput(suggestedFirstDay()), "aria-label": "New First Day of School" });
  const newYearNote = el("span", { className: "muted small" });
  const routines = raw.routines ?? [];
  const holidays = raw.holidays ?? [];
  const describe = () => {
    const cutoff = fromInput(newYearInput.value);
    if (!cutoff) { newYearNote.textContent = ""; return; }
    const oldRoutines = routines.filter((r) => fromSeconds(r.endDate) < cutoff).length;
    const oldHolidays = holidays.filter((h) => fromSeconds(h.end) < cutoff).length;
    newYearNote.textContent = `Clears ${oldRoutines} PM Routine${oldRoutines === 1 ? "" : "s"} and ${oldHolidays} holiday${oldHolidays === 1 ? "" : "s"} or break${oldHolidays === 1 ? "" : "s"}.`;
  };
  newYearInput.addEventListener("input", describe);
  describe();
  const startYear = el("button", { type: "button", className: "secondary", onClick: async () => {
    const cutoff = fromInput(newYearInput.value);
    if (!cutoff) return;
    if (!confirm(`Start a new school year on ${shortDay(cutoff)}? PM Routines and holidays that ended before it are cleared. Observations, tiers, and campus leaders are kept.`)) return;
    startYear.disabled = true;
    const limit = seconds(cutoff);
    await update("routines", (list = []) => list.filter((r) => r.endDate >= limit));
    await update("holidays", (list = []) => list.filter((h) => h.end >= limit));
    await update("schoolYearStart", () => limit);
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
  const holidayStart = el("input", { type: "date", "aria-label": "First Day Off" });
  const holidayEnd = el("input", { type: "date", "aria-label": "Last Day Off (for a break)" });
  const addHoliday = el("button", { type: "button", onClick: async () => {
    const start = fromInput(holidayStart.value);
    if (!start) { alert("Choose the first day off."); return; }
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
  const routineEnd = el("input", { type: "date", value: toInput(new Date()), "aria-label": "Ends On" });
  const addRoutine = el("button", { type: "button", onClick: async () => {
    const end = fromInput(routineEnd.value);
    if (!end) { alert("Choose the day it ends."); return; }
    addRoutine.disabled = true;
    await update("routines", (list = []) => [...list, { id: newID(), name: routineName.value.trim() || suggested, endDate: seconds(end) }]);
    addRoutine.disabled = false;
  } }, "Add Routine");

  wrap.append(
    el("section", { className: "card" }, el("h3", {}, "School Year"),
      row(el("span", {}, setFirst, " Set First Day of School"), firstInput),
      footer("The first Performance Management Routine (PM Routine) starts on this day. Without it, the first routine starts July 1."),
      el("div", { className: "settings-add" }, el("span", {}, "New year starting"), newYearInput, startYear, newYearNote),
      footer("At the end of a year: set the new first day of school and clear last year's PM Routines and holidays. Observations, tiers, and campus leaders are kept, and last year stays viewable with the date menu's School Year choices.")),
    el("section", { className: "card" }, el("h3", {}, "Holidays & Breaks"),
      holidayRows.length ? el("ul", { className: "settings-list" }, holidayRows) : el("p", { className: "muted" }, "No holidays yet."),
      el("div", { className: "settings-add" }, holidayName, el("span", { className: "muted small" }, "First day off"), holidayStart,
        el("span", { className: "muted small" }, "Last day off (a break)"), holidayEnd, addHoliday),
      footer("Days off aren't counted as school days in the feedback cycle statuses (Feedback Delayed, Follow-Up Delayed), feedback cycle timing, and Document Status timing. Leave the last day blank for a single day.")),
    el("section", { className: "card" }, el("h3", {}, "Performance Management Routines"),
      routineRows.length ? el("ul", { className: "settings-list" }, routineRows) : el("p", { className: "muted" }, "No Performance Management Routines yet."),
      el("div", { className: "settings-add" }, routineName, el("span", { className: "muted small" }, "Ends on"), routineEnd, addRoutine),
      footer("Each Performance Management Routine runs from the day after the previous one ends through its end date. Observations after the last end date aren't in any routine until you add the next one.")));
  return wrap;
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
