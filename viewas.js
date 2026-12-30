// View As (the app's ViewAsModel and ViewAsRules): a district admin or super admin sees the open
// district as someone in it, from that person's window on Manage › People. The pages follow the
// person's roles through the same rules as when they sign in (`roles.js` `roleAccess`), and the data
// already in this browser narrows to what the database would give them: `viewRules` is its read
// rules. View only: nothing they could do is done, because their pages get a client that refuses
// (`viewOnlyClient`). Kept in memory; Stop Viewing, another district, signing out, or reloading ends it.
//
// Tests/ViewAs/view-as-roles.json in the app's project holds the database's own answers for
// eighteen example people. The app and this file are both checked against it, so change them together.

import { el, displayDate } from "./ui.js";
import { roleAccess } from "./roles.js";
import { roleTitles } from "./userlist.js";
import { displayName, firstLast, leaderMatcher } from "./names.js";
import { isReleasedToTeacher } from "./observe.js";
import { hasNoScores } from "./data.js";
import { startOfDay } from "./metrics.js";
import { targetWeeks, visitTargets } from "./thisweek.js";

// MARK: Who can be viewed

/// Not yourself, not admins (who see what you do), and only someone with a role here.
export function canView(member, me) {
  return !!member.roles.length && String(member.id).toLowerCase() !== String(me ?? "").toLowerCase()
    && !member.roles.some((r) => ["super_admin", "district_admin"].includes(r.role));
}

/// The person as viewed in a district: all their roles here together. Someone still waiting for an
/// email or activation is viewed with the roles that are waiting for them.
export function viewedPerson(member, district) {
  const active = member.roles.filter((r) => !r.pending);
  return { id: member.id, name: member.name, isWaiting: !active.length,
    roles: structuredClone(active.length ? active : member.roles), districtID: district.id };
}

/// "Campus User and Observer".
export const viewedTitle = (person) => new Intl.ListFormat(undefined, { type: "conjunction" })
  .format([...new Set(person.roles.map((r) => r.role))].map((role) => roleTitles[role]));

/// What their roles open. Every role on People reaches the open district.
export function viewedAccess(person) {
  return roleAccess(person.roles.map((r) => ({ ...r, districts: { tea_number: "viewed" } })), "viewed", null);
}

/// The page View As opens on.
export function viewedFirstPage(person) {
  const access = viewedAccess(person);
  if (access.isTeacherOnly) return "teacherProfile";
  return access.isObserver && !access.seesWholeDistrict && !access.seesCampuses ? "thisWeek" : "glance";
}

// MARK: The database's read rules

/// Whether a role reads a kind of record (each switch, or its default for the role).
function reads(role, need) {
  if (need === "ttess") return role.ttess ?? ["district_admin", "district_user", "campus_user"].includes(role.role);
  if (need === "cycles") return role.feedback_cycles ?? role.role !== "regional_user";
  if (need === "tiers") return !["observer", "teacher"].includes(role.role);
  return true;
}

function scopeOf(roles, need) {
  const scope = { whole: false, totals: false, campuses: new Set(), teachers: new Set(), own: new Set() };
  for (const role of roles.filter((r) => reads(r, need))) {
    if (role.role === "district_user") scope.whole = true;
    else if (role.role === "regional_user") scope[role.teacher_data === true ? "whole" : "totals"] = true;
    else if (["campus_user", "instructional_coach"].includes(role.role)) {
      if (role.employee_id) scope.teachers.add(role.employee_id);
      else if (role.campuses?.name) scope.campuses.add(role.campuses.name);
      else if (!role.campus_id) scope.whole = true;
    } else if (role.role === "teacher" && role.employee_id) scope.own.add(role.employee_id);
    // An observer reads their own observations, by owner.
  }
  return scope;
}

/// Which of the district's records a person's roles open (the app's ViewAsRules).
export function viewRules(person) {
  const same = (id) => id != null && String(id).toLowerCase() === String(person.id).toLowerCase();
  const scopes = Object.fromEntries(["observations", "ttess", "cycles", "tiers"].map((need) => [need, scopeOf(person.roles, need)]));
  const covers = (scope, campus, teacher) => scope.whole || scope.campuses.has(campus) || (!!teacher && scope.teachers.has(teacher));
  const record = (scope, o) => scope.totals || covers(scope, o.school, o.employeeID) || same(o.ownerID) || same(o.entry?.observerPersonID)
    || (scope.own.has(o.employeeID) && isReleasedToTeacher(o));
  return {
    withoutTeachers: (need) => scopes[need].totals && !scopes[need].whole,
    observation: (o) => record(scopes.observations, o),
    evaluation: (t) => record(scopes.ttess, t),
    /// `raw.campus` is its observation's, or the tracker sheet's. A teacher gets their own once the
    /// observation is released (0060): `released` has those observations' row IDs.
    cycle: (raw, released) => {
      const cycle = raw.cycle;
      if (!cycle) return covers(scopes.cycles, raw.campus, raw.teacherEmployeeID) || same(raw.observerPersonID) || scopes.cycles.own.has(raw.teacherEmployeeID);
      return covers(scopes.cycles, raw.campus, cycle.teacherEmployeeID) || same(cycle.assignedTo) || same(cycle.observerPersonID)
        || (scopes.cycles.own.has(cycle.teacherEmployeeID) && released.has(String(cycle.observationRowID).toLowerCase()));
    },
    /// Everyone who observes or reads campuses gets the whole roster; a teacher only themselves.
    roster: (id) => scopes.observations.whole || scopes.observations.own.has(id)
      || person.roles.some((r) => ["campus_user", "instructional_coach", "observer"].includes(r.role)),
    /// Tiers and New Teachers. Never the person's own.
    tier: (id, rosterCampus) => !scopes.observations.own.has(id) && covers(scopes.tiers, rosterCampus, id),
    /// Who This Week lists (`visit_schedule`).
    visits: (id, campus) => !scopes.observations.own.has(id) && person.roles.some((r) => {
      if (r.role === "district_user") return true;
      if (!["observer", "campus_user", "instructional_coach"].includes(r.role)) return false;
      if (r.employee_id) return r.employee_id === id;
      return r.campuses?.name ? r.campuses.name === campus : !r.campus_id; // Neither a teacher nor a campus: everyone.
    }),
  };
}

/// Regional totals come without teachers: no names, feedback, or entry details, and an ID that only counts them.
function withoutTeacher(item, ids) {
  if (item.employeeID && !ids.has(item.employeeID)) ids.set(item.employeeID, `T-${ids.size + 1}`);
  return { ...item, teacher: "Unknown", employeeID: item.employeeID ? ids.get(item.employeeID) : "", notes: "", entry: null, raw: null, rawEvaluation: null };
}

/// The teachers This Week lists for the person: everyone on the roster at their roster campus, and
/// anyone else observed at the campus of their latest visit, as `visit_schedule` answers.
export function viewedVisits(data, person, now = new Date()) {
  const rules = viewRules(person);
  const { settings } = data;
  const targets = visitTargets(settings);
  const today = startOfDay(now);
  const latest = new Map();
  for (const item of [...data.observations, ...data.ttess]) {
    if (!item.employeeID || !item.date || startOfDay(item.date) > today) continue;
    const known = latest.get(item.employeeID);
    if (!known || item.date > known.date) latest.set(item.employeeID, item);
  }
  const people = new Map([...latest].map(([id, item]) => [id, { name: item.teacher, campus: item.school }]));
  for (const r of settings.roster ?? []) {
    if (!r.employeeID) continue;
    const known = people.get(r.employeeID);
    people.set(r.employeeID, { name: r.name ? displayName(r.name) : known?.name || r.employeeID, campus: r.campus || known?.campus || "" });
  }
  return [...people].filter(([id, p]) => rules.visits(id, p.campus)).map(([id, p]) => {
    const tier = (settings.tierHistory[id] ?? []).filter((e) => e.effectiveDate <= now).sort((a, b) => a.effectiveDate - b.effectiveDate).at(-1)?.tier ?? null;
    return { employeeID: id, name: p.name || id, campus: p.campus, lastVisit: latest.get(id)?.date ?? null,
      weeks: targetWeeks(targets, tier, settings.newTeacherIDs.has(id)) };
  });
}

/// Every campus's leader counts for a board's dates, as `leader_board_counts` answers a campus user or coach.
export function viewedLeaderCounts(data, period) {
  const leaderOf = leaderMatcher(data.settings.leaders ?? []);
  return data.observations.filter((o) => o.date && o.date >= period.start && o.date < period.end && !hasNoScores(o))
    .map((o) => ({ campus: o.school, observer: leaderOf(o), kind: "observation", scored: true, count: 1 }));
}

/// The district's data as the person would download it (a new object; `data` isn't changed).
/// Private notes and drafts are left out, whoever wrote them.
export function narrowForPerson(data, person, now = new Date()) {
  const rules = viewRules(person);
  const ids = new Map();
  const kept = (items, sees, need) => {
    const list = items.filter(sees);
    return rules.withoutTeachers(need) ? list.map((item) => withoutTeacher(item, ids)) : list;
  };
  const observations = kept(data.observations, rules.observation, "observations");
  const ttess = kept(data.ttess, rules.evaluation, "ttess");
  const visible = new Set(observations.map((o) => String(o.rowID ?? o.id).toLowerCase()));
  const sees = (rowID) => rowID != null && visible.has(String(rowID).toLowerCase());
  const released = new Set(data.observations.filter(isReleasedToTeacher).map((o) => String(o.rowID ?? o.id).toLowerCase()));
  const cycles = data.cycles.filter((raw) => rules.cycle(raw, released)).map((raw) => {
    if (!raw.cycle) return { ...raw, notes: "" };
    const cycle = { ...raw.cycle, notes: [] };
    if (!sees(cycle.followUpRowID)) cycle.followUpObservationID = null;
    if (sees(cycle.observationRowID)) return { ...raw, cycle };
    // Its observation isn't theirs to open, so the cycle comes without what the observation says.
    return { ...raw, campus: "", teacher: cycle.teacherEmployeeID, gradeLevel: "", subject: "", observer: "", cycle: { ...cycle, observationID: null } };
  });
  const { settings } = data;
  const rosterCampus = new Map((settings.roster ?? []).map((r) => [r.employeeID, r.campus]));
  const roster = (settings.roster ?? []).filter((r) => rules.roster(r.employeeID));
  return {
    ...data, observations, ttess, cycles, drafts: [], waitingPeople: [],
    viewedVisits: viewedVisits(data, person, now),
    settings: { ...settings, roster,
      tierHistory: Object.fromEntries(Object.entries(settings.tierHistory).filter(([id]) => rules.tier(id, rosterCampus.get(id)))),
      newTeacherIDs: new Set([...settings.newTeacherIDs].filter((id) => rules.tier(id, rosterCampus.get(id)))),
      anonymousTeachers: observations.length + ttess.length > 0 && !roster.length && [...observations, ...ttess].every((o) => !o.teacher || o.teacher === "Unknown") },
  };
}

// MARK: View only

const refused = { message: "You're viewing as someone else, so nothing can be changed. Choose Stop Viewing first." };

/// Stands in for the database client on the pages while viewing: it asks and changes nothing (a real
/// request would run as the admin). Reads come back empty; anything else is refused.
export const viewOnlyClient = {
  from: () => answer(false),
  rpc: () => answer(true),
};

function answer(writes) {
  let isWrite = writes, one = false;
  const query = new Proxy({}, { get: (_, name) => {
    if (name === "then") return (resolve) => Promise.resolve({ data: isWrite || one ? null : [], error: isWrite ? refused : null }).then(resolve);
    return () => {
      if (["insert", "update", "upsert", "delete"].includes(name)) isWrite = true;
      if (["single", "maybeSingle"].includes(name)) one = true;
      return query;
    };
  } });
  return query;
}

// MARK: Starting, the banner, and the history

/// Records that this admin is viewing as the person (0059, which refuses when it isn't allowed).
export async function recordViewAs(supabase, person) {
  const { error } = await supabase.rpc("record_view_as", { p_district: person.districtID, p_person: person.id });
  return error;
}

/// Across the top while viewing: who, what's left out, and Stop Viewing.
export function viewAsBanner(person, stop) {
  return el("section", { className: "card preview-banner", role: "status" },
    el("div", {}, el("strong", {}, `Viewing as ${firstLast(person.name)}, ${viewedTitle(person)}`),
      el("div", { className: "muted small" }, `${person.isWaiting ? "What they'll see once they have access. " : ""}View only. Their Inbox, drafts, and private notes aren't shown.`)),
    el("button", { type: "button", onClick: stop }, "Stop Viewing"));
}

/// Inbox and Settings while viewing: they're personal, so they stay closed.
export function viewAsClosedPage(key) {
  return el("section", { className: "card" },
    el("h3", {}, key === "inbox" ? "Inbox Isn't Shown" : "Settings Aren't Shown"),
    el("p", { className: "muted" }, key === "inbox" ? "Messages are personal, so View As leaves them out."
      : "Settings are personal to each person and browser. Choose Stop Viewing to open yours."));
}

/// The View As History list: who viewed as whom, and when.
export function viewAsHistoryList(entries) {
  if (!entries.length) return el("p", { className: "muted" }, "No one has used View As. Each time an admin views this district as someone else, it's listed here.");
  const name = (value) => (value ? firstLast(value) : "Someone removed since");
  return el("div", {},
    el("ul", { className: "activity-list" }, entries.map((entry) => {
      const at = new Date(entry.viewed_at);
      return el("li", {}, el("span", {}, `${name(entry.viewer)} viewed as ${name(entry.viewed)}`),
        el("span", { className: "muted small" }, `${displayDate(at)} at ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`));
    })),
    entries.length === 200 ? el("p", { className: "muted small" }, "The latest 200 times.") : null);
}
