// What the signed-in person's roles open in a district (the app's RoleAccess). The database
// already limits the data each person reads; this keeps the pages in step.

/// Default for All Observer Profiles and Leader Board Numbers (the app's RoleSwitch).
const observerProfilesByDefault = new Set(["district_admin", "district_user", "campus_user"]);
const leaderBoardNumbersByDefault = observerProfilesByDefault;

/// Access in one district (`teaNumber`, `region`) from the person's roles in every district.
export function roleAccess(assignments, teaNumber, region) {
  const isSuper = assignments.some((a) => a.role === "super_admin");
  const here = assignments.filter((a) => (a.districts?.tea_number ? a.districts.tea_number === teaNumber : a.esc_region != null ? a.esc_region === region
    // A regional user of all regions (0054).
    : a.role === "regional_user" && !a.district_id));
  const has = (role) => here.some((a) => a.role === role);
  const isAdmin = isSuper || has("district_admin");
  const seesWholeDistrict = isAdmin || has("district_user") || here.some((a) => a.role === "regional_user" && a.teacher_data === true);
  const seesCampuses = has("campus_user") || has("instructional_coach");
  // Super admins are observers in every district without adding the role.
  const isObserver = isSuper || has("observer");
  const seesObserverProfiles = seesWholeDistrict || here.some((a) => ["campus_user", "instructional_coach"].includes(a.role)
    && (a.all_observer_profiles ?? observerProfilesByDefault.has(a.role)));
  const hasRole = isSuper || here.length > 0;
  // Visits classrooms here, or runs a campus or the district: opens This Week. Not teachers or regional users.
  const plansVisits = isAdmin || has("district_user") || seesCampuses || isObserver;
  // The employee IDs of the teacher roles here: whose observations are the person's own.
  const teacherEmployeeIDs = [...new Set(here.filter((a) => a.role === "teacher" && a.employee_id).map((a) => a.employee_id))];
  // A regional user without Teacher Data, and nothing more: observations without teachers, for totals.
  const seesTotalsOnly = has("regional_user") && !seesWholeDistrict && !seesCampuses && !isObserver && !teacherEmployeeIDs.length;
  // The pages with a switch of their own: any role here that covers teachers by name and has it on.
  const readers = here.filter((a) => ["district_user", "campus_user", "instructional_coach"].includes(a.role) || (a.role === "regional_user" && a.teacher_data === true));
  const opens = (key) => isAdmin || readers.some((a) => allows(a, key));
  // A caseload alone (chosen teachers) doesn't open the Leader Board, which ranks campuses.
  const campusReaders = readers.filter((a) => !a.employee_id);
  const campusRoles = here.filter((a) => ["campus_user", "instructional_coach"].includes(a.role));
  const caseloadTeacherIDs = [...new Set(campusRoles.map((a) => a.employee_id).filter(Boolean))];
  // Teachers only through a caseload: pages about whole campuses stay closed.
  const seesOnlyCaseload = !seesWholeDistrict && campusRoles.length > 0 && campusRoles.every((a) => a.employee_id);
  // The campuses these roles read in full (not a caseload's); one with neither a campus nor a teacher covers every campus.
  const wholeCampusRoles = campusRoles.filter((a) => !a.employee_id);
  const fullCampuses = [...new Set(wholeCampusRoles.map((a) => a.campuses?.name).filter(Boolean))];
  const coversEveryCampus = wholeCampusRoles.some((a) => !a.campus_id && !a.campuses);
  // Every campus's Leader Board numbers (admins always); otherwise only their own campuses'.
  const seesLeaderBoardNumbers = isAdmin || campusReaders.some((a) => a.role !== "regional_user"
    && allows(a, "leader_board")
    && (a.leader_board_numbers ?? leaderBoardNumbersByDefault.has(a.role)));
  const ownCampuses = [...new Set(here.filter((a) => ["campus_user", "instructional_coach"].includes(a.role) && a.campuses?.name).map((a) => a.campuses.name))];
  return finish({ isSuperAdmin: isSuper, isAdmin, seesWholeDistrict, seesCampuses, isObserver, seesObserverProfiles, hasRole, plansVisits,
    teacherEmployeeIDs, seesTotalsOnly, seesLeaderBoardNumbers, ownCampuses,
    caseloadTeacherIDs, seesOnlyCaseload, fullCampuses, coversEveryCampus,
    seesLeaderBoard: isAdmin || campusReaders.some((a) => allows(a, "leader_board")), seesTeacherGrowth: opens("teacher_growth"), seesObserverCalibration: opens("observer_calibration") });
}

/// The values worked out from the others.
function finish(access) {
  access.isTeacher = access.teacherEmployeeIDs.length > 0;
  access.isTeacherOnly = access.hasRole && !access.seesWholeDistrict && !access.seesCampuses && !access.isObserver && !access.seesTotalsOnly;
  access.seesTeachers = access.hasRole && !access.seesTotalsOnly;
  // Campus users and coaches rank every campus from the database's leader counts.
  access.usesLeaderBoardCounts = access.seesLeaderBoard && access.seesCampuses && !access.seesWholeDistrict;
  // Observers who can't open everyone's profile get their own (My Profile).
  access.seesOnlyOwnObserverProfile = access.isObserver && !access.seesObserverProfiles;
  return access;
}

/// The roster's teachers this person's roles cover (the app's RoleAccess.covers). Campus users,
/// coaches, and observers download the whole roster (anyone can be chosen for a new observation), so
/// pages about teachers list only these, plus teachers in the records they can see. In All Districts
/// each district's roles apply to its own roster (`access.byDistrict`; entries carry `district` and `ownCampus`).
export function visibleRoster(roster, access) {
  if (!access) return roster;
  return roster.filter((entry) => {
    const own = access.byDistrict && entry.district ? access.byDistrict.get(entry.district) : access;
    if (!own) return false;
    return !!(own.seesWholeDistrict || own.coversEveryCampus || own.fullCampuses?.includes(entry.ownCampus ?? entry.campus)
      || own.caseloadTeacherIDs?.includes(entry.employeeID) || own.teacherEmployeeIDs?.includes(entry.employeeID));
  });
}

/// Whether the Leader Board shows a campus's numbers, not only its rank.
export function showsLeaderBoardNumbers(access, campus) {
  return !access || access.seesLeaderBoardNumbers !== false || (access.ownCampuses ?? []).includes(campus);
}

/// Several districts together (All Districts): what any of them allows.
export function combinedAccess(accesses) {
  const any = (key) => accesses.some((access) => access[key]);
  const every = (key) => accesses.length > 0 && accesses.every((access) => access[key]);
  const result = { isSuperAdmin: any("isSuperAdmin"), isAdmin: any("isAdmin"), seesWholeDistrict: any("seesWholeDistrict"), seesCampuses: any("seesCampuses"),
    isObserver: any("isObserver"), seesObserverProfiles: any("seesObserverProfiles"), hasRole: any("hasRole"), plansVisits: any("plansVisits"),
    seesTotalsOnly: every("seesTotalsOnly"), seesLeaderBoardNumbers: every("seesLeaderBoardNumbers"),
    seesLeaderBoard: any("seesLeaderBoard"), seesTeacherGrowth: any("seesTeacherGrowth"), seesObserverCalibration: any("seesObserverCalibration") };
  result.teacherEmployeeIDs = [...new Set(accesses.flatMap((access) => access.teacherEmployeeIDs ?? []))];
  result.caseloadTeacherIDs = [...new Set(accesses.flatMap((access) => access.caseloadTeacherIDs ?? []))];
  result.seesOnlyCaseload = !result.seesWholeDistrict && accesses.some((access) => access.seesOnlyCaseload)
    && accesses.every((access) => access.seesOnlyCaseload || !access.seesCampuses);
  result.fullCampuses = [...new Set(accesses.flatMap((access) => access.fullCampuses ?? []))];
  result.coversEveryCampus = any("coversEveryCampus");
  result.ownCampuses = [...new Set(accesses.flatMap((access) => access.ownCampuses ?? []))];
  return finish(result);
}

/// "Your Caseload (8 Teachers)" for someone whose numbers are only their caseload's (the app's DataFreshnessLine).
export function caseloadText(access) {
  if (!access?.seesOnlyCaseload) return "";
  const count = access.caseloadTeacherIDs.length;
  const text = `Your Caseload (${count.toLocaleString()} ${count === 1 ? "Teacher" : "Teachers"})`;
  return access.isObserver ? `${text} and Your Observations` : text;
}

const dashboards = new Set(["glance", "trends", "lookFors", "dataTable", "documentStatus", "actionSteps", "feedbackCycles",
  "ttessTrends", "ttessDimensions", "ttessDataTable", "ttessDocumentStatus"]);

/// Whether a website page is open to this person (the app's RoleAccess.allows).
export function pageAllowed(key, access) {
  if (["settings", "help"].includes(key)) return true;
  // Observers enter observations; teachers see their own classroom's once released.
  // Everyone with a role finds the observations (and T-TESS evaluations) they can see; regional
  // users without teacher data see totals only.
  if (key === "myObservations" || key === "evaluations") return access.hasRole && !access.seesTotalsOnly;
  if (key === "inbox") return access.hasRole;
  // Observers, coaches, campus and district users, and admins: not teachers or regional users.
  if (key === "thisWeek") return access.hasRole && access.plansVisits;
  // District admins and super admins manage the district's people.
  if (key === "people") return access.isAdmin;
  if (key === "districtSettings") return access.isAdmin;
  if (key === "dataImports") return access.isAdmin;
  if (key === "dataQuality") return access.isAdmin;
  if (["districts", "regionalUsers", "superAdmins"].includes(key)) return !!access.isSuperAdmin;
  if (key === "teacherProfile") return access.seesTeachers;
  if (key === "observerProfile") return access.seesObserverProfiles || access.isObserver;
  // `usesCycles`: false where the district has feedback cycles off (app.js `currentAccess`).
  if (key === "feedbackCycles") return access.usesCycles !== false && access.hasRole && !access.isTeacherOnly && !access.seesTotalsOnly;
  // Each has its own role switch (the app's RoleAccess).
  if (key === "teacherGrowth") return access.seesTeacherGrowth;
  if (key === "observerCalibration") return access.seesObserverCalibration;
  if (key === "leaderBoard") return access.seesLeaderBoard;
  if (["campusProfile", "coverage"].includes(key)) return access.seesWholeDistrict || (access.seesCampuses && !access.seesOnlyCaseload);
  if (dashboards.has(key)) return access.hasRole && !access.isTeacherOnly;
  return false;
}

// MARK: Effective Access

const titles = {
  super_admin: "Super Admin", regional_user: "Regional User", district_admin: "District Admin", district_user: "District User",
  campus_user: "Campus User", observer: "Observer", instructional_coach: "Instructional Coach", teacher: "Teacher",
};
const switchTitles = { ttess: "T-TESS", feedback_cycles: "Feedback Cycles", leader_board_numbers: "Leader Board Numbers", all_observer_profiles: "All Observer Profiles",
  leader_board: "Leader Board", teacher_growth: "Teacher Growth", observer_calibration: "Observer Calibration" };

/// A switch's default for a role (the app's RoleSwitch.defaultValue).
function switchDefaultFor(key, role) {
  if (["ttess", "leader_board_numbers", "all_observer_profiles"].includes(key)) return ["district_admin", "district_user", "campus_user"].includes(role);
  if (key === "leader_board") return ["district_admin", "district_user", "campus_user", "instructional_coach", "regional_user"].includes(role);
  // About individual people, so only admins have them without being given them.
  if (key === "teacher_growth" || key === "observer_calibration") return role === "district_admin";
  if (key === "feedback_cycles") return role !== "regional_user";
  return false;
}

/// Whether a switch means anything for a role (the app's RoleSwitch.applicable).
function hasSwitch(role, key) {
  if (role === "super_admin") return false;
  if (role === "regional_user") return ["teacher_data", "ttess", "feedback_cycles", "leader_board", "teacher_growth", "observer_calibration"].includes(key);
  if (role === "teacher") return ["ttess", "feedback_cycles"].includes(key);
  if (["ttess", "feedback_cycles", "leader_board_numbers", "all_observer_profiles"].includes(key)) return true;
  // Admins always have the Leader Board, Teacher Growth, and Observer Calibration.
  return ["leader_board", "teacher_growth", "observer_calibration"].includes(key) && !["district_admin", "observer"].includes(role);
}

const allows = (r, key) => r[key] ?? switchDefaultFor(key, r.role);
const unique = (values) => [...new Set(values)];
const joinList = (values) => new Intl.ListFormat(undefined, { type: "conjunction" }).format(unique(values));

/// What a role reads of the district's teachers: "Whole District", a campus, one teacher, or null.
function readScope(r) {
  if (["super_admin", "district_admin", "district_user"].includes(r.role)) return "Whole District";
  if (["campus_user", "instructional_coach"].includes(r.role)) return r.employee_id ? `Teacher ${r.employee_id}` : r.campuses?.name ?? "Whole District";
  if (r.role === "regional_user") return allows(r, "teacher_data") ? "Whole District" : null;
  return null;
}

/// Covers chosen teachers instead of campuses.
const isCaseload = (r) => r.role !== "teacher" && !!r.employee_id;
/// "Teacher T7" for one teacher, else "Caseload (8 Teachers)".
function caseload(roles) {
  const teachers = unique(roles.filter(isCaseload).map((r) => `Teacher ${r.employee_id}`));
  return teachers.length > 1 ? [`Caseload (${teachers.length.toLocaleString()} Teachers)`] : teachers;
}

function scopes(roles) {
  const reading = roles.filter((r) => readScope(r));
  if (reading.some((r) => readScope(r) === "Whole District")) return ["Whole District"];
  return unique(reading.filter((r) => !isCaseload(r)).map(readScope)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).concat(caseload(reading));
}

function overrideNote(key, relevant, on, isAdmin) {
  const off = relevant.filter((r) => r[key] === false);
  if (!off.length || (!isAdmin && !on.length)) return null;
  return `Off on ${joinList(off.map((r) => titles[r.role]))}, but on from ${isAdmin ? "being an admin" : joinList(on.map((r) => titles[r.role]))}.`;
}

/// What a person gets in a district from all their active roles together, and which role gives
/// each (the app's EffectiveAccess): the most access wins, each switch within its own role's
/// campus or teachers; a teacher never sees their own tier. Roles are `assignments` rows.
export function effectiveAccess(roles) {
  const lines = [];
  const named = (list) => joinList(list.map((r) => titles[r.role]));
  const adminRoles = roles.filter((r) => ["super_admin", "district_admin"].includes(r.role));
  const isAdmin = adminRoles.length > 0;
  if (isAdmin) lines.push({ title: "Manage", value: "Imports, People, and Settings", source: named(adminRoles) });

  const readers = roles.filter((r) => readScope(r));
  const parts = scopes(readers);
  let sources = readers;
  const observerRoles = roles.filter((r) => r.role === "observer");
  const teacherRoles = roles.filter((r) => r.role === "teacher");
  if (observerRoles.length && !parts.includes("Whole District")) { parts.push("Their Own"); sources = sources.concat(observerRoles); }
  if (teacherRoles.length && !parts.includes("Whole District")) { parts.push("Their Own Classroom (Released)"); sources = sources.concat(teacherRoles); }
  if (!parts.length && roles.some((r) => r.role === "regional_user" && !allows(r, "teacher_data"))) {
    parts.push("Totals Without Teachers");
    sources = sources.concat(roles.filter((r) => r.role === "regional_user"));
  }
  lines.push({ title: "Observations", value: parts.length ? joinList(parts) : "None", source: sources.length ? named(sources) : null });

  for (const key of ["ttess", "feedback_cycles"]) {
    const relevant = roles.filter((r) => hasSwitch(r.role, key) && (readScope(r) || r.role === "teacher"));
    const on = relevant.filter((r) => allows(r, key));
    let values = scopes(on.filter((r) => readScope(r)));
    if (on.some((r) => r.role === "teacher") && !values.includes("Whole District")) values.push("Their Own Classroom (Released)");
    if (isAdmin) values = ["Whole District"];
    lines.push({ title: switchTitles[key], value: values.length ? joinList(values) : "None",
      source: isAdmin ? named(adminRoles) : on.length ? named(on) : null, note: overrideNote(key, relevant, on, isAdmin) });
  }

  // The Leader Board, unless it's off on every role that would open it.
  // A caseload doesn't open it.
  const boardOn = readers.filter((r) => !isCaseload(r) && allows(r, "leader_board"));
  const seesBoard = isAdmin || boardOn.length > 0;
  if (readers.length) lines.push({ title: switchTitles.leader_board, value: seesBoard ? "Shown" : "Hidden",
    source: named(isAdmin ? adminRoles : seesBoard ? boardOn : readers),
    note: overrideNote("leader_board", readers.filter((r) => !isCaseload(r) && hasSwitch(r.role, "leader_board")), boardOn, isAdmin) });

  const boardRoles = roles.filter((r) => ["district_user", "campus_user", "instructional_coach"].includes(r.role) && !isCaseload(r) && allows(r, "leader_board"));
  const numbersOn = boardRoles.filter((r) => allows(r, "leader_board_numbers"));
  const campusRoles = roles.filter((r) => ["campus_user", "instructional_coach"].includes(r.role));
  const ownCampuses = unique(campusRoles.map((r) => r.campuses?.name).filter(Boolean)).sort();
  if (isAdmin || boardRoles.length) {
    const line = isAdmin ? { value: "Every Campus", source: named(adminRoles) }
      : numbersOn.length ? { value: "Every Campus", source: named(numbersOn) }
      : ownCampuses.length ? { value: `${joinList(ownCampuses)} (Ranks Only for Others)`, source: named(campusRoles) }
      : { value: "Ranks Only", source: null };
    lines.push({ title: "Leader Board Numbers", ...line, note: overrideNote("leader_board_numbers", boardRoles, numbersOn, isAdmin) });
  }

  const whole = roles.filter((r) => ["super_admin", "district_admin", "district_user"].includes(r.role) || (r.role === "regional_user" && allows(r, "teacher_data")));
  const profilesOn = campusRoles.filter((r) => allows(r, "all_observer_profiles"));
  const isObserver = roles.some((r) => ["super_admin", "observer"].includes(r.role));
  if (whole.length || campusRoles.length || isObserver) {
    const every = whole.concat(profilesOn);
    lines.push({ title: "Observer Profiles",
      value: every.length ? "Every Observer" : isObserver ? "Their Own (My Profile)" : "None",
      source: every.length ? named(every) : isObserver ? named(observerRoles) : null,
      note: whole.length ? null : overrideNote("all_observer_profiles", campusRoles, profilesOn, false) });
  }

  // Teacher Growth and Observer Calibration: the pages show everything the person's roles read.
  for (const key of readers.length ? ["teacher_growth", "observer_calibration"] : []) {
    const relevant = readers.filter((r) => hasSwitch(r.role, key));
    const on = relevant.filter((r) => allows(r, key));
    const open = isAdmin || on.length > 0;
    lines.push({ title: switchTitles[key], value: open ? joinList(scopes(readers)) : "None",
      source: isAdmin ? named(adminRoles) : open ? named(on) : null, note: overrideNote(key, relevant, on, isAdmin) });
  }

  if (isObserver) {
    const places = observerRoles.filter((r) => !isCaseload(r)).map((r) => r.campuses?.name ?? "Whole District").concat(caseload(observerRoles));
    const value = roles.some((r) => r.role === "super_admin") || places.includes("Whole District") ? "Whole District" : joinList(places);
    lines.push({ title: "Enters Observations", value, source: named(roles.filter((r) => ["super_admin", "observer"].includes(r.role))) });
  }
  if (teacherRoles.length) lines.push({ title: "Their Own Tier", value: "Never", source: "Teacher" });
  return lines;
}
