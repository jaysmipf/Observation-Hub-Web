// Observation Hub Admin (super admins): Regional Users and Super Admins, the same whichever
// district is open (the app's RegionalUsersView and SuperAdminsView). Districts is districts.js.

import { el, info, table, showNote, doneNote } from "./ui.js";
import { displayName, firstLast } from "./names.js";
import { applicableSwitches, switchDefault } from "./userlist.js";
import { selection, everyPage, saveEntries, dialog, switchSelect, isEmail, coverageOf, regionalCoverSelect, applyRegionalCover } from "./people.js";

/// Everyone holding a role, by name, with only the roles of that kind.
async function peopleWith(supabase, role) {
  const roles = await everyPage(() => supabase.from("assignments").select(selection).eq("role", role).order("id"));
  const byPerson = new Map();
  for (const item of roles) {
    const person = item.people;
    if (!person) continue;
    if (!byPerson.has(person.id)) byPerson.set(person.id, { id: person.id, name: person.name, email: person.email ?? "", signedIn: person.user_id != null, roles: [] });
    byPerson.get(person.id).roles.push(item);
  }
  const text = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  return [...byPerson.values()].map((p) => ({ ...p, roles: p.roles.sort((a, b) => text(coverageOf(a), coverageOf(b))) })).sort((a, b) => text(a.name, b.name));
}

const statusText = (person) => (person.signedIn ? "Active" : "Hasn't Signed In");
const teacherData = (role) => ((role.teacher_data ?? switchDefault("teacher_data", "regional_user")) ? "On" : "Off");
/// One line per place someone covers.
const lines = (texts) => el("div", {}, texts.map((text) => el("div", {}, text)));

export function regionalUsersPage({ supabase, rolesChanged = async () => {} }) {
  const page = el("div");
  const host = el("section", { className: "card" }, el("p", { className: "muted" }, "Loading regional users…"));
  const search = el("input", { type: "search", placeholder: "Search Regional Users", "aria-label": "Search Regional Users" });
  let people = [], districts = [];

  function draw() {
    const query = search.value.trim().toLowerCase();
    const shown = people.filter((p) => !query || p.name.toLowerCase().includes(query) || p.email.includes(query)
      || p.roles.some((r) => coverageOf(r).toLowerCase().includes(query)));
    host.replaceChildren(
      el("div", { className: "card-title" }, el("h3", {}, `Regional Users · ${shown.length.toLocaleString()}`),
        info("People from an education service center, for one district, a region, or all regions. They see totals without teachers unless Teacher Data is on. Each district's admins see who can see their district on People, but only super admins change them.")),
      shown.length ? table([{ title: "Name" }, { title: "Covers" }, { title: "Teacher Data" }, { title: "Email" }, { title: "Status" }],
        shown.map((p) => ({
          cells: [displayName(p.name), lines(p.roles.map(coverageOf)), lines(p.roles.map(teacherData)), p.email, statusText(p)],
          sort: [p.name, coverageOf(p.roles[0]), teacherData(p.roles[0]), p.email, statusText(p)],
          onSelect: () => openPerson(p.id), hint: "Opens what they cover and their switches",
        })), { limit: 25, csv: false })
        : el("p", { className: "muted" }, people.length ? "No matching people." : "No regional users yet."));
  }

  async function load() {
    try {
      const [found, list] = await Promise.all([
        peopleWith(supabase, "regional_user"),
        everyPage(() => supabase.from("districts").select("id, name").is("deletion_requested_at", null).order("name").order("id")),
      ]);
      people = found;
      districts = list;
      draw();
    } catch (error) {
      host.replaceChildren(el("h3", {}, "Couldn't Load Regional Users"), el("p", { className: "error" }, error.message ?? String(error)),
        el("button", { type: "button", onClick: load }, "Try Again"));
    }
  }
  const reload = async () => { await load(); await rolesChanged(); };

  /// One person: each place they cover, with its switches; add or remove places.
  function openPerson(id) {
    const person = people.find((p) => p.id === id);
    if (!person) return;
    const status = el("p", { className: "muted", role: "status" });
    const cards = person.roles.map((role) => el("section", { className: "role-card" },
      el("h4", {}, coverageOf(role)),
      el("div", { className: "entry-grid" }, applicableSwitches("regional_user").map((s) => el("label", { className: "entry-field" },
        el("span", { title: s.explanation }, s.title),
        switchSelect(role[s.key], "regional_user", s.key, async (value) => {
          status.textContent = "Saving…";
          const entry = { email: person.email, name: person.name, role: "regional_user", ...placeFields(role), [s.key]: value };
          const { error } = await saveEntries(supabase, [entry]);
          status.textContent = error ? `Couldn't save: ${error.message}` : "Saved";
          if (!error) role[s.key] = value;
        })))),
      el("button", { type: "button", className: "link destructive", onClick: async () => {
        if (!confirm(`Remove ${coverageOf(role)} from ${displayName(person.name)}? They lose what it let them see right away.`)) return;
        status.textContent = "Removing…";
        const { error } = await supabase.from("assignments").delete().eq("id", role.id);
        if (error) { status.textContent = `Couldn't remove it: ${error.message}`; return; }
        close();
        doneNote(coverageOf(role), firstLast(person.name), "removed");
        await reload();
      } }, `Remove ${coverageOf(role)}…`)));
    const { close } = dialog(displayName(person.name),
      el("p", { className: "muted" }, `${person.email} · ${person.signedIn ? "Has signed in" : "Hasn't signed in yet"}`),
      ...cards,
      el("p", { className: "muted small" }, "Where two overlap, the one that shows more wins. Any roles they have inside a district are on that district's People page."),
      status,
      el("div", { className: "dialog-buttons" },
        el("button", { type: "button", className: "secondary", onClick: () => { close(); openEditor(person); } }, "Add a District or Region…"),
        el("button", { type: "button", onClick: async () => { close(); await reload(); } }, "Done")));
  }

  /// Adds a regional user, or another place for one.
  function openEditor(person = null) {
    const email = el("input", { type: "email", autocomplete: "off", placeholder: "name@region.org" });
    const name = el("input", { type: "text", placeholder: "Last, First" });
    const covers = regionalCoverSelect("One District", "all");
    const district = el("select", {}, el("option", { value: "" }, "Choose a District"), districts.map((d) => el("option", { value: d.id }, d.name)));
    const field = (label, control) => el("label", { className: "entry-field" }, el("span", {}, label), control);
    const districtField = field("District", district);
    const note = el("p", { className: "muted small" });
    const refresh = () => {
      districtField.hidden = covers.value !== "district";
      note.textContent = covers.value === "all" ? "Every district in Observation Hub, including ones added later."
        : covers.value === "district" ? "Only this district." : "Every district in this region, including ones added later.";
    };
    covers.addEventListener("change", refresh);
    refresh();
    const chosen = {};
    const status = el("p", { className: "muted", role: "status" });
    const save = el("button", { type: "button", onClick: async () => {
      const entry = { email: (person?.email ?? email.value).trim().toLowerCase(), name: (person?.name ?? name.value).trim(), role: "regional_user", district_id: district.value };
      if (!isEmail(entry.email)) { status.textContent = "Enter their work email."; return; }
      if (!entry.name) { status.textContent = "Enter their name as Last, First."; return; }
      if (covers.value === "district" && !district.value) { status.textContent = "Choose a district."; return; }
      applyRegionalCover(entry, covers.value);
      Object.assign(entry, chosen);
      save.disabled = true;
      status.textContent = "Saving…";
      const { error } = await saveEntries(supabase, [entry]);
      save.disabled = false;
      if (error) { status.textContent = `Couldn't save: ${error.message}`; return; }
      close();
      if (person) doneNote("Role", firstLast(entry.name), "added");
      else showNote(`${firstLast(entry.name)} added`, { done: true });
      await reload();
    } }, "Save");
    const { close } = dialog(person ? `Add for ${displayName(person.name)}` : "Add Regional User",
      person ? null : el("div", { className: "entry-grid" }, field("Work Email", email), field("Name (Last, First)", name)),
      person ? null : el("p", { className: "muted" }, "They sign in with this email and a code. If they already have other roles, they keep them."),
      el("div", { className: "entry-grid" }, field("Covers", covers), districtField), note,
      el("h4", {}, "Switches"),
      el("div", { className: "entry-grid" }, applicableSwitches("regional_user").map((s) => el("label", { className: "entry-field" },
        el("span", { title: s.explanation }, s.title), switchSelect(null, "regional_user", s.key, (value) => { chosen[s.key] = value; })))),
      status,
      el("div", { className: "dialog-buttons" }, el("button", { type: "button", className: "secondary", onClick: () => close() }, "Cancel"), save));
  }

  search.addEventListener("input", draw);
  page.append(
    el("div", { className: "page-actions" }, search, el("button", { type: "button", onClick: () => openEditor() }, "+ Add Regional User")),
    host);
  load();
  return page;
}

/// The place a role covers, as an entry to save.
function placeFields(role) {
  if (role.district_id) return { district_id: role.district_id };
  return role.esc_region != null ? { esc_region: role.esc_region } : { all_regions: true };
}

export function superAdminsPage({ supabase }) {
  const host = el("section", { className: "card" }, el("p", { className: "muted" }, "Loading super admins…"));
  peopleWith(supabase, "super_admin").then((people) => host.replaceChildren(
    el("div", { className: "card-title" }, el("h3", {}, `Super Admins · ${people.length.toLocaleString()}`)),
    table([{ title: "Name" }, { title: "Email" }, { title: "Status" }],
      people.map((p) => ({ cells: [displayName(p.name), p.email, statusText(p)] })), { csv: false }),
    el("p", { className: "muted small" }, "Super admins see and change everything in every district, and are the only ones who set up districts and regional users. To keep that rare, this list can't be changed in the app or on the website.")))
    .catch((error) => host.replaceChildren(el("p", { className: "error" }, `Couldn't load super admins: ${error.message ?? error}`)));
  return el("div", {}, host);
}
