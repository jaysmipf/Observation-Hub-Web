// Observation Hub Admin › Districts (super admins): the app's Add District… and Delete District…, on the website.
// A Texas district is set up from TEA's list with its campuses (texasdistricts.json, written by
// the app's WebsiteDirectoryExportTests so the names and which campuses start on match the app);
// one not on the list is added by name. Deleting runs `delete_district`, which (0043) schedules it:
// everyone but super admins loses it at once, and in 30 days everything in it is erased. Scheduled
// Deletions lists what's waiting, with Cancel Deletion (`cancel_district_deletion`).

import { el, info, table, displayDate } from "./ui.js";
import { contactSetting, contactStatus, forgetContact } from "./contact.js";
import { isEmail } from "./people.js";
import { entersObservations, makesCycles, uploadsCycles, cycleSourceTitle } from "./remote.js";

let directory = null;
/// TEA's list of open Texas districts, each with its campuses as the app names them.
function texasDistricts() {
  directory ??= fetch(new URL(`./texasdistricts.json${new URL(import.meta.url).search}`, import.meta.url))
    .then((response) => (response.ok ? response.json() : { districts: [] }))
    .catch(() => ({ districts: [] }));
  return directory;
}

/// What changing where feedback cycles come from does (the app's DistrictSetupSection.explanation).
function cycleChange(from, to) {
  if (to === "uploads") {
    const uploaded = "Admins upload the district's tracker sheet on Data Imports, and its cycles are only looked at here.";
    return from === "observations"
      ? `${uploaded} Follow-Up By, Action Required, and feedback cycles' Inbox messages are hidden, and no new cycles are made. The ones already made are kept, and come back if you change this again.`
      : `${uploaded} Any the district uploaded before come back.`;
  }
  if (to === "observations") {
    return `The district's earlier feedback cycles come back, and any observation with an action step since then gets one. No Inbox messages are sent about the time in between.${from === "uploads" ? " The uploaded ones are hidden, and kept in case you change this again." : ""}`;
  }
  return from === "uploads"
    ? "Feedback Cycles is hidden for everyone in the district. The cycles already uploaded are kept, and come back if you choose Uploaded again."
    : "Feedback Cycles, Follow-Up By, and their Inbox messages are hidden for everyone in the district, and no new cycles are made. The cycles already there are kept, and come back if you turn this on again.";
}

/// How a district uses Observation Hub (0050, the app's DistrictSetup), as two controls.
export function setupControls(setup) {
  const entry = el("input", { type: "checkbox", checked: setup.observation_entry, "aria-label": "Entering Observations" });
  const cycles = el("select", { "aria-label": "Feedback Cycles" },
    [["observations", "Made from Observations"], ["uploads", "Uploaded"], ["off", "Off"]].map(([value, title]) => el("option", { value, selected: value === setup.cycle_source }, title)));
  return {
    entry, cycles,
    value: () => ({ observation_entry: entry.checked, cycle_source: cycles.value }),
    rows: () => [
      el("label", { className: "group-row inline" }, el("span", {}, "Entering Observations"), entry),
      el("label", { className: "group-row inline" }, el("span", {}, "Feedback Cycles"), cycles)],
  };
}
export const setupExplanation = "With Entering Observations off, every observation comes from an upload. Feedback cycles are made from each observation with an action step, uploaded from the district's tracker sheet, or not used at all.";

/// Districts whose name, county, or number match what was typed (the app's TexasDistrict.search).
function search(list, query) {
  const text = query.trim().toLowerCase();
  if (!text) return [];
  const digits = /^\d+$/.test(text);
  return list.filter((d) => d.name.toLowerCase().includes(text) || (digits && d.number.startsWith(text)) || `${d.county} county`.toLowerCase().includes(text));
}

export function districtsPage({ supabase, changed }) {
  const page = el("div");
  const listCard = el("section", { className: "card" }, el("p", { className: "muted" }, "Loading districts…"));
  const status = el("p", { className: "muted small", role: "status" });

  async function load() {
    const { data, error } = await supabase.from("districts").select("id, name, tea_number, esc_region, observation_entry, cycle_source, campuses(count)")
      .is("deletion_requested_at", null).order("name");
    if (error) { listCard.replaceChildren(el("p", { className: "error" }, `Couldn't load districts: ${error.message}`)); return []; }
    listCard.replaceChildren(
      el("div", { className: "card-title" }, el("h3", {}, "Districts in Observation Hub"),
        info("Every district set up in Observation Hub. People get roles in a district on its People page.")),
      table([{ title: "District" }, { title: "TEA Number" }, { title: "Region", numeric: true }, { title: "Campuses", numeric: true },
        { title: "Entering Observations" }, { title: "Feedback Cycles" }, { title: "" }],
        data.map((d) => ({ cells: [d.name, d.tea_number ?? "Not Set", d.esc_region ?? "Not Set", (d.campuses?.[0]?.count ?? 0).toLocaleString(),
          entersObservations(d) ? "On" : "Off", cycleSourceTitle(d),
          el("span", { className: "inbox-actions" },
            el("button", { type: "button", className: "link", "aria-label": `Rename ${d.name}`, onClick: () => rename(d) }, "Rename…"),
            el("button", { type: "button", className: "link", "aria-label": `Contact for ${d.name}`, onClick: () => changeContact(d) }, "Contact…"),
            el("button", { type: "button", className: "link", "aria-label": `Setup for ${d.name}`, onClick: () => changeSetup(d) }, "Setup…"),
            el("button", { type: "button", className: "link destructive", "aria-label": `Delete ${d.name}`, onClick: () => confirmDelete(d) }, "Delete…"))] })),
        { limit: 25, csv: false }));
    return data;
  }

  // Add District: from the Texas list, or by name.
  const query = el("input", { type: "search", placeholder: "District, county, or number", "aria-label": "Find a Texas district" });
  const results = el("div");
  let existing = new Set();
  // The setup a district added here starts with.
  const newSetup = setupControls({ observation_entry: true, cycle_source: "observations" });
  async function showResults() {
    const { districts } = await texasDistricts();
    const found = search(districts, query.value).slice(0, 20);
    results.replaceChildren(...(!query.value.trim() ? [] : found.length ? [el("ul", { className: "settings-list" }, found.map((d) => {
      const there = existing.has(d.number);
      const included = d.campuses.filter((c) => c.included).length;
      return el("li", {},
        el("span", {}, el("strong", {}, d.name), el("span", { className: "muted small" }, ` · ${d.county} County · ${d.number} · Region ${d.region}`)),
        el("span", { className: "muted small" }, `${d.campuses.length} campuses (${included} on)`),
        there ? el("span", { className: "muted small" }, "Already set up")
          : el("button", { type: "button", className: "secondary", onClick: (event) => setUp(d, event.target) }, "Set Up"));
    }))] : [el("p", { className: "muted" }, "No Texas district matches.")]));
  }
  query.addEventListener("input", showResults);

  async function setUp(d, button) {
    if (!confirm(`Set up ${d.name} in Observation Hub with its ${d.campuses.length} TEA campuses?`)) return;
    button.disabled = true;
    status.textContent = `Setting up ${d.name}…`;
    try {
      const { data: district, error } = await supabase.from("districts")
        .insert({ name: d.name, tea_number: d.number, esc_region: Number(d.region) || null, ...newSetup.value() }).select("id").single();
      if (error) throw error;
      const campuses = d.campuses.map((c) => ({ district_id: district.id, name: c.name, tea_number: c.number, included: c.included }));
      if (campuses.length) {
        const { error: campusError } = await supabase.from("campuses").insert(campuses);
        if (campusError) throw campusError;
      }
      status.textContent = `${d.name} is set up. Choose it in the district menu, then give people roles on People.`;
      await refresh();
      await changed();
    } catch (error) {
      status.textContent = `Couldn't set it up: ${error.message ?? error}`;
      button.disabled = false;
    }
  }

  const otherName = el("input", { type: "text", placeholder: "District name", "aria-label": "District name" });
  const addOther = el("button", { type: "button", className: "secondary", onClick: async () => {
    const name = otherName.value.trim();
    if (!name) return;
    if (!confirm(`Add ${name} to Observation Hub? It starts with no campuses; it's for a district that isn't on the Texas list.`)) return;
    addOther.disabled = true;
    const { error } = await supabase.from("districts").insert({ name, ...newSetup.value() });
    addOther.disabled = false;
    if (error) { status.textContent = `Couldn't add it: ${error.message}`; return; }
    otherName.value = "";
    status.textContent = `${name} is added. Choose it in the district menu, then give people roles on People.`;
    await refresh();
    await changed();
  } }, "Add");

  /// Rename…: the name comes from TEA's list; only super admins change it (0064).
  async function rename(d) {
    const name = el("input", { type: "text", value: d.name, autocomplete: "off", "aria-label": "District Name" });
    const tea = el("div");
    const note = el("p", { className: "error small", role: "status" });
    const dialog = el("dialog", { className: "observation-sheet grouped", "aria-label": `Rename ${d.name}` });
    const close = () => { dialog.close(); dialog.remove(); };
    const save = el("button", { type: "button", disabled: true, onClick: async () => {
      const next = name.value.trim();
      save.disabled = true;
      note.textContent = "";
      const { error } = await supabase.from("districts").update({ name: next }).eq("id", d.id).select("id").single();
      if (error) { note.textContent = `Couldn't save it: ${error.message}`; save.disabled = false; return; }
      close();
      status.textContent = `${d.name} is now ${next}. The app picks it up at its next sync.`;
      await refresh();
      await changed();
    } }, "Save");
    const check = () => { const next = name.value.trim(); save.disabled = !next || next === d.name; };
    name.addEventListener("input", check);
    dialog.append(
      el("header", { className: "sheet-header" }, el("button", { type: "button", className: "secondary", onClick: close }, "Cancel"), el("h3", {}, `Rename ${d.name}`), save),
      el("div", { className: "observation-body" },
        el("div", { className: "group" }, el("div", { className: "group-row" }, name)),
        tea,
        el("p", { className: "muted small" }, "The name comes from TEA's directory. Everyone in the district sees a change; only super admins can make one."),
        note));
    dialog.addEventListener("cancel", close);
    document.body.append(dialog);
    dialog.showModal();
    const official = d.tea_number ? (await texasDistricts()).districts.find((t) => t.number === d.tea_number)?.name : null;
    if (official && official !== d.name) {
      tea.append(el("button", { type: "button", className: "link", onClick: () => { name.value = official; check(); } }, `Use TEA Name: ${official}`));
    }
  }

  /// Contact…: who the district's people are told to ask (0066); blank, its longest-standing admin.
  async function changeContact(d) {
    const name = el("input", { type: "text", autocomplete: "off", disabled: true });
    const email = el("input", { type: "email", autocomplete: "off", disabled: true });
    const now = el("p", { className: "muted small" }, "Loading…");
    const note = el("p", { className: "error small", role: "status" });
    const dialog = el("dialog", { className: "observation-sheet grouped", "aria-label": `Contact for ${d.name}` });
    const close = () => { dialog.close(); dialog.remove(); };
    const typed = () => ({ name: name.value.trim(), email: email.value.trim().toLowerCase() });
    let saved = null;
    const save = el("button", { type: "button", disabled: true, onClick: async () => {
      const next = typed();
      save.disabled = true;
      note.textContent = "";
      const { error } = await supabase.rpc("save_district_contact", { p_district: d.id, p_name: next.name, p_email: next.email });
      if (error) { note.textContent = `Couldn't save it: ${error.message}`; save.disabled = false; return; }
      forgetContact(d.id);
      close();
      status.textContent = next.email ? `${d.name}'s contact is now ${next.name}.` : `${d.name}'s contact is blank. Its longest-standing admin is shown instead.`;
    } }, "Save");
    const check = () => {
      const next = typed();
      const same = next.name === (saved?.name ?? "") && next.email === (saved?.email ?? "");
      save.disabled = !saved || same || (next.name ? !isEmail(next.email) : next.email !== "");
    };
    name.addEventListener("input", check);
    email.addEventListener("input", check);
    dialog.append(
      el("header", { className: "sheet-header" }, el("button", { type: "button", className: "secondary", onClick: close }, "Cancel"), el("h3", {}, `Contact for ${d.name}`), save),
      el("div", { className: "observation-body" },
        el("div", { className: "group" },
          el("label", { className: "group-row inline" }, el("span", {}, "Name"), name),
          el("label", { className: "group-row inline" }, el("span", {}, "Email"), email)),
        now,
        el("p", { className: "muted small" }, "Fill in both, or leave both blank. The district's admins see it in District Settings; only super admins can change it."),
        note));
    dialog.addEventListener("cancel", close);
    document.body.append(dialog);
    dialog.showModal();
    try {
      saved = await contactSetting(supabase, d.id);
      name.value = saved.name ?? "";
      email.value = saved.email ?? "";
      name.disabled = email.disabled = false;
      now.textContent = contactStatus(saved);
      name.focus();
    } catch (error) {
      now.textContent = "";
      note.textContent = `Couldn't load it: ${error.message ?? error}`;
    }
  }

  /// Setup…: turns entering observations and feedback cycles on or off, saying what each change does.
  function changeSetup(d) {
    const old = { observation_entry: entersObservations(d), cycle_source: makesCycles(d) ? "observations" : uploadsCycles(d) ? "uploads" : "off" };
    const controls = setupControls(old);
    const effects = el("div", { role: "status" });
    const note = el("p", { className: "error small", role: "status" });
    const dialog = el("dialog", { className: "observation-sheet grouped", "aria-label": `Setup for ${d.name}` });
    const close = () => { dialog.close(); dialog.remove(); };
    let drafts = null;
    const draftText = () => drafts == null ? "Any drafts are put away, and come back if you turn this on again."
      : drafts === 0 ? "Nobody has a draft right now."
      : `${drafts.toLocaleString()} ${drafts === 1 ? "draft is" : "drafts are"} put away, and ${drafts === 1 ? "comes" : "come"} back if you turn this on again.`;
    const show = () => {
      const next = controls.value();
      const lines = [];
      if (next.observation_entry !== old.observation_entry) lines.push(next.observation_entry
        ? "Observers can enter observations again, and any drafts they had come back."
        : `Nobody in the district can start an observation here; observations come from uploads. Ones already submitted stay, still count, and can still be released. ${draftText()}`);
      if (next.cycle_source !== old.cycle_source) lines.push(cycleChange(old.cycle_source, next.cycle_source));
      effects.replaceChildren(...lines.map((text) => el("p", {}, text)));
      save.disabled = !lines.length;
    };
    const save = el("button", { type: "button", disabled: true, onClick: async () => {
      const next = controls.value();
      save.disabled = true;
      note.textContent = "";
      const { error } = await supabase.rpc("save_district_setup", { p_district: d.id, p_observation_entry: next.observation_entry, p_cycle_source: next.cycle_source });
      if (error) { note.textContent = `Couldn't save it: ${error.message}`; save.disabled = false; return; }
      close();
      status.textContent = `${d.name}'s setup is saved. The app picks it up at its next sync.`;
      await refresh();
      await changed();
    } }, "Save");
    controls.entry.addEventListener("change", show);
    controls.cycles.addEventListener("change", show);
    dialog.append(
      el("header", { className: "sheet-header" }, el("button", { type: "button", className: "secondary", onClick: close }, "Cancel"), el("h3", {}, `Setup for ${d.name}`), save),
      el("div", { className: "observation-body" },
        el("div", { className: "group" }, controls.rows()),
        el("p", { className: "muted small" }, `${setupExplanation} Changes apply to everyone in the district.`),
        effects, note));
    dialog.addEventListener("cancel", close);
    document.body.append(dialog);
    dialog.showModal();
    supabase.from("observations").select("id", { head: true, count: "exact" }).eq("district_id", d.id).eq("entry_status", "draft").is("deleted_at", null)
      .then(({ count, error }) => { if (!error) { drafts = count ?? 0; show(); } });
  }

  function confirmDelete(d) {
    const typed = el("input", { type: "text", autocomplete: "off", "aria-label": "Type the district's name to confirm" });
    const note = el("p", { className: "muted small", role: "status" });
    const dialog = el("dialog", { className: "observation-sheet grouped", "aria-label": `Delete ${d.name}` });
    const close = () => { dialog.close(); dialog.remove(); };
    const remove = el("button", { type: "button", className: "secondary destructive", disabled: true, onClick: async () => {
      remove.disabled = true;
      note.textContent = "Scheduling…";
      const { error } = await supabase.rpc("delete_district", { p_district: d.id });
      if (error) { note.textContent = `Couldn't delete it: ${error.message}`; remove.disabled = false; return; }
      close();
      status.textContent = `${d.name} is scheduled for deletion. Everyone but super admins has lost it; it's erased in 30 days unless you cancel under Scheduled Deletions.`;
      await refresh();
      await changed();
    } }, "Delete in 30 Days");
    typed.addEventListener("input", () => { remove.disabled = typed.value.trim() !== d.name; });
    dialog.append(
      el("header", { className: "sheet-header" }, el("button", { type: "button", className: "secondary", onClick: close }, "Cancel"), el("h3", {}, `Delete ${d.name}?`), remove),
      el("div", { className: "observation-body" },
        el("p", {}, `Everyone but super admins loses ${d.name} now. In 30 days everything in it is erased from Observation Hub for good: observations, T-TESS evaluations, feedback cycles, notes, the roster, tiers, settings, campuses, everyone's roles in it, and the names, emails, and sign-in accounts of people with no role or work in another district. Until then, a super admin can cancel under Scheduled Deletions, which puts everything and everyone's roles back. People keep their roles in other districts. If the district is leaving, give it its data first with Backup on Data Imports.`),
        el("h4", {}, "Type the District's Name to Confirm"),
        el("div", { className: "group" }, el("div", { className: "group-row" }, typed)),
        note));
    dialog.addEventListener("cancel", close);
    document.body.append(dialog);
    dialog.showModal();
  }

  // Districts waiting to be erased, with Cancel Deletion.
  const scheduledCard = el("section", { className: "card", hidden: true });
  async function loadScheduled() {
    const { data, error } = await supabase.rpc("scheduled_district_deletions");
    if (error) { scheduledCard.hidden = false; scheduledCard.replaceChildren(el("p", { className: "error" }, `Couldn't load scheduled deletions: ${error.message}`)); return; }
    scheduledCard.hidden = !data?.length;
    if (!data?.length) return;
    scheduledCard.replaceChildren(
      el("div", { className: "card-title" }, el("h3", {}, "Scheduled Deletions"),
        info("Districts waiting to be erased. No one but super admins can open them meanwhile. Cancel Deletion puts the district back for everyone, with everyone's roles.")),
      table([{ title: "District" }, { title: "Erased On" }, { title: "Asked By" }, { title: "" }], data.map((d) => {
        const erase = displayDate(new Date(`${d.erase_on}T12:00:00`));
        const cancel = el("button", { type: "button", className: "link", onClick: async () => {
          if (!confirm(`Cancel deleting ${d.name}? It comes back for everyone, with ${d.roles.toLocaleString()} ${d.roles === 1 ? "role" : "roles"} as they were.`)) return;
          cancel.disabled = true;
          const { error: cancelError } = await supabase.rpc("cancel_district_deletion", { p_district: d.id });
          if (cancelError) { status.textContent = `Couldn't cancel: ${cancelError.message}`; cancel.disabled = false; return; }
          status.textContent = `${d.name} is back for everyone.`;
          await refresh();
          await changed();
        } }, "Cancel Deletion…");
        return { cells: [d.name, erase, d.requested_by_name ?? "–", cancel], sort: [d.name, d.erase_on, d.requested_by_name ?? "", ""] };
      }), { csv: false }));
  }

  async function refresh() {
    loadScheduled();
    const data = await load();
    existing = new Set(data.map((d) => d.tea_number).filter(Boolean));
    await showResults();
  }

  page.append(
    listCard,
    scheduledCard,
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Add District"),
        info("Find the district by name, county, or district number. It's set up in Observation Hub with its TEA campuses (regular, open campuses on); then give people roles on People.")),
      el("h4", {}, "Setup"),
      el("div", { className: "settings-add" }, newSetup.rows()),
      el("p", { className: "muted small" }, `${setupExplanation} Change them later with Setup… beside the district.`),
      el("h4", {}, "Texas Districts"),
      el("div", { className: "settings-add" }, query), results,
      el("h4", {}, "A District Not on the List"),
      el("p", { className: "muted small" }, "Only when the district isn't on TEA's list, such as outside Texas. It starts with no campuses."),
      el("div", { className: "settings-add" }, otherName, addOther),
      status));
  refresh();
  return page;
}
