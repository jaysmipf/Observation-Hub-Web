// Manage › Districts (super admins): the app's Add District… and Delete District…, on the website.
// A Texas district is set up from TEA's list with its campuses (texasdistricts.json, written by
// the app's WebsiteDirectoryExportTests so the names and which campuses start on match the app);
// one not on the list is added by name. Deleting runs `delete_district` (0008), which removes the
// district and everything in it for everyone.

import { el, info, table } from "./ui.js";

let directory = null;
/// TEA's list of open Texas districts, each with its campuses as the app names them.
function texasDistricts() {
  directory ??= fetch(new URL(`./texasdistricts.json${new URL(import.meta.url).search}`, import.meta.url))
    .then((response) => (response.ok ? response.json() : { districts: [] }))
    .catch(() => ({ districts: [] }));
  return directory;
}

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
    const { data, error } = await supabase.from("districts").select("id, name, tea_number, esc_region, campuses(count)").order("name");
    if (error) { listCard.replaceChildren(el("p", { className: "error" }, `Couldn't load districts: ${error.message}`)); return []; }
    listCard.replaceChildren(
      el("div", { className: "card-title" }, el("h3", {}, "Districts in Observation Hub"),
        info("Every district set up in Observation Hub. People get roles in a district on its People page.")),
      table([{ title: "District" }, { title: "TEA Number" }, { title: "Region", numeric: true }, { title: "Campuses", numeric: true }, { title: "" }],
        data.map((d) => ({ cells: [d.name, d.tea_number ?? "Not Set", d.esc_region ?? "Not Set", (d.campuses?.[0]?.count ?? 0).toLocaleString(),
          el("button", { type: "button", className: "link destructive", onClick: () => confirmDelete(d) }, "Delete…")] })),
        { limit: 25, csv: false }));
    return data;
  }

  // Add District: from the Texas list, or by name.
  const query = el("input", { type: "search", placeholder: "District, county, or number", "aria-label": "Find a Texas district" });
  const results = el("div");
  let existing = new Set();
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
        .insert({ name: d.name, tea_number: d.number, esc_region: Number(d.region) || null }).select("id").single();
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
    const { error } = await supabase.from("districts").insert({ name });
    addOther.disabled = false;
    if (error) { status.textContent = `Couldn't add it: ${error.message}`; return; }
    otherName.value = "";
    status.textContent = `${name} is added. Choose it in the district menu, then give people roles on People.`;
    await refresh();
    await changed();
  } }, "Add");

  function confirmDelete(d) {
    const typed = el("input", { type: "text", autocomplete: "off", "aria-label": "Type the district's name to confirm" });
    const note = el("p", { className: "muted small", role: "status" });
    const dialog = el("dialog", { className: "observation-sheet grouped", "aria-label": `Delete ${d.name}` });
    const close = () => { dialog.close(); dialog.remove(); };
    const remove = el("button", { type: "button", className: "secondary destructive", disabled: true, onClick: async () => {
      remove.disabled = true;
      note.textContent = "Deleting…";
      const { error } = await supabase.rpc("delete_district", { p_district: d.id });
      if (error) { note.textContent = `Couldn't delete it: ${error.message}`; remove.disabled = false; return; }
      close();
      status.textContent = `${d.name} is deleted.`;
      await refresh();
      await changed();
    } }, "Delete District");
    typed.addEventListener("input", () => { remove.disabled = typed.value.trim() !== d.name; });
    dialog.append(
      el("header", { className: "sheet-header" }, el("button", { type: "button", className: "secondary", onClick: close }, "Cancel"), el("h3", {}, `Delete ${d.name}?`), remove),
      el("div", { className: "observation-body" },
        el("p", {}, `Removes ${d.name} and everything in it from Observation Hub for everyone: observations, T-TESS evaluations, feedback cycles, notes, the roster, tiers, settings, campuses, and everyone's roles in it. People keep their roles in other districts. This can't be undone.`),
        el("h4", {}, "Type the District's Name to Confirm"),
        el("div", { className: "group" }, el("div", { className: "group-row" }, typed)),
        note));
    dialog.addEventListener("cancel", close);
    document.body.append(dialog);
    dialog.showModal();
  }

  async function refresh() {
    const data = await load();
    existing = new Set(data.map((d) => d.tea_number).filter(Boolean));
    await showResults();
  }

  page.append(
    listCard,
    el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Add District"),
        info("Find the district by name, county, or district number. It's set up in Observation Hub with its TEA campuses (regular, open campuses on); then give people roles on People.")),
      el("div", { className: "settings-add" }, query), results,
      el("h4", {}, "A District Not on the List"),
      el("p", { className: "muted small" }, "Only when the district isn't on TEA's list, such as outside Texas. It starts with no campuses."),
      el("div", { className: "settings-add" }, otherName, addOther),
      status));
  refresh();
  return page;
}
