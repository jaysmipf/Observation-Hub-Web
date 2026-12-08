// What the signed-in person's roles open in a district (the app's RoleAccess). The database
// already limits the data each person reads; this keeps the pages in step.

/// Default for All Observer Profiles (the app's RoleSwitch).
const observerProfilesByDefault = new Set(["district_admin", "district_user", "campus_user"]);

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
  return { isAdmin, seesWholeDistrict, seesCampuses, isObserver, seesObserverProfiles, hasRole,
    teacherEmployeeIDs, isTeacher: teacherEmployeeIDs.length > 0,
    isTeacherOnly: hasRole && !seesWholeDistrict && !seesCampuses && !isObserver };
}

/// Several districts together (All Districts): what any of them allows.
export function combinedAccess(accesses) {
  const any = (key) => accesses.some((access) => access[key]);
  const result = { isAdmin: any("isAdmin"), seesWholeDistrict: any("seesWholeDistrict"), seesCampuses: any("seesCampuses"),
    isObserver: any("isObserver"), seesObserverProfiles: any("seesObserverProfiles"), hasRole: any("hasRole") };
  result.teacherEmployeeIDs = [...new Set(accesses.flatMap((access) => access.teacherEmployeeIDs ?? []))];
  result.isTeacher = result.teacherEmployeeIDs.length > 0;
  result.isTeacherOnly = result.hasRole && !result.seesWholeDistrict && !result.seesCampuses && !result.isObserver;
  return result;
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
  if (key === "teacherProfile") return access.hasRole;
  if (key === "observerProfile") return access.seesObserverProfiles;
  if (["campusProfile", "leaderBoard", "coverage"].includes(key)) return access.seesWholeDistrict || access.seesCampuses;
  if (dashboards.has(key)) return access.hasRole && !access.isTeacherOnly;
  return false;
}
