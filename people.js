// Manage › People on the website (the app's PeopleView): everyone with a role in the district,
// for its district admins and super admins. Add people and roles, set each role's switches,
// remove roles by hand, and upload a user list (CSV or Excel). Nothing is removed by an upload.

import { el, table } from "./ui.js";
import { displayName } from "./names.js";
import { roleTitles, districtRoles, roleSwitches, applicableSwitches, switchDefault, placeOf, sortRoles,
  fileRows, previewUserList, templateCSV } from "./userlist.js";

const selection = "id, role, district_id, campus_id, employee_id, ttess, feedback_cycles, leader_board_numbers, all_observer_profiles, teacher_data, campuses(name, tea_number), people!assignments_person_id_fkey(id, name, email, user_id)";

/// The loaded district: its campuses and members, kept until another district is shown.
let loaded = { districtID: null, campuses: [], members: [], error: null, loading: false };
let search = "";

async function load(supabase, district) {
  loaded = { ...loaded, districtID: district.id, loading: true, error: null };
  const [campuses, roles] = await Promise.all([
    supabase.from("campuses").select("id, name, tea_number, included").eq("district_id", district.id).order("name"),
    supabase.from("assignments").select(selection).eq("district_id", district.id),
  ]);
  const error = campuses.error ?? roles.error;
  if (error) { loaded = { ...loaded, loading: false, error: error.message }; return; }
  const byPerson = new Map();
  for (const role of roles.data ?? []) {
    const person = role.people;
    if (!person) continue;
    if (!byPerson.has(person.id)) byPerson.set(person.id, { id: person.id, name: person.name, email: person.email, signedIn: person.user_id != null, roles: [] });
    byPerson.get(person.id).roles.push(role);
  }
  const members = [...byPerson.values()].map((m) => ({ ...m, roles: m.roles.sort(sortRoles) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  loaded = { districtID: district.id, campuses: campuses.data ?? [], members, error: null, loading: false };
}

async function saveEntries(supabase, entries) {
  const { data, error } = await supabase.rpc("save_user_list", { entries });
  return { result: data, error };
}

export function peoplePage({ supabase, district, access, settings, rerender, rolesChanged = async () => {} }) {
  const page = el("div");
  if (!district) {
    page.append(el("section", { className: "card" }, el("h3", {}, "Choose a District"), el("p", { className: "muted" }, "Choose one district in the District menu to manage its people.")));
    return page;
  }
  if (!access.isAdmin) {
    page.append(el("section", { className: "card" }, el("h3", {}, "District Admins Manage People"),
      el("p", { className: "muted" }, "Ask your district's administrator to add or change people and roles.")));
    return page;
  }
  // After a change: the list again, and the signed-in person's own roles (theirs may have changed).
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
  const context = { supabase, district, campuses: loaded.campuses, members: loaded.members, settings, reload };
  const searchBox = el("input", { type: "search", placeholder: "Search People", "aria-label": "Search People", value: search });
  const host = el("div");
  const fill = () => {
    const query = search.trim().toLowerCase();
    const shown = query ? loaded.members.filter((m) => m.name.toLowerCase().includes(query) || m.email.includes(query)
      || m.roles.some((r) => roleTitles[r.role].toLowerCase().includes(query) || placeOf(r).toLowerCase().includes(query))) : loaded.members;
    host.replaceChildren(shown.length
      ? table([{ title: "Name" }, { title: "Email" }, { title: "Roles" }, { title: "Signed In" }],
          shown.map((m) => ({
            cells: [displayName(m.name), m.email, m.roles.map((r) => `${roleTitles[r.role]} · ${placeOf(r)}`).join("; "), m.signedIn ? "Yes" : "Not Yet"],
            onSelect: () => openPerson(m, context), hint: "Opens their roles",
          })), { limit: 50 })
      : el("p", { className: "muted" }, query ? "No matching people." : "No one has a role in this district yet."));
  };
  searchBox.addEventListener("input", () => { search = searchBox.value; fill(); });
  fill();
  page.append(
    el("div", { className: "page-actions" },
      el("button", { type: "button", className: "secondary", onClick: reload }, "Refresh"),
      el("button", { type: "button", className: "secondary", onClick: () => openUpload(context) }, "Upload User List…"),
      el("button", { type: "button", onClick: () => openRoleEditor(context, null) }, "+ Add Person")),
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, `${district.name} · ${loaded.members.length.toLocaleString()} ${loaded.members.length === 1 ? "person" : "people"}`), searchBox),
      host,
      el("p", { className: "muted" }, "Each person sees only what their roles allow. Roles are never removed automatically; open a person to remove one.")));
  return page;
}

// MARK: Dialogs

function dialog(title, ...content) {
  const node = el("dialog", { className: "observation-sheet" }, el("h3", {}, title), ...content);
  const close = () => { node.close(); node.remove(); };
  node.addEventListener("cancel", close);
  document.body.append(node);
  node.showModal();
  return { node, close };
}

function switchSelect(value, role, key, onChange) {
  const label = (on) => (on ? "On" : "Off");
  const select = el("select", { "aria-label": roleSwitches.find((s) => s.key === key).title, onChange: () => onChange(select.value === "default" ? null : select.value === "on") },
    el("option", { value: "default", selected: value == null }, `Role Default (${label(switchDefault(key, role))})`),
    el("option", { value: "on", selected: value === true }, "On"),
    el("option", { value: "off", selected: value === false }, "Off"));
  return select;
}

/// One person's roles in the district: switches (saved at once), Remove This Role, Add Role.
function openPerson(member, context) {
  const status = el("p", { className: "muted", role: "status" });
  const roles = member.roles.map((role) => {
    const switches = applicableSwitches(role.role).map((s) => el("label", { className: "entry-field" },
      el("span", { title: s.explanation }, s.title),
      switchSelect(role[s.key], role.role, s.key, async (value) => {
        status.textContent = "Saving…";
        const entry = { email: member.email, name: member.name, role: role.role, district_id: context.district.id,
          ...(role.campus_id ? { campus_id: role.campus_id } : {}), ...(role.employee_id ? { employee_id: role.employee_id } : {}), [s.key]: value };
        const { error } = await saveEntries(context.supabase, [entry]);
        status.textContent = error ? `Couldn't save: ${error.message}` : "Saved";
        if (!error) role[s.key] = value;
      })));
    return el("section", { className: "role-card" },
      el("h4", {}, `${roleTitles[role.role]} · ${placeOf(role)}`),
      switches.length ? el("div", { className: "entry-grid" }, switches) : null,
      el("button", { type: "button", className: "link destructive", onClick: async () => {
        if (!confirm(`Remove ${displayName(member.name)}'s ${roleTitles[role.role]} role (${placeOf(role)})? They lose what it gave them.`)) return;
        const { error } = await context.supabase.from("assignments").delete().eq("id", role.id);
        if (error) { status.textContent = `Couldn't remove it: ${error.message}`; return; }
        close();
        await context.reload();
      } }, "Remove This Role…"));
  });
  const { close } = dialog(displayName(member.name),
    el("p", { className: "muted" }, `${member.email} · ${member.signedIn ? "Has signed in" : "Hasn't signed in yet"}`),
    ...roles, status,
    el("div", { className: "dialog-buttons" },
      el("button", { type: "button", className: "secondary", onClick: () => { close(); openRoleEditor(context, member); } }, "Add Role…"),
      el("button", { type: "button", onClick: async () => { close(); await context.reload(); } }, "Done")));
}

/// Adds a person with a role, or another role for someone on the list: the role, what it
/// covers (the whole district, a campus, or one teacher), and its switches.
function openRoleEditor(context, member) {
  const email = el("input", { type: "email", autocomplete: "off", placeholder: "name@district.org" });
  const name = el("input", { type: "text", placeholder: "Last, First" });
  const role = el("select", {}, districtRoles.map((r) => el("option", { value: r, selected: r === "campus_user" }, roleTitles[r])));
  const covers = el("select", {});
  const campus = el("select", {}, context.campuses.map((c) => el("option", { value: c.id }, c.name)));
  const employee = el("input", { type: "text", placeholder: "Employee ID" });
  const switchHost = el("div", { className: "entry-grid" });
  const settingsChosen = {};
  const coversField = el("label", { className: "entry-field" }, el("span", {}, "Covers"), covers);
  const campusField = el("label", { className: "entry-field" }, el("span", {}, "Campus"), campus);
  const employeeField = el("label", { className: "entry-field" }, el("span", {}, "Employee ID"), employee);
  const status = el("p", { className: "muted", role: "status" });

  function refresh() {
    const r = role.value;
    const choices = r === "teacher" ? [] : ["campus_user", "observer", "instructional_coach"].includes(r) ? ["district", "campus", "teacher"] : ["district"];
    const current = covers.value;
    covers.replaceChildren(...choices.map((c) => el("option", { value: c, selected: c === current || (c === "campus" && !choices.includes(current)) },
      { district: "Whole District", campus: "A Campus", teacher: "One Teacher" }[c])));
    coversField.hidden = choices.length <= 1;
    campusField.hidden = !(r === "teacher" || covers.value === "campus");
    employeeField.hidden = !(r === "teacher" || covers.value === "teacher");
    employeeField.querySelector("span").textContent = r === "teacher" ? "Their Employee ID" : "Teacher's Employee ID";
    switchHost.replaceChildren(...applicableSwitches(r).map((s) => el("label", { className: "entry-field" }, el("span", { title: s.explanation }, s.title),
      switchSelect(settingsChosen[s.key], r, s.key, (value) => { settingsChosen[s.key] = value; }))));
  }
  role.addEventListener("change", refresh);
  covers.addEventListener("change", refresh);
  refresh();

  const field = (label, control) => el("label", { className: "entry-field" }, el("span", {}, label), control);
  const { close } = dialog(member ? `Add a Role for ${displayName(member.name)}` : "Add Person",
    member ? null : el("div", { className: "entry-grid" }, field("Work Email", email), field("Name (Last, First)", name)),
    member ? null : el("p", { className: "muted" }, "They sign in with this email and a code. If someone else's district already uses this email, they keep their other roles."),
    el("div", { className: "entry-grid" }, field("Role", role), coversField, campusField, employeeField),
    el("h4", {}, "Switches"), switchHost, status,
    el("div", { className: "dialog-buttons" },
      el("button", { type: "button", className: "secondary", onClick: () => close() }, "Cancel"),
      el("button", { type: "button", onClick: async () => {
        const entry = {
          email: (member?.email ?? email.value).trim().toLowerCase(), name: (member?.name ?? name.value).trim(),
          role: role.value, district_id: context.district.id,
        };
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(entry.email)) { status.textContent = "Enter their work email."; return; }
        if (!entry.name) { status.textContent = "Enter their name as Last, First."; return; }
        const r = role.value;
        if (r === "teacher" || covers.value === "teacher") {
          if (!employee.value.trim()) { status.textContent = "Enter the employee ID."; return; }
          entry.employee_id = employee.value.trim();
        }
        if ((r === "teacher" || covers.value === "campus") && campus.value) entry.campus_id = campus.value;
        for (const s of applicableSwitches(r)) if (s.key in settingsChosen) entry[s.key] = settingsChosen[s.key];
        status.textContent = "Saving…";
        const { error } = await saveEntries(context.supabase, [entry]);
        if (error) { status.textContent = `Couldn't save: ${error.message}`; return; }
        close();
        await context.reload();
      } }, "Save")));
}

/// Upload User List: read a CSV or Excel file, show what it would do, then save.
function openUpload(context) {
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
      preview = previewUserList(rows, {
        district: context.district, campuses: context.campuses, members: context.members,
        campusMatches: Object.assign({}, ...(context.settings.copies ?? []).map((c) => c.campusMatches ?? {})),
      });
    } catch (error) {
      status.textContent = `Couldn't read the file: ${error.message}`;
      return;
    }
    status.textContent = "";
    const changes = preview.newRoles.length + preview.switchChanges.length;
    result.replaceChildren(
      el("p", {}, changes ? `${changes.toLocaleString()} ${changes === 1 ? "change" : "changes"} to save; ${preview.unchanged.toLocaleString()} unchanged.` : "Nothing to change."),
      list("New People", preview.newPeople), list("New Roles", preview.newRoles), list("Switch Changes", preview.switchChanges),
      list("Rows That Couldn't Be Read", preview.problems.map((p) => `Row ${p.row}: ${p.text}`)),
      list("Not in the File (keep their roles)", preview.notInFile.map((m) => `${displayName(m.name)} · ${m.email}`)));
    save.disabled = changes === 0;
  });
  const template = () => {
    const link = el("a", { href: URL.createObjectURL(new Blob([templateCSV()], { type: "text/csv" })), download: "User List Template.csv" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const { close } = dialog("Upload User List",
    el("p", { className: "muted" }, "A CSV or Excel file with one row per person per role: Name (Last, First), Email, Role, Campus (TEA numbers or names; separate several with semicolons), Employee ID for teachers, Teacher IDs to cover particular teachers, and Yes, No, or Default for each switch (a blank keeps what's set now)."),
    el("p", { className: "muted" }, "Saving adds and updates only: people not in the file keep their roles until you remove them."),
    el("div", { className: "entry-top" }, input, el("span", { className: "spacer" }), el("button", { type: "button", className: "link", onClick: template }, "Download Template…")),
    result, status,
    el("div", { className: "dialog-buttons" }, el("button", { type: "button", className: "secondary", onClick: () => close() }, "Close"), save));
}
