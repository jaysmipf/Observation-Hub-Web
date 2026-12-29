// Observe › This Week (the app's ThisWeekView): teachers due a visit (from the district's visit
// targets: every N weeks per tier, new teachers, and teachers without a tier; the most frequent
// wins), the person's open follow-ups, drafts, and observations waiting to be released.
// Admins and the sample work the schedule out in the browser from the downloaded data; everyone
// else asks Observation Hub (`visit_schedule`, migration 0029), since observers don't download
// every observation or tier. It never returns a tier.

import { el, info, table, tile, displayDate, headline, badge } from "./ui.js";
import { startOfDay, addDays, holidayDays, networkDays } from "./metrics.js";
import { displayName } from "./names.js";
import { observationContext, startObservationOf } from "./observe.js";
import { cycleRecord, cycleStatus } from "./cycles.js";
import { actionRequiredCard, isMine } from "./cycledetail.js";
import { storage } from "./storage.js";

const campusKey = "observationHubThisWeekCampus";
const onScheduleKey = "observationHubThisWeekOnSchedule";
const sameID = (a, b) => a != null && b != null && String(a).toLowerCase() === String(b).toLowerCase();

// MARK: The rules (VisitTargets and VisitSchedule in the app)

/// The most frequent target that applies to a teacher (weeks), or null.
export function targetWeeks(targets, tier, isNewTeacher) {
  const found = [];
  const valid = (n) => Number.isInteger(n) && n >= 1 && n <= 52;
  if (tier != null && valid(targets?.tierWeeks?.[tier])) found.push(targets.tierWeeks[tier]);
  if (isNewTeacher && valid(targets?.newTeacherWeeks)) found.push(targets.newTeacherWeeks);
  if (tier == null && valid(targets?.untieredWeeks)) found.push(targets.untieredWeeks);
  return found.length ? Math.min(...found) : null;
}

export const weekLabel = (weeks) => (weeks === 1 ? "Every week" : `Every ${weeks} weeks`);

/// The day `count` school days after `date` (weekends and holidays skipped).
export function addingSchoolDays(date, count, holidays) {
  let day = startOfDay(date);
  let left = count;
  for (let steps = 0; left > 0 && steps < 3660; steps += 1) {
    day = addDays(day, 1);
    if (day.getDay() !== 0 && day.getDay() !== 6 && !holidays.has(day.getTime())) left -= 1;
  }
  return day;
}

/// July 1 of the school year a date falls in.
export function schoolYearStart(date) {
  return new Date(date.getMonth() >= 6 ? date.getFullYear() : date.getFullYear() - 1, 6, 1);
}

/// Each teacher with a target and when they're due, soonest due first.
/// teachers: [{ employeeID, name, campus, lastVisit: Date|null, weeks: number|null }]
export function visitsDue(teachers, { now = new Date(), yearStart = null, holidays = new Set() } = {}) {
  const today = startOfDay(now);
  const start = startOfDay(yearStart ?? schoolYearStart(now));
  // This week's Sunday (weeks run Monday–Sunday).
  const weekEnd = addDays(today, (7 - today.getDay()) % 7);
  return teachers.filter((t) => t.weeks > 0).map((t) => {
    const last = t.lastVisit ? startOfDay(t.lastVisit) : null;
    const visit = last && last >= start && last <= today ? last : null;
    const dueOn = addingSchoolDays(visit ?? start, t.weeks * 5, holidays);
    const status = dueOn < today ? "Overdue" : dueOn <= weekEnd ? "Due This Week" : "On Schedule";
    const late = status === "Overdue" ? Math.max(networkDays(dueOn, today, holidays) - 1, 1) : 0;
    return { ...t, lastVisit: visit, dueOn, status, schoolDaysOverdue: late };
  }).sort((a, b) => (a.dueOn - b.dueOn) || a.name.localeCompare(b.name));
}

export function statusText(visit, now = new Date()) {
  if (visit.status === "Overdue") return `Overdue by ${visit.schoolDaysOverdue} school ${visit.schoolDaysOverdue === 1 ? "day" : "days"}`;
  if (visit.status === "Due This Week") {
    return startOfDay(visit.dueOn).getTime() === startOfDay(now).getTime() ? "Due Today" : `Due ${visit.dueOn.toLocaleDateString(undefined, { weekday: "short" })}`;
  }
  return `Due ${displayDate(visit.dueOn)}`;
}

/// The district's visit targets as saved (SyncedLookups.visitTargets).
export function visitTargets(settings) {
  for (const copy of settings.copies ?? []) if (copy?.visitTargets) return copy.visitTargets;
  return {};
}

/// The same as `visit_schedule`, from the downloaded data: everyone on the roster or observed,
/// their latest visit (observation or T-TESS, not a draft, not in the future), and their target today.
export function localVisitTeachers(data, { excluding = [], now = new Date() } = {}) {
  const { settings } = data;
  const targets = visitTargets(settings);
  const today = startOfDay(now);
  const own = new Set(excluding.map((id) => String(id).trim().toLowerCase()));
  const people = new Map();
  const latest = new Map();
  const note = (id, date) => {
    if (!id || !date || startOfDay(date) > today) return;
    if (!latest.has(id) || date > latest.get(id)) latest.set(id, date);
  };
  for (const o of data.observations) {
    note(o.employeeID, o.date);
    if (o.employeeID && !people.has(o.employeeID)) people.set(o.employeeID, { name: o.teacher, campus: o.school });
  }
  for (const t of data.ttess) note(t.employeeID, t.date);
  for (const r of settings.roster ?? []) {
    if (r.employeeID && !people.has(r.employeeID)) people.set(r.employeeID, { name: r.name ? displayName(r.name) : r.employeeID, campus: r.campus });
  }
  return [...people].filter(([id]) => !own.has(String(id).toLowerCase())).map(([id, person]) => {
    const entries = (settings.tierHistory[id] ?? []).filter((e) => e.effectiveDate <= now).sort((a, b) => a.effectiveDate - b.effectiveDate);
    const tier = entries.at(-1)?.tier ?? null;
    return { employeeID: id, name: person.name || id, campus: person.campus ?? "", lastVisit: latest.get(id) ?? null,
      weeks: targetWeeks(targets, tier, settings.newTeacherIDs.has(id)) };
  });
}

// MARK: The database's list

let cache = { district: null, at: 0, teachers: null, failed: false, loading: false };

/// "2026-12-04" as a local date.
const fromDay = (text) => { if (!text) return null; const [y, m, d] = text.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };

async function load(supabase, district, rerender, force = false) {
  if (cache.loading) return;
  if (!force && cache.district === district.id && Date.now() - cache.at < 60000) return;
  cache = { ...cache, loading: true, failed: false, district: district.id, teachers: cache.district === district.id ? cache.teachers : null };
  const rows = [];
  try {
    for (let start = 0; ; start += 1000) {
      const { data, error } = await supabase.rpc("visit_schedule", { p_district: district.id }).order("employee_id").range(start, start + 999);
      if (error) throw error;
      rows.push(...(data ?? []));
      if ((data ?? []).length < 1000) break;
    }
    cache = { district: district.id, at: Date.now(), loading: false, failed: false,
      teachers: rows.map((r) => ({ employeeID: r.employee_id, name: r.teacher ? displayName(r.teacher) : r.employee_id, campus: r.campus ?? "",
        lastVisit: fromDay(r.last_visit), weeks: r.weeks ?? null })) };
  } catch {
    cache = { ...cache, loading: false, failed: true };
  }
  rerender();
}

// MARK: The page

/// `openPage(key)` switches pages (Observe opens Observations with a new observation).
export function thisWeekPage({ data, rerender, openPage, sample = false, header = null }) {
  const context = observationContext();
  const access = context.access();
  const me = context.personID();
  const district = context.district?.();
  // While viewing as someone, their list is worked out here (viewas.js).
  const usesDatabase = !sample && !access.isAdmin && district != null && !data.viewedVisits;
  const page = el("div");
  if (header) page.append(header);

  let teachers = data.viewedVisits ?? null;
  if (teachers) {
    // Already only the teachers their roles cover.
  } else if (usesDatabase) {
    if (cache.district === district.id) teachers = cache.teachers;
    load(context.supabase, district, rerender);
  } else {
    // Like the database's visit_schedule: every visit and tier (the whole sample while viewing it as
    // a role), for the campuses the role covers.
    teachers = localVisitTeachers(data.visitSource ?? data, { excluding: access.teacherEmployeeIDs ?? [] })
      .filter((t) => !access.visitCampuses || access.visitCampuses.includes(t.campus))
      .filter((t) => !access.seesOnlyCaseload || access.caseloadTeacherIDs.includes(t.employeeID));
  }
  const holidays = holidayDays(data.settings);
  const due = teachers ? visitsDue(teachers, { yearStart: data.settings.schoolYearStart, holidays }) : null;

  const campuses = [...new Set((due ?? []).map((v) => v.campus).filter(Boolean))].sort();
  const campus = campuses.includes(storage.getItem(campusKey)) ? storage.getItem(campusKey) : "";
  const showsOnSchedule = storage.getItem(onScheduleKey) === "true";
  const shown = (due ?? []).filter((v) => !campus || v.campus === campus);
  const rows = shown.filter((v) => showsOnSchedule || v.status !== "On Schedule");

  // The person's own work.
  const mineEntry = (o) => o.entry && sameID(o.entry.observerPersonID, me);
  // The district's setup (0050): entering observations or feedback cycles can be off.
  const entryOn = access.entersObservations !== false;
  const drafts = entryOn ? data.drafts.filter(mineEntry) : [];
  const waiting = data.observations.filter((o) => mineEntry(o) && o.entry.status === "submitted");
  const cycles = data.cycles.map((raw) => { const r = cycleRecord(raw, data.settings); r.status = cycleStatus(r, holidays); return r; });
  const openFollowUps = cycles.filter((r) => r.cycle && r.status !== "Complete" && isMine(r.cycle, me)).length;
  const weekStart = startOfDay(new Date());
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  const weekEnd = addDays(weekStart, 7);
  const name = context.personName?.() ?? "";
  const observedThisWeek = data.observations.filter((o) => o.date && o.date >= weekStart && o.date < weekEnd
    && (mineEntry(o) || sameID(o.ownerID, me) || (!o.ownerID && name && displayName(o.observer).toLowerCase() === displayName(name).toLowerCase()))).length;

  const needed = shown.filter((v) => v.status !== "On Schedule");
  const overdue = shown.filter((v) => v.status === "Overdue").length;
  // On paper, what the campus menu shows and which week it is.
  const place = campus || (access.seesOnlyCaseload ? "Your Caseload" : "All Campuses");
  page.append(el("p", { className: "muted print-only" }, `${place} · Week of ${displayDate(weekStart)}`));
  page.append(el("div", { className: "headline-row" },
    headline("Visits Due", due ? needed.length.toLocaleString() : "–", {
      caption: "Through Sunday",
      alert: overdue ? { kind: "late", text: `${overdue.toLocaleString()} overdue` } : null,
    }),
    el("div", { className: "tiles" },
    access.makesCycles === false ? null : tile("Open Follow-Ups", openFollowUps.toLocaleString(), { caption: "Assigned to you or from your observations" }),
    tile("Not Released", waiting.length.toLocaleString(), { caption: "Your submitted observations" }),
    tile("Observed This Week", observedThisWeek.toLocaleString(), { caption: "Your observations" }))));

  // Visits Due
  const canObserve = entryOn && !access.viewOnly && access.isObserver && district != null && me != null && !data.isAllDistricts;
  const campusSelect = campuses.length > 1 ? el("label", { className: "check" }, "Campus",
    el("select", { "aria-label": "Campus", onChange: (e) => { storage.setItem(campusKey, e.target.value); rerender(); } },
      el("option", { value: "", selected: !campus }, "All Campuses"),
      campuses.map((c) => el("option", { value: c, selected: c === campus }, c)))) : null;
  const scheduleToggle = el("label", { className: "check" },
    el("input", { type: "checkbox", checked: showsOnSchedule, onChange: (e) => { storage.setItem(onScheduleKey, String(e.target.checked)); rerender(); } }),
    "Show On Schedule");
  let body;
  if (!due) {
    body = cache.failed
      ? el("div", {}, el("p", { className: "muted" }, "Couldn't load who's due a visit. Check your connection and try again."),
        el("button", { type: "button", className: "secondary", onClick: () => load(context.supabase, district, rerender, true) }, "Try Again"))
      : el("p", { className: "muted" }, "Loading…");
  } else if (!due.length) {
    body = el("div", {}, el("p", { className: "muted" }, "No visit targets yet. An admin sets how often each tier should be observed under Data Imports › Visit Targets."),
      access.isAdmin || sample ? el("button", { type: "button", className: "secondary", onClick: () => openPage("dataImports") }, "Set Visit Targets…") : null);
  } else if (!rows.length) {
    body = el("p", { className: "muted" }, showsOnSchedule ? "No teachers here." : "No one is due a visit this week.");
  } else {
    body = table([{ title: "Teacher" }, { title: "Campus" }, { title: "Target" }, { title: "Last Visit" }, { title: "Due" }, { title: "Status" }],
      rows.map((v) => ({
        cells: [v.name, v.campus, weekLabel(v.weeks), v.lastVisit ? displayDate(v.lastVisit) : "Not Set", displayDate(v.dueOn), badge(statusText(v), v.status === "Overdue" ? "late" : "neutral")],
        sort: [v.name, v.campus, v.weeks, v.lastVisit?.getTime() ?? 0, v.dueOn.getTime(), v.dueOn.getTime()],
        onSelect: canObserve ? () => { startObservationOf({ employeeID: v.employeeID, name: v.name, campus: v.campus }); openPage("myObservations"); } : null,
        hint: canObserve ? `Start an observation of ${v.name}` : null,
      })));
  }
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Visits Due"),
      info("Teachers at your campuses who are due a visit, from the district's visit targets (every N weeks for each tier, new teachers, and teachers without a tier; the most frequent applies). Any observation or T-TESS evaluation by anyone counts as a visit. A teacher not visited yet this school year is due that many weeks after the first day of school. Weeks are counted in school days, so holidays and breaks push the due date back.")),
    el("div", { className: "table-toolbar print-hidden" }, campusSelect, scheduleToggle,
      usesDatabase ? el("button", { type: "button", className: "link", onClick: () => load(context.supabase, district, rerender, true) }, "Refresh") : null),
    canObserve && rows.length ? el("p", { className: "muted small print-hidden" }, "Click a teacher to start an observation of them.") : null,
    body));

  const required = access.makesCycles === false ? null : actionRequiredCard(cycles, { data, changed: context.changed });
  if (required) page.append(required);

  if (drafts.length || waiting.length) {
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, entryOn ? "Drafts and Not Released" : "Not Released"),
        info(entryOn ? "Your drafts to finish, and observations you've submitted that the teacher can't see yet. Open one from Observations › Mine to finish it or release it."
          : "Observations you've submitted that the teacher can't see yet. Open one from Observations › Mine to release it.")),
      table([{ title: "Teacher" }, { title: "Campus" }, { title: "Date" }, { title: "Status" }],
        [...drafts, ...waiting].map((o) => ({
          cells: [o.teacher || "No Teacher Chosen", o.school, o.date ? displayDate(o.date) : "Not Set", badge(o.entry.status === "draft" ? "Draft" : "Not Released")],
          sort: [o.teacher, o.school, o.date?.getTime() ?? 0, o.entry.status],
          onSelect: () => openPage("myObservations"), hint: "Opens Observations",
        })), { csv: false })));
  }
  return page;
}
