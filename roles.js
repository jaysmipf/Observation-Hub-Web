// What the signed-in person's roles open in a district (the app's RoleAccess). The database
// already limits the data each person reads; this keeps the pages in step.

/// Default for All Observer Profiles and Leader Board Numbers (the app's RoleSwitch).
const observerProfilesByDefault = new Set(["district_admin", "district_user", "campus_user"]);
const leaderBoardNumbersByDefault = observerProfilesByDefault;

/// Access in one district (`teaNumber`, `region`) from the person's roles in every district.
export function roleAccess(assignments, teaNumber, region) {
  const isSuper = assignments.some((a) => a.role === "super_admin");
  const here = assignments.filter((a) => (a.districts?.tea_number ? a.districts.tea_number === teaNumber : a.esc_region != null && a.esc_region === region));
  const has = (role) => here.some((a) => a.role === role);
  const isAdmin = isSuper || has("district_admin");
  const seesWholeDistrict = isAdmin || has("district_user") || here.some((a) => a.role === "regional_user" && a.teacher_data === true);
  const seesCampuses = has("campus_user") || has("instructional_coach");
  // Super admins are observers in every district without adding the role.
  const isObserver = isSuper || has("observer");
  const seesObserverProfiles = seesWholeDistrict || here.some((a) => ["campus_user", "instructional_coach"].includes(a.role)
    && (a.all_observer_profiles ?? observerProfilesByDefault.has(a.role)));
  const hasRole = isSuper || here.length > 0;
  // The employee IDs of the teacher roles here: whose observations are the person's own.
  const teacherEmployeeIDs = [...new Set(here.filter((a) => a.role === "teacher" && a.employee_id).map((a) => a.employee_id))];
  // A regional user without Teacher Data, and nothing more: observations without teachers, for totals.
  const seesTotalsOnly = has("regional_user") && !seesWholeDistrict && !seesCampuses && !isObserver && !teacherEmployeeIDs.length;
  // Every campus's Leader Board numbers (admins always); otherwise only their own campuses'.
  const seesLeaderBoardNumbers = isAdmin || here.some((a) => ["district_user", "campus_user", "instructional_coach"].includes(a.role)
    && (a.leader_board_numbers ?? leaderBoardNumbersByDefault.has(a.role)));
  const ownCampuses = [...new Set(here.filter((a) => ["campus_user", "instructional_coach"].includes(a.role) && a.campuses?.name).map((a) => a.campuses.name))];
  return finish({ isAdmin, seesWholeDistrict, seesCampuses, isObserver, seesObserverProfiles, hasRole,
    teacherEmployeeIDs, seesTotalsOnly, seesLeaderBoardNumbers, ownCampuses });
}

/// The values worked out from the others.
function finish(access) {
  access.isTeacher = access.teacherEmployeeIDs.length > 0;
  access.isTeacherOnly = access.hasRole && !access.seesWholeDistrict && !access.seesCampuses && !access.isObserver && !access.seesTotalsOnly;
  access.seesTeachers = access.hasRole && !access.seesTotalsOnly;
  // Campus users and coaches rank every campus from the database's leader counts.
  access.usesLeaderBoardCounts = access.seesCampuses && !access.seesWholeDistrict;
  // Observers who can't open everyone's profile get their own (My Profile).
  access.seesOnlyOwnObserverProfile = access.isObserver && !access.seesObserverProfiles;
  return access;
}

/// Whether the Leader Board shows a campus's numbers, not only its rank.
export function showsLeaderBoardNumbers(access, campus) {
  return !access || access.seesLeaderBoardNumbers !== false || (access.ownCampuses ?? []).includes(campus);
}

/// Several districts together (All Districts): what any of them allows.
export function combinedAccess(accesses) {
  const any = (key) => accesses.some((access) => access[key]);
  const every = (key) => accesses.length > 0 && accesses.every((access) => access[key]);
  const result = { isAdmin: any("isAdmin"), seesWholeDistrict: any("seesWholeDistrict"), seesCampuses: any("seesCampuses"),
    isObserver: any("isObserver"), seesObserverProfiles: any("seesObserverProfiles"), hasRole: any("hasRole"),
    seesTotalsOnly: every("seesTotalsOnly"), seesLeaderBoardNumbers: every("seesLeaderBoardNumbers") };
  result.teacherEmployeeIDs = [...new Set(accesses.flatMap((access) => access.teacherEmployeeIDs ?? []))];
  result.ownCampuses = [...new Set(accesses.flatMap((access) => access.ownCampuses ?? []))];
  return finish(result);
}

const dashboards = new Set(["glance", "trends", "lookFors", "dataTable", "documentStatus", "actionSteps", "feedbackCycles",
  "ttessTrends", "ttessDimensions", "ttessDataTable", "ttessDocumentStatus"]);

/// Whether a website page is open to this person (the app's RoleAccess.allows).
export function pageAllowed(key, access) {
  if (["settings", "help", "plan"].includes(key)) return true;
  // Observers enter observations; teachers see their own classroom's once released.
  if (key === "myObservations") return access.isObserver || access.isTeacher;
  if (key === "inbox") return access.hasRole;
  // District admins and super admins manage the district's people.
  if (key === "people") return access.isAdmin;
  if (key === "teacherProfile") return access.seesTeachers;
  if (key === "observerProfile") return access.seesObserverProfiles || access.isObserver;
  if (key === "feedbackCycles") return access.hasRole && !access.isTeacherOnly && !access.seesTotalsOnly;
  if (["campusProfile", "leaderBoard", "coverage"].includes(key)) return access.seesWholeDistrict || access.seesCampuses;
  if (dashboards.has(key)) return access.hasRole && !access.isTeacherOnly;
  return false;
}
