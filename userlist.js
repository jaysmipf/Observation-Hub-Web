// Reading a user list file (CSV or Excel) and comparing it with the district's people now: the
// app's UserListFile. Columns are found by heading: Name (or Last Name + First Name), Email,
// Role, Campus (TEA numbers or names; several separated by semicolons), Employee ID, Teacher
// IDs, the switches, and an optional District ID that must be this district's. One row per
// person per role. Uploads add and update only; nobody's roles are removed.

export const roleTitles = {
  super_admin: "Super Admin", regional_user: "Regional User", district_admin: "District Admin", district_user: "District User",
  campus_user: "Campus User", observer: "Observer", instructional_coach: "Instructional Coach", teacher: "Teacher",
};
/// Roles a district's People page gives (regional users and super admins are set up by super admins).
export const districtRoles = ["district_admin", "district_user", "campus_user", "observer", "instructional_coach", "teacher"];
const roleOrder = Object.keys(roleTitles);

/// The switches beside each role's defaults (the app's RoleSwitch).
export const roleSwitches = [
  { key: "ttess", title: "T-TESS", explanation: "See T-TESS evaluations for the teachers this role covers." },
  { key: "feedback_cycles", title: "Feedback Cycles", explanation: "See feedback cycles for the teachers this role covers." },
  { key: "leader_board", title: "Leader Board", explanation: "See the Leader Board, where campuses are ranked by their leaders' observations." },
  { key: "leader_board_numbers", title: "Leader Board Numbers", explanation: "See each campus's numbers on the Leader Board, not only its rank." },
  { key: "all_observer_profiles", title: "All Observer Profiles", explanation: "See every observer's profile, not only their own." },
  { key: "teacher_growth", title: "Teacher Growth", explanation: "Open Teacher Growth: how each teacher's scores have changed." },
  { key: "observer_calibration", title: "Observer Calibration", explanation: "Open Observer Calibration: how each observer's scores compare with everyone's." },
  { key: "teacher_data", title: "Teacher Data", explanation: "See teachers' names and individual records, not only campus and district totals." },
];

/// A caseload doesn't open the Leader Board, so its switches are left out there.
export function applicableSwitches(role, isCaseload = false) {
  if (isCaseload) return applicableSwitches(role).filter((s) => !["leader_board", "leader_board_numbers"].includes(s.key));
  if (role === "super_admin") return [];
  // For a regional user, the pages by name need Teacher Data on too.
  if (role === "regional_user") return roleSwitches.filter((s) => ["teacher_data", "ttess", "feedback_cycles", "leader_board", "teacher_growth", "observer_calibration"].includes(s.key))
    .map((s) => (["leader_board", "teacher_growth", "observer_calibration"].includes(s.key) ? { ...s, explanation: `${s.explanation} Needs Teacher Data.` } : s));
  if (role === "teacher") return roleSwitches.filter((s) => ["ttess", "feedback_cycles"].includes(s.key));
  // Admins always have the Leader Board, Teacher Growth, and Observer Calibration.
  if (role === "district_admin" || role === "observer") return roleSwitches.filter((s) => ["ttess", "feedback_cycles", "leader_board_numbers", "all_observer_profiles"].includes(s.key));
  return roleSwitches.filter((s) => s.key !== "teacher_data");
}

export function switchDefault(key, role) {
  if (["ttess", "leader_board_numbers", "all_observer_profiles"].includes(key)) return ["district_admin", "district_user", "campus_user"].includes(role);
  if (key === "leader_board") return ["district_admin", "district_user", "campus_user", "instructional_coach", "regional_user"].includes(role);
  // About individual people, so only admins have them without being given them.
  if (key === "teacher_growth" || key === "observer_calibration") return role === "district_admin";
  if (key === "feedback_cycles") return role !== "regional_user";
  return false;
}

/// "Sample High School", "Teacher T7", "Whole District".
export function placeOf(role) {
  if (role.employee_id && role.role !== "teacher") return `Teacher ${role.employee_id}`;
  if (role.role === "teacher" && role.employee_id) return role.campuses?.name ? `${role.campuses.name} · Employee ${role.employee_id}` : `Employee ${role.employee_id}`;
  return role.campuses?.name ?? "Whole District";
}

/// Covers a chosen teacher (part of a caseload) instead of a campus or the district.
export const isCaseload = (role) => !!role.employee_id && ["campus_user", "instructional_coach", "observer"].includes(role.role);

/// Roles in order as People lists them, each caseload's together where its first role was (the
/// app's RoleListing): `{ first, roles, isCaseload }`.
export function roleListings(roles) {
  const listings = [];
  for (const role of roles) {
    const same = isCaseload(role) && listings.find((l) => l.isCaseload && l.first.role === role.role && !!l.first.pending === !!role.pending
      && l.first.district_id === role.district_id);
    if (same) same.roles.push(role); else listings.push({ first: role, roles: [role], isCaseload: isCaseload(role) });
  }
  return listings;
}

export const sortRoles = (a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role) || placeOf(a).localeCompare(placeOf(b));

// MARK: Reading files

/// Rows of cells from CSV text (quoted fields, doubled quotes, line breaks inside quotes).
export function csvRows(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const source = text.replace(/^﻿/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && source[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/// The files in a ZIP archive (an .xlsx), by name, read on demand.
async function zipEntries(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("This file isn't a spreadsheet the website can read.");
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const entries = new Map();
  const decoder = new TextDecoder();
  for (let n = 0; n < count && view.getUint32(p, true) === 0x02014b50; n++) {
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLength = view.getUint16(p + 28, true);
    const extra = view.getUint16(p + 30, true);
    const comment = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLength));
    entries.set(name, async () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.slice(start, start + size);
      if (method === 0) return decoder.decode(data);
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Response(stream).text();
    });
    p += 46 + nameLength + extra + comment;
  }
  return entries;
}

/// Each sheet's rows from an Excel workbook, in order.
async function xlsxSheets(buffer) {
  const entries = await zipEntries(buffer);
  const parse = (text) => new DOMParser().parseFromString(text, "application/xml");
  const shared = entries.has("xl/sharedStrings.xml")
    ? [...parse(await entries.get("xl/sharedStrings.xml")()).getElementsByTagName("si")].map((si) => [...si.getElementsByTagName("t")].map((t) => t.textContent).join(""))
    : [];
  const sheetNames = [...entries.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  const column = (ref) => [...ref.replace(/\d+/g, "")].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
  const sheets = [];
  for (const name of sheetNames) {
    const rows = [];
    for (const rowNode of parse(await entries.get(name)()).getElementsByTagName("row")) {
      const row = [];
      for (const cellNode of rowNode.getElementsByTagName("c")) {
        const type = cellNode.getAttribute("t");
        const value = cellNode.getElementsByTagName("v")[0]?.textContent ?? "";
        const text = type === "s" ? shared[Number(value)] ?? "" : type === "inlineStr" ? [...cellNode.getElementsByTagName("t")].map((t) => t.textContent).join("") : value;
        const index = cellNode.getAttribute("r") ? column(cellNode.getAttribute("r")) : row.length;
        while (row.length < index) row.push("");
        row[index] = text;
      }
      rows.push(row);
    }
    sheets.push(rows);
  }
  return sheets;
}

/// Rows from a CSV or Excel file (the first sheet with an Email heading).
export async function fileRows(file) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const sheets = await xlsxSheets(buffer);
    return sheets.find((rows) => headerRow(rows) != null) ?? sheets[0] ?? [];
  }
  return csvRows(new TextDecoder().decode(bytes));
}

// MARK: Comparing with the district

const normalized = (text) => String(text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const fields = {
  name: ["name", "fullname", "lastfirst", "person"], lastName: ["lastname", "last"], firstName: ["firstname", "first"],
  email: ["email", "emailaddress", "workemail", "emails"], role: ["role", "roles"],
  district: ["districtid", "districtids", "district", "districtnumber", "cdn", "districtcdn"],
  campus: ["campus", "campuses", "campusid", "campusids", "campusname", "campusnames", "campusnumber", "school"],
  employeeID: ["employeeid", "employeenumber", "staffid", "employee"], teacherIDs: ["teacherids", "teacherid", "teachers", "teacheremployeeids"],
  ttess: ["ttess"], feedback_cycles: ["feedbackcycles", "feedbackcycle"], leader_board: ["leaderboard"], leader_board_numbers: ["leaderboardnumbers"],
  all_observer_profiles: ["allobserverprofiles", "observerprofiles"], teacher_growth: ["teachergrowth"], observer_calibration: ["observercalibration"],
};

function headerRow(rows) {
  const index = rows.slice(0, 10).findIndex((row) => row.some((cell) => fields.email.includes(normalized(cell))));
  return index < 0 ? null : index;
}

/// A role written as its title, its database name, or a common name for it.
export function roleFrom(text) {
  const key = normalized(text);
  const found = Object.entries(roleTitles).find(([value, title]) => normalized(title) === key || normalized(value) === key);
  if (found) return found[0];
  return { admin: "district_admin", districtadministrator: "district_admin", districtleader: "district_user", districtviewer: "district_user",
    principal: "campus_user", assistantprincipal: "campus_user", campusadmin: "campus_user", campusadministrator: "campus_user", campusleader: "campus_user",
    coach: "instructional_coach", instructionalcoaches: "instructional_coach" }[key] ?? null;
}

/// Several values in one cell: semicolons or line breaks, or commas between numbers.
export function split(text) {
  const parts = String(text ?? "").split(/[;|\n\r]/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 1 && parts[0].includes(",")) {
    const commas = parts[0].split(",").map((s) => s.trim()).filter(Boolean);
    if (commas.every((s) => /^\d+$/.test(s))) return commas;
  }
  return parts;
}

/// A switch cell: true, false, null (role default), or undefined (leave as is).
export function switchCell(text) {
  const value = String(text ?? "").trim().toLowerCase();
  if (["yes", "y", "true", "on", "1", "x"].includes(value)) return true;
  if (["no", "n", "false", "off", "0"].includes(value)) return false;
  if (["default", "role default"].includes(value)) return null;
  return undefined;
}

/// The app's CampusMatcher.comparable: lowercased, punctuation out, abbreviations spelled out.
export function comparable(name) {
  const spelled = { hs: ["high"], el: ["elementary"], elem: ["elementary"], es: ["elementary"], int: ["intermediate"], inter: ["intermediate"],
    ms: ["middle"], jh: ["junior", "high"], jr: ["junior"], pri: ["primary"], prim: ["primary"], acad: ["academy"], ctr: ["center"],
    alter: ["alternative"], alt: ["alternative"], sch: [] };
  const dropped = new Set(["school", "campus", "the"]);
  const words = String(name).toLowerCase().replaceAll("&", " and ").replace(/[^\p{L}\p{N}]/gu, " ").split(" ").filter(Boolean);
  const joined = [];
  for (let i = 0; i < words.length; i++) {
    if (i + 1 < words.length && words[i].length === 1 && ["hs", "jh", "ms"].includes(words[i] + words[i + 1])) { joined.push(words[i] + words[i + 1]); i++; continue; }
    joined.push(words[i]);
  }
  return joined.flatMap((w) => spelled[w] ?? [w]).filter((w) => !dropped.has(w)).join(" ");
}

export function campusResolver(campuses, campusMatches) {
  const byNumber = new Map(), byName = new Map(), byComparable = new Map(), ambiguous = new Set();
  for (const campus of campuses) {
    if (campus.tea_number) byNumber.set(campus.tea_number, campus);
    byName.set(campus.name.toLowerCase(), campus);
    const key = comparable(campus.name);
    if (byComparable.has(key)) ambiguous.add(key); else byComparable.set(key, campus);
  }
  for (const key of ambiguous) byComparable.delete(key);
  return (written) => {
    const digits = written.replace(/\D/g, "");
    if (digits.length === 9 && digits.length === written.replace(/\s/g, "").length) return byNumber.get(digits) ?? null;
    if (byName.has(written.toLowerCase())) return byName.get(written.toLowerCase());
    const matched = campusMatches?.[written.toLowerCase().split(/\s+/).join(" ")];
    if (matched) return byNumber.get(matched) ?? null;
    return byComparable.get(comparable(written)) ?? null;
  };
}

/// A group of campuses written in the Campus column (the app's CampusGroup): "all", a Grade Band
/// ("All Elementary", "All Middle Schools"), or null when it isn't one.
export function campusGroup(text) {
  const words = String(text ?? "").toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  if (words.shift() !== "all") return null;
  if (["school", "schools", "campus", "campuses"].includes(words.at(-1))) words.pop();
  return { "": "all", elementary: "Elementary School", elementaries: "Elementary School", intermediate: "Intermediate School",
    intermediates: "Intermediate School", middle: "Middle School", "junior high": "Junior High School", "jr high": "Junior High School",
    high: "High School" }[words.join(" ")] ?? null;
}

const keyOf = (email, role, campusID, employeeID) => `${email}|${role}|${campusID ?? ""}|${employeeID ?? ""}`;

/// What saving the rows would do for the district (the app's UserListFile.preview). `bandOf` gives a
/// campus's Grade Band, for groups like All Elementary.
export function previewUserList(rows, { district, campuses, campusMatches, members, bandOf }) {
  const preview = { entries: [], newPeople: [], newRoles: [], switchChanges: [], unchanged: 0, problems: [], notInFile: [] };
  const header = headerRow(rows);
  if (header == null) {
    preview.problems.push({ row: 1, text: "No Email column. The first rows need headings like Name, Email, Role, and Campus." });
    return preview;
  }
  const columns = {};
  rows[header].forEach((heading, index) => {
    const key = normalized(heading);
    const field = Object.keys(fields).find((f) => fields[f].includes(key));
    if (field && columns[field] == null) columns[field] = index;
  });
  if (columns.role == null) {
    preview.problems.push({ row: header + 1, text: "No Role column." });
    return preview;
  }
  const resolve = campusResolver(campuses, campusMatches);
  const memberNames = new Map(members.map((m) => [m.email, m.name]));
  const byKey = new Map();
  rows.slice(header + 1).forEach((row, offset) => {
    const line = header + offset + 2;
    const cell = (field) => (columns[field] == null ? "" : String(row[columns[field]] ?? "").trim());
    if (row.every((c) => !String(c ?? "").trim())) return;
    const problem = (text) => preview.problems.push({ row: line, text });
    const email = cell("email").toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return problem(email ? `${email} isn't an email address.` : "No email.");
    let name = cell("name");
    if (!name && cell("lastName")) name = [cell("lastName"), cell("firstName")].filter(Boolean).join(", ");
    if (!name) name = memberNames.get(email) ?? "";
    if (!name) return problem(`${email}: no name.`);
    const role = roleFrom(cell("role"));
    if (!role) return problem(`${email}: "${cell("role")}" isn't a role.`);
    if (["super_admin", "regional_user"].includes(role)) return problem(`${email}: ${roleTitles[role]}s are set up by a super admin.`);
    const districtCell = cell("district").replace(/\D/g, "");
    if (districtCell && districtCell !== district.tea_number) return problem(`${email}: for district ${districtCell}, not this one.`);
    const campusIDs = [], unknown = [], emptyGroups = [];
    let wholeDistrict = false;
    for (const written of split(cell("campus"))) {
      // A campus really named like a group is the campus.
      const group = campuses.some((c) => c.name.toLowerCase() === written.toLowerCase()) ? null : campusGroup(written);
      if (group) {
        if (role === "teacher") { unknown.push(written); continue; }
        if (group === "all") { wholeDistrict = true; continue; }
        const members = campuses.filter((c) => c.included && bandOf(c) === group);
        if (!members.length) emptyGroups.push(written);
        campusIDs.push(...members.map((c) => c.id));
        continue;
      }
      const campus = resolve(written);
      if (campus) campusIDs.push(campus.id); else unknown.push(written);
    }
    if (unknown.length) return problem(`${email}: campus not found: ${unknown.join("; ")}.`);
    if (emptyGroups.length) return problem(`${email}: no campuses in ${emptyGroups.join("; ")}. Set Campus Grade Bands in Data Quality, or list the campuses.`);
    const teacherIDs = split(cell("teacherIDs").replaceAll(",", ";"));
    const employeeID = cell("employeeID");
    const base = { email, name, role, district_id: district.id };
    for (const s of applicableSwitches(role)) {
      if (columns[s.key] == null) continue;
      const value = switchCell(cell(s.key));
      if (value !== undefined) base[s.key] = value;
    }
    let entries;
    if (role === "teacher") {
      if (!employeeID) return problem(`${email}: a teacher needs their Employee ID.`);
      entries = [{ ...base, employee_id: employeeID, ...(campusIDs[0] ? { campus_id: campusIDs[0] } : {}) }];
    } else if (["campus_user", "observer", "instructional_coach"].includes(role)) {
      // All is the whole district, so it covers campuses added later too.
      entries = [...(wholeDistrict ? [] : campusIDs).map((id) => ({ ...base, campus_id: id })), ...teacherIDs.map((id) => ({ ...base, employee_id: id }))];
      if (!entries.length || wholeDistrict) entries.unshift(base);
    } else {
      entries = [base];
    }
    for (const entry of entries) byKey.set(keyOf(entry.email, entry.role, entry.campus_id, entry.employee_id), entry);
  });

  const existing = new Map(members.flatMap((m) => m.roles.map((r) => [keyOf(m.email, r.role, r.campus_id, r.employee_id), r])));
  const memberEmails = new Set(members.map((m) => m.email));
  const campusNames = new Map(campuses.map((c) => [c.id, c.name]));
  const newPeople = new Map();
  for (const [key, entry] of byKey) {
    preview.entries.push(entry);
    const place = entry.employee_id ? (entry.role === "teacher" ? `Employee ${entry.employee_id}` : `Teacher ${entry.employee_id}`)
      : campusNames.get(entry.campus_id) ?? "Whole District";
    const description = `${entry.name} · ${roleTitles[entry.role]} · ${place}`;
    if (!memberEmails.has(entry.email)) newPeople.set(entry.email, `${entry.name} · ${entry.email}`);
    const current = existing.get(key);
    if (!current) { preview.newRoles.push(description); continue; }
    const changed = applicableSwitches(entry.role).filter((s) => s.key in entry && entry[s.key] !== current[s.key]);
    if (changed.length) preview.switchChanges.push(`${description}: ${changed.map((s) => s.title).join(", ")}`);
    else preview.unchanged += 1;
  }
  preview.newPeople = [...newPeople.values()].sort((a, b) => a.localeCompare(b));
  const fileEmails = new Set(preview.entries.map((e) => e.email));
  preview.notInFile = members.filter((m) => !fileEmails.has(m.email));
  return preview;
}

/// The columns, also Export Access's.
const listHeadings = ["Name", "Email", "Role", "Campus", "Employee ID", "Teacher IDs", "T-TESS", "Feedback Cycles", "Leader Board", "Leader Board Numbers", "All Observer Profiles", "Teacher Growth", "Observer Calibration"];
export const accessHeadings = [...listHeadings, "Status", "Last Used"];
export const listRoles = ["district_admin", "district_user", "campus_user", "observer", "instructional_coach", "teacher"];

/// Export Access: everyone's roles as a user list, to edit and upload again (the app's AccessFile).
/// Campuses with the same switches share a row, as do a caseload's teachers; people waiting for an
/// email or activation come last. Regional users and super admins aren't the district's to give.
export function accessRows(members, campuses, usedText = () => "") {
  const columns = ["ttess", "feedback_cycles", "leader_board", "leader_board_numbers", "all_observer_profiles", "teacher_growth", "observer_calibration"];
  const switches = (role) => columns.map((key) => (role.pending || !applicableSwitches(role.role, isCaseload(role)).some((s) => s.key === key) ? ""
    : role[key] == null ? "Default" : role[key] ? "Yes" : "No"));
  // Two campuses with one name are written by TEA number.
  const campus = (role) => {
    const name = role.campuses?.name ?? "";
    const shared = campuses.filter((c) => c.name.toLowerCase() === name.toLowerCase()).length > 1;
    return shared ? role.campuses.tea_number ?? name : name;
  };
  const ready = [], waiting = [];
  for (const member of members) {
    const groups = [];
    for (const role of member.roles) {
      if (["super_admin", "regional_user"].includes(role.role)) continue;
      // A teacher's own role, and a whole-district role, each have a row.
      const shares = isCaseload(role) || (role.role !== "teacher" && role.campus_id);
      const same = shares && groups.find(([first]) => first.role === role.role && !!first.pending === !!role.pending && isCaseload(first) === isCaseload(role)
        && (isCaseload(role) || first.campus_id) && switches(first).join() === switches(role).join());
      if (same) same.push(role); else groups.push([role]);
    }
    for (const roles of groups) {
      const [first] = roles;
      const status = first.pending ? (member.email ? "Needs Activation" : "Waiting for Email") : member.signedIn ? "Active" : "Hasn't Signed In";
      (first.pending ? waiting : ready).push([member.name, member.email, roleTitles[first.role],
        isCaseload(first) ? "" : roles.map(campus).filter(Boolean).join("; "), first.role === "teacher" ? first.employee_id ?? "" : "",
        isCaseload(first) ? roles.map((r) => r.employee_id).sort().join("; ") : "", ...switches(first), status, usedText(member)]);
    }
  }
  return [...ready, ...waiting];
}

/// A CSV with the headings and made-up examples.
export function templateCSV() {
  const rows = [
    listHeadings,
    ["Sample, Pat", "pat.sample@example.org", "District Admin", "", "", "", "", "", "", "", "", "", ""],
    ["Example, Lee", "lee.example@example.org", "Campus User", "Sample High School", "", "", "Yes", "", "", "No", "", "", ""],
    ["Sample, Casey", "casey.sample@example.org", "Instructional Coach", "", "", "100234; 100241", "", "", "", "", "", "", ""],
    ["Teacher, Robin", "robin.teacher@example.org", "Teacher", "Sample Elementary", "100234", "", "", "", "", "", "", "", ""],
  ];
  return rows.map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join(",")).join("\r\n") + "\r\n";
}
