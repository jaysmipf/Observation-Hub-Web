// Manage › People on the website (the app's PeopleView): everyone with a role in the district,
// for its district admins and super admins, grouped by role (most access first; a person under
// each role they hold), with people made from uploads who are waiting for an email or activation.
// Add people and roles, set each role's switches, change what a role covers, merge two records
// for one person, give emails, activate, remove roles by hand, and upload a user list (CSV or
// Excel). Nothing is removed by an upload.

import { el, table, csvField, displayDate, showNote, doneNote } from "./ui.js";
import { downloadXLSX } from "./xlsxfile.js";
import { displayName, firstLast } from "./names.js";
import { roleTitles, districtRoles, roleSwitches, applicableSwitches, switchDefault, placeOf, sortRoles,
  fileRows, previewUserList, templateCSV, isCaseload, roleListings, accessRows, accessHeadings, listRoles } from "./userlist.js";
import { campusDirectory, campusBand } from "./campusdirectory.js";
import { effectiveAccess, roleAccess, pageAllowed } from "./roles.js";
import { welcomeEmail, firstObservationEmail, noteForIT } from "./welcomeemail.js";
import { canView, viewAsHistoryList } from "./viewas.js";

export const selection = "id, role, district_id, esc_region, campus_id, employee_id, ttess, feedback_cycles, leader_board_numbers, all_observer_profiles, teacher_data, leader_board, teacher_growth, observer_calibration, districts(name), campuses(name, tea_number), people!assignments_person_id_fkey(id, name, email, user_id)";
const pendingSelection = "id, role, district_id, campus_id, employee_id, campuses(name, tea_number), people!pending_roles_person_id_fkey(id, name, email, user_id)";

/// The role sections, most access first.
const sectionOrder = ["super_admin", "regional_user", "district_admin", "district_user", "campus_user", "instructional_coach", "observer", "teacher"];
const plurals = {
  super_admin: "Super Admins", regional_user: "Regional Users", district_admin: "District Admins", district_user: "District Users",
  campus_user: "Campus Users", instructional_coach: "Instructional Coaches", observer: "Observers", teacher: "Teachers",
};
const statusTitles = { waiting: "Waiting for Email", activate: "Needs Activation", ready: "Hasn't Signed In", active: "Active" };
const filters = [["everyone", "Everyone"], ["waiting", "Waiting for Email"], ["activate", "Needs Activation"], ["ready", "Hasn't Signed In"]];

/// Where someone is in getting access (the app's DistrictMember.Status).
const statusOf = (member) => (!member.email ? "waiting" : member.roles.some((r) => r.pending) ? "activate" : member.signedIn ? "active" : "ready");
/// A role row's own status: a waiting role shows what it waits for.
const rowStatus = (member, role) => (role.pending ? (member.email ? "activate" : "waiting") : statusOf(member));
const coversCampuses = (role) => ["observer", "campus_user", "instructional_coach"].includes(role.role) && !role.employee_id;
export const isEmail = (text) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text);
/// A regional user with neither a district nor a region covers all regions (0054).
const placeText = (role) => (role.role === "super_admin" ? "Every District" : role.role === "regional_user" && !role.district_id
  ? (role.esc_region != null ? `Region ${role.esc_region}` : "All Regions") : placeOf(role));
/// What a role, or a whole caseload, covers.
const listingPlace = (listing) => (listing.isCaseload ? `Caseload: ${listing.roles.length.toLocaleString()} ${listing.roles.length === 1 ? "teacher" : "teachers"}` : placeText(listing.first));
const listingTexts = (roles) => roleListings(roles).map((l) => `${roleTitles[l.first.role]} · ${listingPlace(l)}`).join("; ");
/// What a regional user covers, by name: "Sample ISD", "Region 6", "All Regions".
export const coverageOf = (role) => (role.district_id ? role.districts?.name ?? placeText(role) : placeText(role));

/// This District (or One District), All Regions, and each region by number (the app's RegionalCoverPicker).
export function regionalCoverSelect(districtTitle, value = "district") {
  const choices = [["district", districtTitle], ["all", "All Regions"], ...Array.from({ length: 20 }, (_, i) => [String(i + 1), `Region ${i + 1}`])];
  return el("select", { "aria-label": "Covers" }, choices.map(([key, title]) => el("option", { value: key, selected: key === value }, title)));
}
/// Sets the place in an entry that already has its district ("all" says so outright: a missing
/// place never opens every district).
export function applyRegionalCover(entry, value) {
  if (value === "district") return;
  delete entry.district_id;
  if (value === "all") entry.all_regions = true;
  else entry.esc_region = Number(value);
}

/// The loaded district: its campuses, members, and where each person observed.
let loaded = { districtID: null, campuses: [], members: [], observed: new Map(), lastUsed: new Map(), error: null, loading: false };
let search = "";
let filter = "everyone";

/// Every page of a query (the database answers at most 1,000 rows at a time).
export async function everyPage(query) {
  const rows = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await query().range(start, start + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

async function load(supabase, district) {
  loaded = { ...loaded, districtID: district.id, loading: true, error: null };
  try {
    // Super admins (so someone who is also one shows everything they can do), and regional users of
    // the district's region or all regions.
    const regions = `esc_region.is.null${district.esc_region != null ? `,esc_region.eq.${district.esc_region}` : ""}`;
    const wider = `role.eq.super_admin,and(role.eq.regional_user,district_id.is.null,or(${regions}))`;
    const [campuses, roles, others, pending, observed, used] = await Promise.all([
      supabase.from("campuses").select("id, name, tea_number, included").eq("district_id", district.id).order("name")
        .then(({ data, error }) => { if (error) throw error; return data ?? []; }),
      everyPage(() => supabase.from("assignments").select(selection).eq("district_id", district.id).order("id")),
      everyPage(() => supabase.from("assignments").select(selection).or(wider).order("id")),
      everyPage(() => supabase.from("pending_roles").select(pendingSelection).eq("district_id", district.id).order("id")),
      everyPage(() => supabase.rpc("observed_campuses", { p_district: district.id }).order("person_id").order("campus_id")).catch(() => []),
      // When each person last used Observation Hub (0056).
      everyPage(() => supabase.rpc("people_last_used", { p_district: district.id }).order("person_id")).catch(() => []),
    ]);
    const byPerson = new Map();
    for (const role of [...roles, ...others, ...pending.map((r) => ({ ...r, pending: true }))]) {
      const person = role.people;
      if (!person) continue;
      if (!byPerson.has(person.id)) byPerson.set(person.id, { id: person.id, name: person.name, email: person.email ?? "", signedIn: person.user_id != null, roles: [] });
      byPerson.get(person.id).roles.push(role);
    }
    const members = [...byPerson.values()]
      .map((m) => ({ ...m, roles: m.roles.sort((a, b) => (a.pending ? 1 : 0) - (b.pending ? 1 : 0) || sortRoles(a, b)) }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const observedMap = new Map();
    for (const row of observed) {
      if (!observedMap.has(row.person_id)) observedMap.set(row.person_id, new Map());
      observedMap.get(row.person_id).set(row.campus_id, row.observations);
    }
    loaded = { districtID: district.id, campuses, members, observed: observedMap,
      lastUsed: new Map(used.filter((row) => row.last_used).map((row) => [row.person_id, new Date(row.last_used)])), error: null, loading: false };
  } catch (error) {
    loaded = { ...loaded, loading: false, error: error.message };
  }
}

export async function saveEntries(supabase, entries) {
  const { data, error } = await supabase.rpc("save_user_list", { entries });
  return { result: data, error };
}

const clipboardRefused = "Your browser didn't allow copying. Allow the clipboard for this site and try again.";

/// Copies a message; false when the browser refuses.
async function copied(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/// "Sample High School (12) and Sample Elementary (3)": where someone observed, most first.
function observedText(personID) {
  const counts = loaded.observed.get(personID);
  if (!counts?.size) return null;
  const names = new Map(loaded.campuses.map((c) => [c.id, c.name]));
  const parts = [...counts].sort((a, b) => b[1] - a[1]).map(([id, n]) => `${names.get(id) ?? "Unknown Campus"} (${n.toLocaleString()})`);
  return new Intl.ListFormat(undefined, { type: "conjunction" }).format(parts);
}

export function peoplePage({ supabase, district, access, settings, data, isSuperAdmin = false, personID = null, personName = "", viewAs = null, rerender, rolesChanged = async () => {} }) {
  const page = el("div");
  if (!district) {
    page.append(el("section", { className: "card" }, el("h3", {}, "Choose a District"), el("p", { className: "muted" }, "Choose one district in the District menu to manage its people.")));
    return page;
  }
  if (!access.isAdmin) {
    page.append(el("section", { className: "card" }, el("h3", {}, "District Admins Manage People"),
      el("p", { className: "muted" }, "Only your district's admins can add or change people and roles. For help, email hello@observationhub.app.")));
    return page;
  }
  // After a change: the list again, and the signed-in person's own roles and the district's data
  // (merges and emails move who owns what).
  const reload = async () => { await load(supabase, district); await rolesChanged(); rerender(); };
  if (loaded.districtID !== district.id && !loaded.loading) {
    load(supabase, district).then(rerender);
  }
  if (loaded.loading || loaded.districtID !== district.id) {
    page.append(el("section", { className: "card" }, el("p", { className: "muted" }, "Loading people…")));
    return page;
  }
  if (loaded.error) {
    page.append(el("section", { className: "card" }, el("h3", {}, "Couldn't Load People"), el("p", { className: "muted" }, loaded.error),
      el("button", { type: "button", onClick: reload }, "Try Again")));
    return page;
  }
  const context = { supabase, district, access, campuses: loaded.campuses, members: loaded.members, settings, data, isSuperAdmin, personID, personName, viewAs, reload };
  if (reviewRequested) { reviewRequested = false; queueMicrotask(() => openReview(context)); }
  // Super admins aren't counted: they're not this district's people.
  const peopleCount = loaded.members.filter((m) => m.roles.some((r) => r.role !== "super_admin")).length;
  const searchBox = el("input", { type: "search", placeholder: "Search People", "aria-label": "Search People", value: search });
  const filterBox = el("select", { "aria-label": "Show", onChange: () => { filter = filterBox.value; fill(); } },
    filters.map(([value, title]) => el("option", { value, selected: value === filter }, title)));
  const host = el("div");
  const fill = () => {
    const query = search.trim().toLowerCase();
    // Super admins aren't a district's people: they're listed in Observation Hub Admin.
    const sections = sectionOrder.filter((role) => role !== "super_admin").map((role) => {
      const rows = loaded.members.filter((m) => filter === "everyone" || statusOf(m) === filter).flatMap((m) =>
        roleListings(m.roles.filter((r) => r.role === role)).map((l) => ({ member: m, role: l.first, place: listingPlace(l) })))
        .filter(({ member, place }) => !query || member.name.toLowerCase().includes(query) || member.email.includes(query)
          || place.toLowerCase().includes(query));
      return { role, rows };
    }).filter((s) => s.rows.length);
    host.replaceChildren(...(sections.length ? sections.map(({ role, rows }) => el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, `${plurals[role]} · ${rows.length.toLocaleString()}`)),
      table([{ title: "Name" }, { title: "Covers" }, { title: "Email" }, { title: "Status" }],
        rows.map(({ member, role: r, place }) => {
          const status = rowStatus(member, r);
          return {
            cells: [displayName(member.name), place, member.email || "–", status === "active" ? "Active" : statusTitles[status]],
            onSelect: () => openPerson(member.id, context), hint: "Opens what they get and their roles",
          };
        }), { limit: query ? null : 10 })))
      : [el("section", { className: "card" }, el("p", { className: "muted" }, loaded.members.length ? "No matching people." : "No one has a role in this district yet."))]));
  };
  searchBox.addEventListener("input", () => { search = searchBox.value; fill(); });
  fill();

  // People who need something before they can sign in.
  const waiting = loaded.members.filter((m) => statusOf(m) === "waiting");
  const activate = loaded.members.filter((m) => statusOf(m) === "activate");
  const attention = waiting.length || activate.length ? el("section", { className: "card attention" },
    el("h3", {}, "Needs Your Attention"),
    waiting.length ? el("div", { className: "setting" },
      el("p", {}, el("strong", {}, `${waiting.length.toLocaleString()} ${waiting.length === 1 ? "person is" : "people are"} waiting for an email`)),
      el("p", { className: "muted small" }, "Made from uploaded observations and rosters, so their observations are already linked to them. They can't sign in until you add their email."),
      el("div", { className: "page-actions" },
        el("button", { type: "button", className: "secondary", onClick: () => openAddEmails(waiting, context) }, "Add Emails…"),
        el("button", { type: "button", className: "secondary", onClick: () => downloadMissingEmails(waiting) }, "Download People Missing Emails…"))) : null,
    activate.length ? el("div", { className: "setting" },
      el("p", {}, el("strong", {}, `${activate.length.toLocaleString()} ${activate.length === 1 ? "person needs" : "people need"} activation`)),
      el("p", { className: "muted small" }, "Their email came from an export. Nothing opens for them until you activate them."),
      el("button", { type: "button", className: "secondary", onClick: async () => {
        if (!confirm(`Activate ${activate.length.toLocaleString()} ${activate.length === 1 ? "person" : "people"}? They can sign in with the email from the export and see what their roles allow.`)) return;
        const { error } = await supabase.rpc("activate_people", { p_district: district.id, p_people: null });
        if (error) { alert(`Couldn't activate them: ${error.message}`); return; }
        showNote(`${activate.length.toLocaleString()} ${activate.length === 1 ? "person" : "people"} activated`, { done: true });
        await reload();
      } }, "Activate All…")) : null) : null;

  page.append(
    el("div", { className: "page-actions" },
      el("button", { type: "button", className: "secondary", onClick: reload }, "Refresh"),
      el("button", { type: "button", className: "secondary", onClick: () => openRolesGuide() }, "Roles"),
      el("button", { type: "button", className: "secondary", onClick: () => openUpload(context) }, "Upload User List…"),
      el("button", { type: "button", className: "secondary", onClick: () => downloadAccess(context) }, "Export Access…"),
      el("button", { type: "button", className: "secondary", onClick: () => openReview(context) }, "Review Access…"),
      el("button", { type: "button", className: "secondary", title: "Copies a message asking your IT staff to let sign-in codes through", onClick: async () => {
        if (await copied(noteForIT({ sender: personName }))) showNote("Note for IT copied", { done: true }); else alert(clipboardRefused);
      } }, "Copy Note for IT"),
      el("button", { type: "button", className: "secondary", onClick: () => openViewAsHistory(context) }, "View As History…"),
      el("button", { type: "button", onClick: () => openRoleEditor(context, null) }, "+ Add Person")),
    attention,
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, `${district.name} · ${peopleCount.toLocaleString()} ${peopleCount === 1 ? "person" : "people"}`),
        el("span", { className: "spacer" }), filterBox, searchBox),
      el("p", { className: "muted" }, "People are listed under each role they hold, most access first. Each person sees only what their roles allow; open a person to see everything they get. Roles are never removed automatically.")),
    host);
  return page;
}

// MARK: View As

/// Who viewed this district as whom, and when (0059), for its admins.
async function openViewAsHistory(context) {
  const host = el("div", {}, el("p", { className: "muted" }, "Loading…"));
  const { close } = dialog("View As History",
    el("p", { className: "muted small" }, "Every time an admin has viewed this district as someone else."), host,
    el("div", { className: "dialog-buttons" }, el("button", { type: "button", onClick: () => close() }, "Done")));
  const { data, error } = await context.supabase.rpc("view_as_history", { p_district: context.district.id });
  host.replaceChildren(error ? el("p", { className: "muted" }, `Couldn't load the history: ${error.message}`) : viewAsHistoryList(data ?? []));
}

/// On a person's window: View As, unless it's you or an admin.
function viewAsPart(member, context, status, close) {
  if (!context.viewAs || !canView(member, context.personID)) return null;
  const button = el("button", { type: "button", className: "secondary", onClick: async () => {
    button.disabled = true;
    status.textContent = "Opening…";
    const error = await context.viewAs(member);
    if (error) { status.textContent = `Couldn't view as them: ${error.message}`; button.disabled = false; return; }
    close();
  } }, `View As ${firstLast(member.name)}`);
  return el("div", {}, button, el("p", { className: "muted small" },
    `Shows Observation Hub ${member.roles.every((r) => r.pending) ? "as they'll see it once they have access" : "the way they see it"}: only their pages and data. You can't change anything while viewing, and each time is listed in View As History.`));
}

// MARK: Export Access and Review Access

/// Opens Review Access when People next draws (after Start a New School Year).
let reviewRequested = false;
export function requestAccessReview() { reviewRequested = true; }

const usedText = (member) => { const used = loaded.lastUsed.get(member.id); return used ? displayDate(used) : ""; };

/// Everyone's roles as an Excel user list, to edit and upload again.
function downloadAccess(context) {
  const today = new Date();
  const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  downloadXLSX(`Access - ${context.district.name} - ${day}`, {
    name: "User List", rows: [accessHeadings, ...accessRows(context.members, context.campuses, usedText)],
    widths: [24, 34, 22, 40, 14, 24, 10, 16, 14, 20, 20, 16, 20, 20, 16], textColumns: [4, 5],
    validations: [{ range: "C2:C2000", choices: listRoles.map((r) => roleTitles[r]) }, { range: "G2:M2000", choices: ["Yes", "No", "Default"] }],
  });
}

/// Review Access for a New School Year (the app's ReviewAccessSheet): everyone with access, checked,
/// with their roles and when they last used Observation Hub. Unchecking someone and confirming takes
/// away every role they have here; their observations and notes stay.
function openReview(context) {
  const districtRolesOf = (m) => m.roles.filter((r) => !r.pending && !["super_admin", "regional_user"].includes(r.role));
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 6);
  const people = context.members.filter((m) => districtRolesOf(m).length).map((m) => {
    const roles = districtRolesOf(m);
    const used = loaded.lastUsed.get(m.id);
    return { member: m, isMe: m.id === context.personID, top: sectionOrder.find((r) => roles.some((x) => x.role === r)),
      roles: listingTexts(roles), notLately: !used || used < cutoff,
      used: used ? `Last used ${displayDate(used)}` : m.signedIn ? "Has signed in" : "Hasn't signed in" };
  });
  const leaving = new Set();
  let saved = false, close = () => {};
  const host = el("div", { className: "add-emails" });
  const status = el("p", { className: "muted", role: "status" });
  const searchBox = el("input", { type: "search", placeholder: "Search People", "aria-label": "Search People" });
  const show = el("select", { "aria-label": "Show" }, [["everyone", "Everyone"], ["notLately", "Not Used in 6 Months"], ["leaving", "Losing Access"]]
    .map(([value, title]) => el("option", { value }, title)));
  const many = el("button", { type: "button", className: "link" });
  const removeButton = el("button", { type: "button", className: "secondary destructive", onClick: async () => {
    const count = `${leaving.size.toLocaleString()} ${leaving.size === 1 ? "person" : "people"}`;
    if (!confirm(`Remove access for ${count}? They lose every role they have in this district right away. Their observations, feedback, and notes stay.${saved ? "" : " You haven't saved the access file, which is how to bring someone back."}`)) return;
    removeButton.disabled = true;
    status.textContent = "Removing…";
    const { error } = await context.supabase.rpc("remove_district_access", { p_district: context.district.id, p_people: [...leaving] });
    if (error) { status.textContent = `Couldn't remove access: ${error.message}`; removeButton.disabled = false; return; }
    close();
    showNote(`Access removed for ${count}`, { done: true });
    await context.reload();
  } });
  const shown = () => {
    const query = searchBox.value.trim().toLowerCase();
    return people.filter((p) => (show.value === "everyone" || (show.value === "notLately" ? p.notLately : leaving.has(p.member.id)))
      && (!query || p.member.name.toLowerCase().includes(query) || p.member.email.includes(query) || p.roles.toLowerCase().includes(query)));
  };
  const count = () => {
    removeButton.textContent = leaving.size ? `Remove Access for ${leaving.size.toLocaleString()}…` : "Remove Access…";
    removeButton.disabled = !leaving.size;
    const ids = shown().filter((p) => !p.isMe).map((p) => p.member.id);
    many.hidden = !ids.length || (show.value === "everyone" && !searchBox.value.trim());
    const all = ids.every((id) => leaving.has(id));
    many.textContent = `${all ? "Check" : "Uncheck"} These ${ids.length.toLocaleString()}`;
    many.onclick = () => { for (const id of ids) if (all) leaving.delete(id); else leaving.add(id); fill(); };
  };
  const fill = () => {
    const rows = shown();
    host.replaceChildren(...sectionOrder.flatMap((role) => {
      const list = rows.filter((p) => p.top === role);
      return list.length ? [el("h4", {}, `${plurals[role]} · ${list.length.toLocaleString()}`), ...list.map((p) => el("label", { className: "check person-check" },
        el("input", { type: "checkbox", checked: !leaving.has(p.member.id), disabled: p.isMe, onChange: (e) => {
          if (e.target.checked) leaving.delete(p.member.id); else leaving.add(p.member.id);
          count();
        } }),
        el("span", {}, `${displayName(p.member.name)}${p.isMe ? " (You)" : ""}`, el("span", { className: "muted small" }, `${p.roles} · ${p.used}`))))] : [];
    }), ...(rows.length ? [] : [el("p", { className: "muted" }, "No matching people.")]));
    count();
  };
  searchBox.addEventListener("input", fill);
  show.addEventListener("change", fill);
  fill();
  ({ close } = dialog("Review Access for a New School Year",
    el("p", {}, "Everyone checked keeps their access. Uncheck the people who should lose it, then choose Remove Access. Their observations, feedback, and notes stay."),
    el("p", { className: "muted small" }, "Save the access file first: it lists everyone's roles as they are now. To bring someone back, upload it (or just their rows) with Upload User List…."),
    el("div", { className: "page-actions" }, el("button", { type: "button", className: "secondary", onClick: () => { downloadAccess(context); saved = true; } }, "Save the Access File…"),
      show, searchBox, many),
    host, status,
    el("div", { className: "dialog-buttons" }, el("button", { type: "button", className: "secondary", onClick: () => close() }, "Cancel"), removeButton)));
}

// MARK: Caseloads

/// A searchable checklist of the district's teachers: `{ node, chosen }`.
function teacherChecklist(context, start = []) {
  const teachers = knownTeachers(context.data);
  const known = new Set(teachers.map((t) => t.employeeID));
  const chosen = new Set(start);
  // Already in the caseload, or typed in, but not in the district's data.
  const others = [...chosen].filter((id) => !known.has(id)).sort();
  const searchBox = el("input", { type: "search", placeholder: "Name, campus, or employee ID", "aria-label": "Search Teachers" });
  const only = el("input", { type: "checkbox" });
  const total = el("strong", {});
  const many = el("button", { type: "button", className: "link" });
  const host = el("div", { className: "add-emails" });
  const typed = el("input", { type: "text", placeholder: "Employee ID", "aria-label": "Employee ID" });
  const fill = () => {
    const query = searchBox.value.trim().toLowerCase();
    const rows = [...others.map((id) => ({ employeeID: id, name: id, campus: "" })), ...teachers]
      .filter((t) => (!only.checked || chosen.has(t.employeeID)) && (!query || `${t.name} ${displayName(t.name)} ${t.campus} ${t.employeeID}`.toLowerCase().includes(query)));
    const count = () => { total.textContent = `${chosen.size.toLocaleString()} ${chosen.size === 1 ? "teacher" : "teachers"} chosen`; };
    host.replaceChildren(...(rows.length ? rows.map((t) => el("label", { className: "check person-check" },
      el("input", { type: "checkbox", checked: chosen.has(t.employeeID), onChange: (e) => { if (e.target.checked) chosen.add(t.employeeID); else chosen.delete(t.employeeID); count(); } }),
      el("span", {}, displayName(t.name), el("span", { className: "muted small" }, t.campus ? `${t.campus} · ${t.employeeID}` : `Employee ${t.employeeID}`))))
      : [el("p", { className: "muted" }, teachers.length ? "No matching teachers." : "Teachers appear here once your district's roster or observations are in Observation Hub.")]));
    count();
    const all = rows.length > 0 && rows.every((t) => chosen.has(t.employeeID));
    many.hidden = !query || !rows.length;
    many.textContent = `${all ? "Clear" : "Choose"} These ${rows.length.toLocaleString()}`;
    many.onclick = () => { for (const t of rows) if (all) chosen.delete(t.employeeID); else chosen.add(t.employeeID); fill(); };
  };
  searchBox.addEventListener("input", fill);
  only.addEventListener("change", fill);
  fill();
  const add = () => {
    const id = typed.value.trim();
    if (!id) return;
    if (!known.has(id) && !others.includes(id)) others.unshift(id);
    chosen.add(id);
    typed.value = "";
    fill();
  };
  return { chosen, node: el("div", {},
    el("div", { className: "page-actions" }, searchBox, el("label", { className: "check" }, only, "Show Only Chosen"), many, el("span", { className: "spacer" }), total),
    host,
    el("div", { className: "page-actions" }, typed, el("button", { type: "button", className: "secondary", onClick: add }, "Add"),
      el("span", { className: "muted small" }, "For a teacher who isn't in the district's data yet."))) };
}

/// Edit Caseload: these teachers and no others.
function openCaseload(member, listing, context) {
  const { chosen, node } = teacherChecklist(context, listing.roles.map((r) => r.employee_id));
  const status = el("p", { className: "muted", role: "status" });
  const { close } = dialog(`${roleTitles[listing.first.role]} Caseload · ${displayName(member.name)}`, node, status,
    el("div", { className: "dialog-buttons" },
      el("button", { type: "button", className: "secondary", onClick: () => close() }, "Cancel"),
      el("button", { type: "button", onClick: async () => {
        if (!chosen.size) { status.textContent = "Choose at least one teacher."; return; }
        status.textContent = "Saving…";
        const { error } = await context.supabase.rpc("save_caseload", { p_role: listing.first.id, p_teachers: [...chosen] });
        if (error) { status.textContent = `Couldn't save: ${error.message}`; return; }
        close();
        doneNote("Caseload", firstLast(member.name), "saved");
        await context.reload();
      } }, "Save")));
}

/// Removes a role, or a whole caseload (a hundred at a time, so the address isn't too long).
async function removeRoles(context, listing) {
  const ids = listing.roles.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await context.supabase.from(listing.first.pending ? "pending_roles" : "assignments").delete().in("id", ids.slice(i, i + 100));
    if (error) return error;
  }
  return null;
}

// MARK: Dialogs

export function dialog(title, ...content) {
  const node = el("dialog", { className: "observation-sheet" }, el("h3", {}, title), ...content);
  const close = () => { node.close(); node.remove(); };
  node.addEventListener("cancel", close);
  document.body.append(node);
  node.showModal();
  return { node, close };
}

/// `differs`: a caseload whose teachers were given different settings (from an uploaded list).
export function switchSelect(value, role, key, onChange, differs = false) {
  const label = (on) => (on ? "On" : "Off");
  const select = el("select", { "aria-label": roleSwitches.find((s) => s.key === key).title, onChange: () => select.value !== "differs" && onChange(select.value === "default" ? null : select.value === "on") },
    differs ? el("option", { value: "differs", selected: true }, "Differs by Teacher") : null,
    el("option", { value: "default", selected: value == null && !differs }, `Role Default (${label(switchDefault(key, role))})`),
    el("option", { value: "on", selected: value === true && !differs }, "On"),
    el("option", { value: "off", selected: value === false && !differs }, "Off"));
  return select;
}

/// One person: what they get (Effective Access), their email or activation, Observed At, each
/// role with its switches, waiting roles, Change Covers, Add Role, Same Person As, and removing.
function openPerson(personID, context) {
  const member = loaded.members.find((m) => m.id === personID);
  if (!member) return;
  const status = el("p", { className: "muted", role: "status" });
  let close = () => {};
  /// `note`: shows what worked, once it has.
  const run = async (work, note) => {
    status.textContent = "Saving…";
    const error = await work();
    if (error) { status.textContent = `Couldn't save: ${error.message}`; return; }
    close();
    note?.();
    await context.reload();
  };
  const active = member.roles.filter((r) => !r.pending);
  const pending = member.roles.filter((r) => r.pending);
  const personStatus = statusOf(member);

  const access = active.length
    ? el("dl", { className: "effective-access" }, effectiveAccess(active).flatMap((line) => [
      el("dt", {}, line.title),
      el("dd", {}, line.value,
        line.source ? el("span", { className: "muted small" }, ` · From ${line.source}`) : null,
        line.note ? el("div", { className: "muted small" }, `ⓘ ${line.note}`) : null)]))
    : el("p", { className: "muted" }, member.email ? "Nothing yet. Their roles start when you activate them." : "Nothing yet. Their roles start when they have an email.");

  // For someone who can sign in but hasn't: a message to paste into the admin's own email program.
  const copyButton = (title, what, message) => {
    const button = el("button", { type: "button", className: "secondary", onClick: async () => {
      if (!await copied(message())) { status.textContent = clipboardRefused; return; }
      button.textContent = "Copied";
      setTimeout(() => { button.textContent = title; }, 2000);
      status.textContent = `${what} for ${firstLast(member.name)} copied`;
    } }, title);
    return button;
  };
  const copyWelcome = copyButton("Copy Welcome Email", "Welcome email", () => welcomeEmail({ name: member.name, email: member.email,
    roles: active.map((r) => r.role), sender: context.personName, enters: context.access.entersObservations !== false, cycles: context.access.usesCycles !== false }));
  // For an observer who has signed in but hasn't submitted an observation, where they're entered here.
  const needsFirst = personStatus === "active" && context.access.entersObservations !== false && active.some((r) => r.role === "observer")
    && !context.data.observations.some((o) => o.entry && String(o.ownerID ?? "").toLowerCase() === member.id.toLowerCase());
  const copyFirst = copyButton("Copy First Observation Email", "First observation email",
    () => firstObservationEmail({ name: member.name, sender: context.personName, makesCycles: context.access.makesCycles !== false }));
  const emailInput = el("input", { type: "email", autocomplete: "off", placeholder: "name@district.org" });
  const observed = observedText(member.id);
  const emailPart = member.email
    ? el("div", {},
      el("p", { className: "muted" }, `${member.email} · ${usedText(member) ? `Last used ${usedText(member)}` : member.signedIn ? "Has signed in" : "Hasn't signed in yet"}`),
      personStatus === "ready" ? el("div", {}, copyWelcome,
        el("p", { className: "muted small" }, "Copies a message with their sign-in steps, to paste into your own email program.")) : null,
      needsFirst ? el("div", {}, copyFirst,
        el("p", { className: "muted small" }, "They've signed in but haven't submitted an observation. Copies a message with the steps, to paste into your own email program.")) : null,
      personStatus === "activate" ? el("div", {},
        el("p", { className: "muted small" }, "This email came from an export. Nothing opens for them until you activate them."),
        el("button", { type: "button", onClick: () => run(async () => (await context.supabase.rpc("activate_people", { p_district: context.district.id, p_people: [member.id] })).error, () => showNote(`${firstLast(member.name)} activated`, { done: true })) },
          `Activate ${displayName(member.name)}`)) : null)
    : el("div", {},
      el("label", { className: "entry-field" }, el("span", {}, "Work Email"), emailInput),
      el("p", { className: "muted small" }, "Made from an upload; their observations are already linked to them. Adding their email lets them sign in and starts their roles. If another district already has this email, they become that person."),
      el("button", { type: "button", onClick: () => {
        const email = emailInput.value.trim().toLowerCase();
        if (!isEmail(email)) { status.textContent = "Enter their work email."; return; }
        run(async () => (await context.supabase.rpc("merge_into_email", { p_person: member.id, p_email: email })).error,
          () => doneNote("Email", firstLast(member.name), "saved"));
      } }, "Save Email"));

  const teacherNames = new Map(knownTeachers(context.data).map((t) => [t.employeeID, t.name]));
  const caseloadNames = (listing) => {
    const names = listing.roles.map((r) => (teacherNames.has(r.employee_id) ? displayName(teacherNames.get(r.employee_id)) : r.employee_id))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return names.length > 12 ? `${names.slice(0, 10).join("; ")}; and ${names.length - 10} more` : names.join("; ");
  };
  const roleCard = (listing) => {
    const role = listing.first;
    const place = listingPlace(listing);
    // Regional users are the super admins' to change; the district's admins see them.
    const locked = !context.isSuperAdmin && ["super_admin", "regional_user"].includes(role.role);
    const switches = role.pending ? [] : locked ? applicableSwitches(role.role).map((s) => el("p", {}, `${s.title}: ${(role[s.key] ?? switchDefault(s.key, role.role)) ? "On" : "Off"}`)) : applicableSwitches(role.role, listing.isCaseload).map((s) => el("label", { className: "entry-field" },
      el("span", { title: s.explanation }, s.title),
      switchSelect(role[s.key], role.role, s.key, async (value) => {
        status.textContent = "Saving…";
        const entries = listing.roles.map((role) => ({ email: member.email, name: member.name, role: role.role,
          ...(role.district_id ? { district_id: role.district_id } : role.esc_region != null ? { esc_region: role.esc_region } : { all_regions: true }),
          ...(role.campus_id ? { campus_id: role.campus_id } : {}), ...(role.employee_id ? { employee_id: role.employee_id } : {}), [s.key]: value }));
        const { error } = await saveEntries(context.supabase, entries);
        status.textContent = error ? `Couldn't save: ${error.message}` : "Saved";
        if (!error) for (const r of listing.roles) r[s.key] = value;
      }, listing.roles.some((r) => (r[s.key] ?? null) !== (role[s.key] ?? null)))));
    return el("section", { className: "role-card" },
      el("h4", {}, `${roleTitles[role.role]} · ${place}${role.pending ? " (Waiting)" : ""}`),
      role.pending ? el("p", { className: "muted small" }, member.email
        ? "Starts when you activate them, with the role's default switches."
        : "Starts when they have an email, with the role's default switches.") : null,
      listing.isCaseload ? el("p", {}, el("strong", {}, "Teachers: "), caseloadNames(listing)) : null,
      switches.length ? el("div", { className: "entry-grid" }, switches) : null,
      listing.isCaseload && !role.pending ? el("button", { type: "button", className: "link", onClick: () => { close(); openCaseload(member, listing, context); } }, "Edit Caseload…") : null,
      coversCampuses(role) ? el("button", { type: "button", className: "link", onClick: () => { close(); openCovers(member, role, context); } }, "Change Covers…") : null,
      locked ? el("p", { className: "muted small" }, "Only Observation Hub's super admins change this role.") : null,
      role.role === "super_admin" || locked ? null : el("button", { type: "button", className: "link destructive", onClick: async () => {
        if (!confirm(role.pending
          ? `Remove ${displayName(member.name)}'s waiting ${roleTitles[role.role]} role (${place})?`
          : `Remove ${displayName(member.name)}'s ${roleTitles[role.role]} role (${place})? They lose what it gave them.`)) return;
        run(() => removeRoles(context, listing), () => doneNote(`${roleTitles[role.role]} role`, firstLast(member.name), "removed"));
      } }, "Remove This Role…"));
  };

  ({ close } = dialog(displayName(member.name),
    el("h4", {}, "Effective Access"), access,
    el("p", { className: "muted small" }, "Everything their roles give together. The role that gives more access wins, each switch within its own role's campus or teachers."),
    viewAsPart(member, context, status, () => close()),
    observed ? el("p", {}, el("strong", {}, "Observed At: "), observed) : null,
    emailPart,
    ...roleListings(active).map(roleCard), ...roleListings(pending).map(roleCard), status,
    el("div", { className: "dialog-buttons" },
      member.email ? el("button", { type: "button", className: "secondary", onClick: () => { close(); openRoleEditor(context, member); } }, "Add Role…") : null,
      el("button", { type: "button", className: "secondary", onClick: () => { close(); openSamePerson(member, context); } }, "Same Person As…"),
      member.email ? null : el("button", { type: "button", className: "secondary destructive", onClick: async () => {
        if (!confirm(`Remove ${displayName(member.name)}? Their observations stay but aren't linked to anyone, and later uploads with this name won't add them again.`)) return;
        run(async () => (await context.supabase.from("people").delete().eq("id", member.id)).error);
      } }, "Remove Person…"),
      el("button", { type: "button", onClick: async () => { close(); await context.reload(); } }, "Done"))));
}

/// Change Covers: the whole district, or chosen campuses (with a shortcut to where they
/// observed). Every role of that kind the person has (active, or waiting) changes together.
function openCovers(member, role, context) {
  const roles = [role, ...member.roles.filter((r) => r.id !== role.id && r.role === role.role && !!r.pending === !!role.pending && coversCampuses(r))];
  const whole = el("select", {}, el("option", { value: "whole", selected: roles.some((r) => !r.campus_id) }, "Whole District"),
    el("option", { value: "campuses", selected: !roles.some((r) => !r.campus_id) }, "Chosen Campuses"));
  const chosen = new Set(roles.map((r) => r.campus_id).filter(Boolean));
  const boxes = context.campuses.map((c) => el("label", { className: "check" },
    el("input", { type: "checkbox", checked: chosen.has(c.id), onChange: (e) => { if (e.target.checked) chosen.add(c.id); else chosen.delete(c.id); } }), c.name));
  const list = el("div", { className: "campus-list" }, boxes);
  const observedIDs = [...(loaded.observed.get(member.id) ?? new Map()).keys()];
  const shortcut = observedIDs.length ? el("button", { type: "button", className: "link", onClick: () => {
    chosen.clear();
    observedIDs.forEach((id) => chosen.add(id));
    boxes.forEach((box, index) => { box.querySelector("input").checked = chosen.has(context.campuses[index].id); });
  } }, "Choose the Campuses They Observed At") : null;
  const campusPart = el("div", {}, shortcut, list);
  const refresh = () => { campusPart.hidden = whole.value === "whole"; };
  whole.addEventListener("change", refresh);
  refresh();
  const status = el("p", { className: "muted", role: "status" });
  const observed = observedText(member.id);
  const { close } = dialog(`${roleTitles[role.role]} Covers · ${displayName(member.name)}`,
    el("label", { className: "entry-field" }, el("span", {}, "Covers"), whole),
    observed ? el("p", {}, el("strong", {}, "Observed At: "), observed) : null,
    el("p", { className: "muted small" }, role.role === "observer"
      ? "Where they can enter observations. They see only their own observations either way."
      : "Which campuses' teachers and pages this role sees."),
    campusPart, status,
    el("div", { className: "dialog-buttons" },
      el("button", { type: "button", className: "secondary", onClick: () => close() }, "Cancel"),
      el("button", { type: "button", onClick: async () => {
        const campuses = whole.value === "whole" ? [] : [...chosen];
        if (whole.value !== "whole" && !campuses.length) { status.textContent = "Choose at least one campus."; return; }
        status.textContent = "Saving…";
        const { error } = await context.supabase.rpc("change_role_covers", { p_role: roles[0].id, p_campuses: campuses });
        if (error) { status.textContent = `Couldn't save: ${error.message}`; return; }
        // The person's other roles of this kind that aren't in the new set go.
        for (const other of roles.slice(1)) {
          const kept = campuses.length ? campuses.includes(other.campus_id) : !other.campus_id;
          if (kept) continue;
          const { error: removeError } = await context.supabase.from(other.pending ? "pending_roles" : "assignments").delete().eq("id", other.id);
          if (removeError) { status.textContent = `Couldn't save: ${removeError.message}`; return; }
        }
        close();
        doneNote("Roles", firstLast(member.name), "saved");
        await context.reload();
      } }, "Save")));
}

/// Same Person As: choose the other record this person is; everything moves to one record (the
/// one with an email is kept).
function openSamePerson(member, context) {
  const others = context.members.filter((m) => m.id !== member.id && !(member.email && m.email));
  const search = el("input", { type: "search", placeholder: "Search People", "aria-label": "Search People" });
  const host = el("div");
  const status = el("p", { className: "muted", role: "status" });
  let close = () => {};
  const fill = () => {
    const query = search.value.trim().toLowerCase();
    const shown = others.filter((m) => !query || m.name.toLowerCase().includes(query) || m.email.includes(query));
    host.replaceChildren(shown.length
      ? table([{ title: "Name" }, { title: "Roles" }, { title: "Status" }], shown.map((m) => ({
        cells: [displayName(m.name), listingTexts(m.roles), statusTitles[statusOf(m)]],
        onSelect: async () => {
          if (!confirm(`Merge ${displayName(member.name)} and ${displayName(m.name)}? Their roles, observations, feedback cycles, and messages become one person's, and future uploads with either spelling go to them. This can't be undone.`)) return;
          status.textContent = "Merging…";
          const { error } = await context.supabase.rpc("merge_people", { p_keep: m.id, p_drop: member.id });
          if (error) { status.textContent = `Couldn't merge: ${error.message}`; return; }
          close();
          showNote(`${firstLast(member.name)} merged with ${firstLast(m.name)}`, { done: true });
          await context.reload();
        },
        hint: "Merges them",
      })), { limit: 20 })
      : el("p", { className: "muted" }, "Only someone without an email can be merged with someone who has one."));
  };
  search.addEventListener("input", fill);
  fill();
  ({ close } = dialog(`${displayName(member.name)} Is the Same Person As…`, search, host, status,
    el("div", { className: "dialog-buttons" }, el("button", { type: "button", className: "secondary", onClick: () => close() }, "Cancel"))));
}

/// Add Emails: everyone waiting for an email, each with a field.
function openAddEmails(waiting, context) {
  const inputs = new Map();
  const rows = waiting.map((m) => {
    const input = el("input", { type: "email", autocomplete: "off", placeholder: "name@district.org", "aria-label": `${displayName(m.name)}'s work email` });
    inputs.set(m.id, input);
    return el("label", { className: "entry-field" },
      el("span", {}, displayName(m.name), el("span", { className: "muted small" }, ` · ${m.roles.map((r) => `${roleTitles[r.role]} · ${placeText(r)}`).join("; ")}`)), input);
  });
  const status = el("p", { className: "muted", role: "status" });
  const { close } = dialog("Add Emails",
    el("p", { className: "muted" }, "Each person you give an email can sign in with it and a code, and sees what their roles allow. Leave a field empty to skip that person."),
    el("div", { className: "add-emails" }, rows), status,
    el("div", { className: "dialog-buttons" },
      el("button", { type: "button", className: "secondary", onClick: () => close() }, "Cancel"),
      el("button", { type: "button", onClick: async () => {
        const typed = [...inputs].map(([id, input]) => [id, input.value.trim().toLowerCase()]).filter(([, email]) => email);
        const bad = typed.filter(([, email]) => !isEmail(email));
        if (bad.length) { status.textContent = `${bad.length} ${bad.length === 1 ? "email isn't" : "emails aren't"} complete.`; return; }
        const failures = [];
        for (const [index, [id, email]] of typed.entries()) {
          status.textContent = `Saving ${index + 1} of ${typed.length}…`;
          const { error } = await context.supabase.rpc("merge_into_email", { p_person: id, p_email: email });
          if (error) failures.push(`${displayName(waiting.find((m) => m.id === id)?.name ?? "")}: ${error.message}`);
        }
        if (failures.length) { status.textContent = `Couldn't save: ${failures.join("; ")}`; return; }
        close();
        if (typed.length) showNote(`${typed.length.toLocaleString()} ${typed.length === 1 ? "email" : "emails"} saved`, { done: true });
        await context.reload();
      } }, "Save")));
}

/// A user list (CSV) of everyone waiting for an email with everything but the emails filled in,
/// for Upload User List.
function downloadMissingEmails(waiting) {
  const field = csvField;
  const rows = [["Name", "Email", "Role", "Campus", "Employee ID"],
    ...waiting.flatMap((m) => m.roles.filter((r) => r.pending).map((r) => [m.name, "", roleTitles[r.role], r.campuses?.name ?? "", r.role === "teacher" ? r.employee_id ?? "" : ""]))];
  const csv = "﻿" + rows.map((row) => row.map(field).join(",")).join("\r\n");
  const link = el("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: "People Missing Emails.csv" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/// Roles: what each role is for and sees, its switches' defaults, and the pages by role
/// (from roles.js, the rules the pages use).
const purposes = {
  super_admin: "Runs Observation Hub: sets up districts and regional users. An observer in every district.",
  regional_user: "An education service center: totals for chosen districts or a whole region, with teachers only when Teacher Data is on.",
  district_admin: "Runs the district: imports data, manages people, and changes every setting.",
  district_user: "Sees every campus's pages, read only.",
  campus_user: "A principal or campus leader: their campus's pages and teachers (or a caseload of chosen teachers), and assigns follow-up.",
  instructional_coach: "Their campus's (or their caseload's) observations and feedback cycles; takes follow-ups.",
  observer: "Enters observations at their campus (or of chosen teachers) and sees their own.",
  teacher: "Their own released observations and feedback. Never their tier or private notes.",
};

function openRolesGuide() {
  const sample = (role) => ({ role, campuses: ["campus_user", "instructional_coach", "observer"].includes(role) ? { name: "Their Campus" } : null,
    employee_id: role === "teacher" ? "ID" : null });
  const sees = (role) => effectiveAccess([sample(role)]).find((l) => l.title === "Observations")?.value ?? "None";
  const cards = sectionOrder.map((role) => el("section", { className: "role-card" },
    el("h4", {}, roleTitles[role]), el("p", {}, purposes[role]),
    el("p", { className: "muted small" }, `Sees: ${sees(role)}`),
    applicableSwitches(role).length ? el("p", { className: "muted small" },
      `Switches: ${applicableSwitches(role).map((s) => `${s.title} ${switchDefault(s.key, role) ? "On" : "Off"}`).join(", ")}`) : null));
  const pages = [["At a Glance, Trends, Look-Fors, Data Table", "trends"], ["T-TESS Pages (with the T-TESS switch)", "ttessTrends"],
    ["Leader Board, Campus Profile, Coverage", "leaderBoard"], ["Teacher Profile", "teacherProfile"], ["Observer Profile", "observerProfile"],
    ["Teacher Growth, Observer Calibration (with their switches)", "teacherGrowth"],
    ["Feedback Cycles", "feedbackCycles"], ["Observations", "myObservations"], ["Evaluations (with the T-TESS switch)", "evaluations"], ["Inbox", "inbox"], ["People", "people"]];
  const roles = ["district_admin", "district_user", "campus_user", "instructional_coach", "observer", "teacher"];
  const accessFor = (role) => roleAccess([{ role, districts: { tea_number: "000000" }, campuses: sample(role).campuses, employee_id: sample(role).employee_id }], "000000", null);
  const accesses = roles.map(accessFor);
  const grid = table([{ title: "Page" }, ...roles.map((r) => ({ title: roleTitles[r] }))],
    pages.map(([title, key]) => ({ cells: [title, ...accesses.map((a) => {
      if (!pageAllowed(key, a)) return "–";
      return key === "observerProfile" && a.seesOnlyOwnObserverProfile ? "Their Own" : "✓";
    })] })), { limit: null, csv: false });
  const { close } = dialog("Roles", ...cards,
    el("h4", {}, "Pages by Role"), grid,
    el("p", { className: "muted small" }, "Someone with several roles gets the most any of them gives, each switch within its own role's campus or teachers. A teacher never sees their own tier."),
    el("div", { className: "dialog-buttons" }, el("button", { type: "button", onClick: () => close() }, "Done")));
}

/// Adds a person with a role, or another role for someone on the list: the role, what it
/// covers (the whole district, a campus, or a caseload of chosen teachers; for regional users this district or
/// the whole region), and its switches. Teachers are chosen by name and campus.
function openRoleEditor(context, member) {
  const email = el("input", { type: "email", autocomplete: "off", placeholder: "name@district.org" });
  const name = el("input", { type: "text", placeholder: "Last, First" });
  const roleChoices = [...(context.isSuperAdmin ? ["regional_user"] : []), ...districtRoles];
  const role = el("select", {}, roleChoices.map((r) => el("option", { value: r, selected: r === "campus_user" }, roleTitles[r])));
  const covers = el("select", {});
  const regionalCovers = regionalCoverSelect("This District");
  const campus = el("select", {}, context.campuses.map((c) => el("option", { value: c.id }, c.name)));
  // Teachers in the data and on the roster, chosen by name and campus (or an ID typed in).
  const teachers = knownTeachers(context.data);
  const listID = `teachers-${Math.random().toString(36).slice(2)}`;
  const employee = el("input", { type: "text", list: listID, placeholder: "Name, campus, or employee ID" });
  const teacherList = el("datalist", { id: listID }, teachers.map((t) => el("option", { value: t.employeeID }, `${displayName(t.name)} · ${t.campus || "No Campus"}`)));
  const chosenTeacher = el("p", { className: "muted small" });
  employee.addEventListener("input", () => {
    const teacher = teachers.find((t) => t.employeeID === employee.value.trim());
    chosenTeacher.textContent = teacher ? `${displayName(teacher.name)} · ${teacher.campus || "No Campus"} · ${teacher.employeeID}` : "";
    if (teacher && role.value === "teacher") {
      if (!member && !name.value.trim()) name.value = teacher.name;
      const match = context.campuses.find((c) => c.name === teacher.campus);
      if (match) campus.value = match.id;
    }
  });
  const switchHost = el("div", { className: "entry-grid" });
  const settingsChosen = {};
  const coversField = el("label", { className: "entry-field" }, el("span", {}, "Covers"), covers);
  const regionalField = el("label", { className: "entry-field" }, el("span", {}, "Covers"), regionalCovers);
  const campusField = el("label", { className: "entry-field" }, el("span", {}, "Campus"), campus);
  const employeeField = el("label", { className: "entry-field" }, el("span", {}, "Teacher (Their Employee ID)"), employee, teacherList, chosenTeacher);
  const status = el("p", { className: "muted", role: "status" });

  // Chosen Teachers: one role for each, saved together.
  const caseload = teacherChecklist(context);
  const caseloadPart = el("div", { hidden: true }, el("h4", {}, "Teachers"), caseload.node,
    el("p", { className: "muted small" }, "They see only these teachers. Pages about whole campuses (Campus Profile, Coverage, and the Leader Board) stay closed. Observers enter observations of them."));

  function refresh() {
    const r = role.value;
    const choices = r === "teacher" || r === "regional_user" ? []
      : ["campus_user", "observer", "instructional_coach"].includes(r) ? ["district", "campus", "teacher"] : ["district"];
    const current = covers.value;
    covers.replaceChildren(...choices.map((c) => el("option", { value: c, selected: c === current || (c === "campus" && !choices.includes(current)) },
      { district: "Whole District", campus: "A Campus", teacher: "Chosen Teachers" }[c])));
    coversField.hidden = choices.length <= 1;
    regionalField.hidden = r !== "regional_user";
    campusField.hidden = !(r === "teacher" || covers.value === "campus");
    employeeField.hidden = r !== "teacher";
    const hasCaseload = !coversField.hidden && covers.value === "teacher";
    caseloadPart.hidden = !hasCaseload;
    switchHost.replaceChildren(...applicableSwitches(r, hasCaseload).map((s) => el("label", { className: "entry-field" }, el("span", { title: s.explanation }, s.title),
      switchSelect(settingsChosen[s.key], r, s.key, (value) => { settingsChosen[s.key] = value; }))));
  }
  role.addEventListener("change", refresh);
  covers.addEventListener("change", refresh);
  refresh();

  const field = (label, control) => el("label", { className: "entry-field" }, el("span", {}, label), control);
  const { close } = dialog(member ? `Add a Role for ${displayName(member.name)}` : "Add Person",
    member ? null : el("div", { className: "entry-grid" }, field("Work Email", email), field("Name (Last, First)", name)),
    member ? null : el("p", { className: "muted" }, "They sign in with this email and a code. If someone else's district already uses this email, they keep their other roles."),
    el("div", { className: "entry-grid" }, field("Role", role), coversField, regionalField, campusField, employeeField),
    caseloadPart,
    el("h4", {}, "Switches"), switchHost, status,
    el("div", { className: "dialog-buttons" },
      el("button", { type: "button", className: "secondary", onClick: () => close() }, "Cancel"),
      el("button", { type: "button", onClick: async () => {
        const entry = {
          email: (member?.email ?? email.value).trim().toLowerCase(), name: (member?.name ?? name.value).trim(),
          role: role.value, district_id: context.district.id,
        };
        if (!isEmail(entry.email)) { status.textContent = "Enter their work email."; return; }
        if (!entry.name) { status.textContent = "Enter their name as Last, First."; return; }
        const r = role.value;
        if (r === "regional_user") applyRegionalCover(entry, regionalCovers.value);
        const hasCaseload = !caseloadPart.hidden;
        if (hasCaseload && !caseload.chosen.size) { status.textContent = "Choose at least one teacher."; return; }
        if (r === "teacher") {
          if (!employee.value.trim()) { status.textContent = "Choose the teacher or enter the employee ID."; return; }
          entry.employee_id = employee.value.trim();
        }
        if ((r === "teacher" || covers.value === "campus") && campus.value) entry.campus_id = campus.value;
        for (const s of applicableSwitches(r, hasCaseload)) if (s.key in settingsChosen) entry[s.key] = settingsChosen[s.key];
        status.textContent = "Saving…";
        const { error } = await saveEntries(context.supabase,
          hasCaseload ? [...caseload.chosen].sort().map((id) => ({ ...entry, employee_id: id })) : [entry]);
        if (error) { status.textContent = `Couldn't save: ${error.message}`; return; }
        close();
        if (member) doneNote("Role", firstLast(entry.name), "added");
        else showNote(`${firstLast(entry.name)} added`, { done: true });
        await context.reload();
      } }, "Save")));
}

/// Everyone who can be observed: teachers in the data and on the roster (the app's observableTeachers).
function knownTeachers(data) {
  const byID = new Map();
  for (const o of [...(data?.observations ?? []), ...(data?.ttess ?? [])]) {
    if (o.employeeID && !byID.has(o.employeeID)) byID.set(o.employeeID, { employeeID: o.employeeID, name: o.teacher || o.employeeID, campus: o.school ?? "" });
  }
  for (const entry of data?.settings?.roster ?? []) {
    if (entry.employeeID && !byID.has(entry.employeeID)) byID.set(entry.employeeID, { employeeID: entry.employeeID, name: entry.name || entry.employeeID, campus: entry.campus ?? "" });
  }
  return [...byID.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/// Upload User List: read a CSV or Excel file, show what it would do, then save. The file is
/// compared with people's active roles; a row for someone waiting claims them and starts them.
function openUpload(context) {
  const activeMembers = context.members.filter((m) => m.email).map((m) => ({ ...m, roles: m.roles.filter((r) => !r.pending) })).filter((m) => m.roles.length);
  const input = el("input", { type: "file", accept: ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const result = el("div");
  const status = el("p", { className: "muted", role: "status" });
  let preview = null;
  const save = el("button", { type: "button", disabled: true, onClick: async () => {
    save.disabled = true;
    status.textContent = "Saving…";
    const { result: counts, error } = await saveEntries(context.supabase, preview.entries);
    if (error) { status.textContent = `Couldn't save: ${error.message}`; save.disabled = false; return; }
    status.textContent = `Saved: ${counts?.roles_added ?? 0} roles added, ${counts?.roles_updated ?? 0} updated.`;
    await context.reload();
  } }, "Save");
  const list = (title, items) => (items.length ? el("details", { open: items.length <= 10 }, el("summary", {}, `${title} (${items.length.toLocaleString()})`),
    el("ul", {}, items.map((item) => el("li", {}, item)))) : null);
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    status.textContent = "Reading…";
    try {
      const rows = await fileRows(file);
      const directory = await campusDirectory();
      preview = previewUserList(rows, {
        district: context.district, campuses: context.campuses, members: activeMembers,
        campusMatches: Object.assign({}, ...(context.settings.copies ?? []).map((c) => c.campusMatches ?? {})),
        bandOf: (campus) => campusBand(campus, context.settings, directory),
      });
    } catch (error) {
      status.textContent = `Couldn't read the file: ${error.message}`;
      return;
    }
    status.textContent = "";
    const changes = preview.newRoles.length + preview.switchChanges.length;
    // Lists with nothing in them are left out (`replaceChildren` would write a null as text).
    result.replaceChildren(...[
      el("p", {}, changes ? `${changes.toLocaleString()} ${changes === 1 ? "change" : "changes"} to save; ${preview.unchanged.toLocaleString()} unchanged.` : "Nothing to change."),
      list("New People", preview.newPeople), list("New Roles", preview.newRoles), list("Switch Changes", preview.switchChanges),
      list("Rows That Couldn't Be Read", preview.problems.map((p) => `Row ${p.row}: ${p.text}`)),
      list("Not in the File (keep their roles)", preview.notInFile.map((m) => `${displayName(m.name)} · ${m.email}`))].filter(Boolean));
    save.disabled = changes === 0;
  });
  const template = () => {
    const link = el("a", { href: URL.createObjectURL(new Blob([templateCSV()], { type: "text/csv" })), download: "User List Template.csv" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const { close } = dialog("Upload User List",
    el("p", { className: "muted" }, "A CSV or Excel file with one row per person per role: Name (Last, First), Email, Role, Campus (TEA numbers or names; separate several with semicolons; All Elementary, All Middle, All High, or All also work), Employee ID for teachers, Teacher IDs for a caseload of chosen teachers (separate several with semicolons), and Yes, No, or Default for each switch (a blank keeps what's set now)."),
    el("p", { className: "muted" }, "Saving adds and updates only: people not in the file keep their roles until you remove them. A row for someone waiting for an email gives them that email and starts their roles."),
    el("div", { className: "entry-top" }, input, el("span", { className: "spacer" }), el("button", { type: "button", className: "link", onClick: template }, "Download Template…")),
    result, status,
    el("div", { className: "dialog-buttons" }, el("button", { type: "button", className: "secondary", onClick: () => close() }, "Close"), save));
}
