// Viewing the public sample as one of its made-up people (the app's SampleRole and
// SamplePeopleView): People lists a district admin, a district user, a campus user for each
// campus, a coach, a coach with a caseload, every sample observer, and every teacher, each with View As. The pages then
// follow that role through the same rules as a real person's (`roles.js` `roleAccess`), and the
// data narrows to what the database would give them. Kept in memory only; nothing is saved.

import { el } from "./ui.js";
import { roleAccess } from "./roles.js";
import { displayName, firstLast } from "./names.js";
import { isReleasedToTeacher } from "./observe.js";
import { documentState } from "./docstatus.js";
import { personOf } from "./sampledb.js";

const teaNumber = "000000";
const titles = { district_admin: "District Admin", district_user: "District User", campus_user: "Campus User",
  instructional_coach: "Instructional Coach", observer: "Observer", teacher: "Teacher" };
const order = ["district_admin", "district_user", "campus_user", "instructional_coach", "observer", "teacher"];
const campusUserNames = ["Ford, Jamie", "Shaw, Kerry", "Diaz, Robin", "Hale, Quinn", "Wells, Sydney", "Nash, Avery", "Moss, Rowan", "Cole, Emery"];

const caseloadTitle = (person) => `Caseload: ${person.caseload.length} ${person.caseload.length === 1 ? "teacher" : "teachers"}`;
export const roleTitle = (person) => [titles[person.role], person.campus, person.caseload && caseloadTitle(person)].filter(Boolean).join(" · ");

/// The sample's made-up people (the same names as the app's sample).
export function samplePeople(observations, roster = []) {
  const campuses = [...new Set(observations.map((o) => o.school).filter(Boolean))].sort();
  const people = [
    { role: "district_admin", name: "Lane, Riley" },
    { role: "district_user", name: "Price, Morgan" },
    ...campuses.map((campus, i) => ({ role: "campus_user", name: campusUserNames[i % campusUserNames.length], campus, campuses: [campus] })),
    ...(campuses.length ? [{ role: "instructional_coach", name: "Reed, Alex", campus: campuses[0], campuses: [campuses[0]] }] : []),
  ];
  // A coach with a caseload across campuses: the first eight teachers by employee ID (as in the app).
  const caseload = [...new Set(observations.map((o) => o.employeeID).filter(Boolean))].sort().slice(0, 8);
  if (caseload.length) people.push({ role: "instructional_coach", name: "Boyd, Sam", caseload });
  const byObserver = new Map();
  for (const o of observations) if (o.observer) {
    const name = o.observer;
    if (!byObserver.has(name)) byObserver.set(name, new Set());
    byObserver.get(name).add(o.school);
  }
  for (const [name, set] of [...byObserver].sort(([a], [b]) => a.localeCompare(b))) people.push({ role: "observer", name, observer: name, campuses: [...set] });
  const teachers = new Map();
  for (const o of observations) if (o.employeeID && !teachers.has(o.employeeID)) teachers.set(o.employeeID, { name: o.teacher, campus: o.school });
  for (const r of roster) if (r.employeeID && r.name && !teachers.has(r.employeeID)) teachers.set(r.employeeID, { name: displayName(r.name), campus: r.campus });
  for (const [id, t] of [...teachers].sort(([, a], [, b]) => a.name.localeCompare(b.name))) people.push({ role: "teacher", name: t.name, campus: t.campus, employeeID: id });
  return people.map((p) => ({ ...p, id: `${p.role}|${p.name}|${p.employeeID ?? ""}` }));
}

/// What a person's role opens, by the real rules, plus the campuses This Week covers.
export function sampleRoleAccess(person) {
  const assignment = (employeeID) => ({ role: person.role, districts: { tea_number: teaNumber }, employee_id: employeeID,
    campuses: ["campus_user", "instructional_coach"].includes(person.role) && person.campus ? { name: person.campus } : null });
  const access = roleAccess(person.caseload ? person.caseload.map(assignment) : [assignment(person.role === "teacher" ? person.employeeID : null)], teaNumber, null);
  if (["campus_user", "instructional_coach", "observer"].includes(person.role) && !person.caseload) access.visitCampuses = person.campuses ?? [];
  return access;
}

/// Narrows the built data to what this role would download. The full sample stays in
/// `data.visitSource` for This Week, as the database's visit_schedule sees every visit and tier.
export function narrowForRole(data, person) {
  if (!person || person.role === "district_admin") return data;
  data.visitSource = { observations: data.observations, ttess: data.ttess, settings: data.settings };
  // Observer Profiles follow the role: everyone's, an observer's own (My Profile), or none.
  const access = sampleRoleAccess(person);
  data.myAccess = access.seesObserverProfiles ? { canSeeObserverProfiles: true }
    : access.isObserver ? { observer: person.observer } : null;
  if (person.caseload) {
    data.observations = data.observations.filter((o) => person.caseload.includes(o.employeeID));
    data.ttess = data.ttess.filter((t) => person.caseload.includes(t.employeeID));
  } else if (["campus_user", "instructional_coach"].includes(person.role)) {
    data.observations = data.observations.filter((o) => o.school === person.campus);
    data.ttess = data.ttess.filter((t) => t.school === person.campus);
  } else if (person.role === "observer") {
    data.observations = data.observations.filter((o) => o.observer === person.observer);
    data.ttess = data.ttess.filter((t) => t.observer === person.observer);
  } else if (person.role === "teacher") {
    data.observations = data.observations.filter((o) => o.employeeID === person.employeeID && isReleasedToTeacher(o));
    data.ttess = data.ttess.filter((t) => t.employeeID === person.employeeID && documentState(t) !== "notReleased");
  }
  const kept = new Set(data.observations.map((o) => o.id));
  const me = personOf(person.observer ?? "").toLowerCase();
  // Uploaded cycles, like the database: a teacher or observer only where the sheet's name is
  // certain, and the sheet's notes only for admins.
  const uploaded = data.cycles.filter((c) => !c.cycle).filter((c) => {
    if (person.caseload) return person.caseload.includes(c.teacherEmployeeID);
    if (["campus_user", "instructional_coach"].includes(person.role)) return c.campus === person.campus;
    if (person.role === "observer") return c.observer === person.observer;
    if (person.role === "teacher") return c.teacherEmployeeID === person.employeeID;
    return true;
  }).map((c) => ({ ...c, notes: "" }));
  data.cycles = data.cycles.filter((c) => c.cycle).filter((c) => person.role === "observer"
    ? String(c.cycle?.observerPersonID ?? "").toLowerCase() === me || String(c.cycle?.assignedTo ?? "").toLowerCase() === me
    : kept.has(c.cycle?.observationID)).concat(uploaded);
  data.drafts = person.role === "observer" ? data.drafts : [];
  // Tiers and New Teachers need the Tiers switch: campus roles have it; observers and teachers don't.
  if (!["district_user", "campus_user", "instructional_coach"].includes(person.role)) {
    data.settings = { ...data.settings, tierHistory: {}, newTeacherIDs: new Set() };
  }
  return data;
}

const summaries = {
  district_admin: () => "Everything: every campus, imports, People, and settings.",
  district_user: () => "Every campus and person, read only.",
  campus_user: () => "Their campus's observations, T-TESS, and feedback cycles, with tiers.",
  instructional_coach: (p) => p.caseload ? `${caseloadTitle(p)}. Only them, without Campus Profile, Coverage, or the Leader Board.` : "Their campus, without All Observer Profiles or Leader Board numbers by default.",
  observer: (p) => `Their own observations and feedback cycles; This Week for ${p.campuses?.length === 1 ? p.campuses[0] : "the campuses they observe at"}.`,
  teacher: () => "Their own released observations and T-TESS evaluations, never their tier.",
};

/// People in the sample: the made-up people by role, each with View As.
export function samplePeoplePage({ people, viewing, viewAs }) {
  const page = el("div");
  const shown = people;
  // Search hides rows in place, so typing keeps its place.
  const box = el("input", { type: "search", placeholder: "Search people", "aria-label": "Search people", onInput: (e) => {
    const query = e.target.value.trim().toLowerCase();
    for (const section of page.querySelectorAll("section[data-role]")) {
      let any = false;
      for (const row of section.querySelectorAll("li")) {
        const show = !query || row.dataset.search.includes(query);
        row.hidden = !show;
        any ||= show;
      }
      section.hidden = !any;
    }
  } });
  page.append(el("section", { className: "card" },
    el("p", {}, "These made-up people show how each role sees Observation Hub. ", el("strong", {}, "View As"),
      " opens the sample as that person: only the pages their role opens, and only the data the database would give them. Changes made while viewing as someone aren't kept. In your district, People lists your real people and their roles."),
    el("div", { className: "page-actions" }, box)));
  for (const role of order) {
    const list = shown.filter((p) => p.role === role);
    if (!list.length) continue;
    page.append(el("section", { className: "card", "data-role": role },
      el("div", { className: "card-title" }, el("h3", {}, titles[role]), el("span", { className: "muted" }, list.length.toLocaleString())),
      el("ul", { className: "settings-list sample-people" }, list.map((p) => el("li", { "data-search": [p.name, p.campus ?? "", titles[role]].join(" ").toLowerCase() },
        el("div", {}, el("div", {}, p.name), el("div", { className: "muted small" }, [p.campus, summaries[role](p)].filter(Boolean).join(" · "))),
        viewing?.id === p.id
          ? el("span", { className: "agree" }, "Viewing")
          : el("button", { type: "button", className: "secondary", "aria-label": `View as ${p.name}, ${titles[role]}`, onClick: () => viewAs(p) }, "View As"))))));
  }
  return page;
}

/// Across the top while viewing as someone: who, and Stop Viewing.
export function previewBanner(person, stop) {
  return el("section", { className: "card preview-banner", role: "status" },
    el("div", {}, el("strong", {}, `Viewing as ${firstLast(person.name)}, ${roleTitle(person)}`),
      el("div", { className: "muted small" }, "The sample as this role sees it. Changes aren't kept.")),
    el("button", { type: "button", onClick: stop }, "Stop Viewing"));
}
