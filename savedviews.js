// Saved Views (the app's SavedViewsMenu): a page with its filters, period, and grouping, saved
// under a name to open again later. Kept in the person's account (the saved_views table, only ever
// their own), so they're there on any computer; the public sample keeps them in the browser.

import { el } from "./ui.js";
import { icon } from "./icons.js";

/// Choices that open or close parts of a page, or belong to Help, left out of a saved view.
const passing = new Set(["columnsOpen", "formattingOpen", "helpSearch"]);

/// The list as last read, for one account and district at a time.
let loaded = { scope: null, list: null };

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

/// The Saved Views button and its menu. `store` is { supabase, personID, districtID } (no district
/// in All Districts); `scope` names this account and district; `current()` returns { page,
/// pageTitle, filters, view } for the page on screen; `apply(saved)` opens one; `pageTitle(key)`
/// names a saved page, or returns null when this person can't open it now.
export function savedViewsButton({ store, scope, current, apply, pageTitle }) {
  const wrap = el("div", { className: "saved-views" });
  const button = el("button", { type: "button", className: "icon-button header-button", title: "Saved Views", "aria-label": "Saved Views", "aria-expanded": "false", "aria-haspopup": "dialog" });
  button.append(icon("bookmark", 18));
  const panel = el("div", { className: "popover saved-views-panel", role: "dialog", "aria-label": "Saved Views", hidden: true });
  wrap.append(button, panel);
  if (loaded.scope !== scope) loaded = { scope, list: null };
  const table = () => store.supabase.from("saved_views");

  const close = () => {
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", escape, true);
  };
  // A page redrawn while the menu is open leaves these behind; they clear themselves.
  const outside = (event) => { if (!wrap.isConnected || !wrap.contains(event.target)) close(); };
  const escape = (event) => { if (event.key === "Escape") { close(); button.focus(); } };

  async function read() {
    let request = table().select("id, view").eq("person_id", store.personID).is("deleted_at", null);
    request = store.districtID ? request.eq("district_id", store.districtID) : request.is("district_id", null);
    const { data, error } = await request.order("created_at").limit(500);
    if (error) throw error;
    const list = (data ?? []).filter((row) => row.view?.name && row.view?.page).map((row) => ({ ...row.view, id: row.id })).sort(byName);
    if (loaded.scope === scope) loaded.list = list;
  }

  /// Runs a change, reads the list again, and shows it (or what went wrong).
  async function change(work) {
    for (const control of panel.querySelectorAll("button, input")) control.disabled = true;
    let message = "";
    try {
      const result = await work();
      if (result?.error) throw result.error;
      await read();
    } catch {
      message = "Couldn't save that. Check your connection and try again.";
    }
    fill(message);
  }
  /// A saved view as its row keeps it (the ID is the row's own).
  const content = ({ id, ...view }) => view;
  const removeAll = (views) => (views.length ? table().delete().in("id", views.map((v) => v.id)) : null);

  function fill(message = "") {
    const list = loaded.list;
    const now = current();
    const nameInput = el("input", { type: "text", value: now.pageTitle, "aria-label": "Name for this view", maxLength: 60 });
    const saveForm = el("form", { className: "saved-views-save", onSubmit: (event) => {
      event.preventDefault();
      const name = nameInput.value.trim() || now.pageTitle;
      const view = { name, page: now.page, filters: now.filters, view: Object.fromEntries(Object.entries(now.view).filter(([key]) => !passing.has(key))) };
      // Saving under a name you already have replaces that view.
      const same = (loaded.list ?? []).find((v) => v.name === name);
      change(() => (same ? table().update({ view }).eq("id", same.id)
        : table().insert({ person_id: store.personID, district_id: store.districtID ?? null, view })));
    } }, nameInput, el("button", { type: "submit" }, "Save"));

    const rows = (list ?? []).map((saved) => {
      const title = pageTitle(saved.page);
      const open = el("button", { type: "button", className: "saved-view-open", disabled: !title,
        title: title ? `Open ${saved.name}` : "This page isn't available to you right now",
        onClick: () => { close(); apply(saved); } },
      el("span", { className: "name" }, saved.name), el("span", { className: "muted small" }, title ?? "Not available"));
      const rename = el("button", { type: "button", className: "icon-button", title: "Rename", "aria-label": `Rename ${saved.name}`, onClick: () => {
        const field = el("input", { type: "text", value: saved.name, "aria-label": "New name", maxLength: 60 });
        let finished = false;
        const done = () => {
          // Enter, then the blur that follows when the menu redraws: rename once.
          if (finished) return;
          finished = true;
          const name = field.value.trim();
          if (!name || name === saved.name) return fill();
          change(async () => {
            const renamed = await table().update({ view: { ...content(saved), name } }).eq("id", saved.id);
            if (renamed.error) return renamed;
            return removeAll(list.filter((v) => v.name === name && v.id !== saved.id));
          });
        };
        field.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); done(); } if (e.key === "Escape") { e.stopPropagation(); finished = true; fill(); } });
        field.addEventListener("blur", done);
        open.replaceWith(field);
        field.focus();
        field.select();
      } });
      rename.append(icon("pencil", 15));
      const remove = el("button", { type: "button", className: "icon-button", title: "Delete", "aria-label": `Delete ${saved.name}`, onClick: () => change(() => removeAll([saved])) });
      remove.append(icon("trash-2", 15));
      return el("li", {}, open, rename, remove);
    });

    panel.replaceChildren(...[
      el("h4", {}, "Saved Views"),
      message ? el("p", { className: "error small", role: "alert" }, message) : null,
      rows.length ? el("ul", { className: "saved-views-list" }, rows)
        : el("p", { className: "muted small" }, list ? "No saved views yet. Save this page with its filters, period, and grouping to come back to it." : message ? "" : "Loading…"),
      el("p", { className: "muted small saved-views-label" }, "Save Current View"),
      saveForm,
      el("p", { className: "muted small" }, store.sample ? "In the sample, saved views stay in this browser." : "Only you see your saved views. They're in your account, on any computer you sign in on."),
    ].filter(Boolean));
  }

  button.addEventListener("click", async () => {
    if (!panel.hidden) return close();
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    fill();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    // The first saved view, not the name field, so a touch screen's keyboard doesn't open.
    const focusFirst = () => panel.querySelector(".saved-view-open:not(:disabled)")?.focus();
    focusFirst();
    // Read each time it opens, for views saved on another computer; a name being typed is left alone.
    const before = JSON.stringify(loaded.list);
    let message = "";
    try { await read(); } catch { message = "Couldn't load your saved views. Check your connection and try again."; }
    if (panel.hidden || panel.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;
    if (message || JSON.stringify(loaded.list) !== before) { fill(message); focusFirst(); }
  });
  return wrap;
}
