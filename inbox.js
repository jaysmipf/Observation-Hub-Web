// Observe › Inbox on the website (the app's InboxView): messages like email (sender, subject,
// date and time), newest first, unread in bold with a dot. Opening one marks it read and offers
// its observation or feedback cycle (where a follow-up is reassigned); each can be marked unread
// or removed. Read and unread are kept in Observation Hub (in the browser for the sample).

import { el, displayDate } from "./ui.js";
import { firstLast } from "./names.js";
import { observationContext, openObservation } from "./observe.js";
import { openCycle } from "./cycledetail.js";

const columns = "id, kind, subject, body, sender_name, observation_external_id, cycle_id, created_at, read_at, districts(name, tea_number)";
let messages = [];
let loadedFor = null;

/// Downloads the newest messages; `onChange` re-renders (the sidebar's unread count).
export async function loadInbox(onChange) {
  const { supabase, personID } = observationContext();
  if (!supabase || !personID()) { messages = []; return; }
  const { data, error } = await supabase.from("messages").select(columns).is("deleted_at", null)
    .order("created_at", { ascending: false }).limit(300);
  if (!error) {
    messages = data ?? [];
    loadedFor = personID();
    onChange?.();
  }
}

export function unreadCount() {
  return messages.filter((m) => !m.read_at).length;
}

async function setRead(message, read) {
  if (!!message.read_at === read) return;
  message.read_at = read ? new Date().toISOString() : null;
  await observationContext().supabase.from("messages").update({ read_at: message.read_at }).eq("id", message.id);
}

async function remove(message) {
  messages = messages.filter((m) => m.id !== message.id);
  await observationContext().supabase.from("messages").update({ deleted_at: new Date().toISOString() }).eq("id", message.id);
}

/// Today: the time; this week: the weekday; older: the date.
function when(date) {
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (now - date < 6 * 86400000) return date.toLocaleDateString(undefined, { weekday: "long" });
  return displayDate(date);
}

const sender = (m) => (m.sender_name ? firstLast(m.sender_name) : "Observation Hub");

export function inboxPage({ data, rerender, header = null }) {
  const page = el("div");
  if (header) page.append(header);
  if (loadedFor !== observationContext().personID()) {
    loadInbox(rerender);
    page.append(el("section", { className: "card" }, el("p", { className: "muted" }, "Loading messages…")));
    return page;
  }
  page.append(el("div", { className: "page-actions" },
    el("button", { type: "button", className: "secondary", onClick: () => loadInbox(rerender) }, "Refresh"),
    el("button", { type: "button", className: "secondary", disabled: unreadCount() === 0, onClick: async () => {
      const unread = messages.filter((m) => !m.read_at);
      const now = new Date().toISOString();
      for (const m of unread) m.read_at = now;
      await observationContext().supabase.from("messages").update({ read_at: now }).in("id", unread.map((m) => m.id));
      rerender();
    } }, "Mark All as Read")));
  if (!messages.length) {
    page.append(el("section", { className: "card" }, el("h3", {}, "No Messages"),
      el("p", { className: "muted" }, "Messages arrive here when an observation of you is released, or someone assigns you a follow-up.")));
    return page;
  }
  page.append(el("section", { className: "card inbox" }, el("ul", { className: "inbox-list" }, messages.map((m) => {
    const date = new Date(m.created_at);
    return el("li", { className: m.read_at ? "read" : "unread" },
      el("button", { type: "button", className: "row-button inbox-row", onClick: () => openMessage(m, { data, rerender }) },
        el("span", { className: "dot", "aria-hidden": "true" }),
        el("span", { className: "inbox-text" },
          el("span", { className: "inbox-top" }, el("strong", {}, sender(m)), el("span", { className: "muted" }, when(date))),
          el("span", { className: "inbox-subject" }, m.subject),
          el("span", { className: "muted inbox-body" }, m.body)),
        el("span", { className: "visually-hidden" }, m.read_at ? "" : "Unread")),
      el("span", { className: "inbox-actions" },
        el("button", { type: "button", className: "link", onClick: async () => { await setRead(m, !m.read_at); rerender(); } }, m.read_at ? "Mark as Unread" : "Mark as Read"),
        el("button", { type: "button", className: "link destructive", onClick: async () => { await remove(m); rerender(); } }, "Remove")));
  }))));
  return page;
}

/// One message in a window: marks it read, and offers its observation or feedback cycle.
async function openMessage(m, { data, rerender }) {
  await setRead(m, true);
  rerender();
  const observation = m.observation_external_id ? [...data.observations, ...data.drafts].find((o) => o.id === m.observation_external_id) : null;
  const cycle = m.cycle_id ? data.cycles.find((raw) => raw.cycle?.id === m.cycle_id) : null;
  const node = el("dialog", { className: "observation-sheet" });
  const close = () => { node.close(); node.remove(); };
  const changed = async () => { await observationContext().changed(); };
  node.append(...[
    el("h3", {}, m.subject),
    el("dl", { className: "facts" },
      el("dt", {}, "From"), el("dd", {}, sender(m)),
      el("dt", {}, "Sent"), el("dd", {}, new Date(m.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })),
      ...(m.districts?.name ? [el("dt", {}, "District"), el("dd", {}, m.districts.name)] : [])),
    el("p", { className: "prewrap" }, m.body),
    m.kind === "follow_up_assigned" ? el("p", { className: "muted" }, "Reassign it in the feedback cycle: Assigned To lists the district's observers and instructional coaches.") : null,
    el("div", { className: "dialog-buttons" },
      el("button", { type: "button", className: "link", onClick: async () => { await setRead(m, false); close(); rerender(); } }, "Mark as Unread"),
      observation ? el("button", { type: "button", className: "secondary", onClick: () => { close(); openObservation(observation); } }, "Open Observation") : null,
      cycle ? el("button", { type: "button", className: "secondary", onClick: () => { close(); openCycleFor(cycle, data, changed); } }, "Open Feedback Cycle") : null,
      cycle ? el("button", { type: "button", className: "secondary", onClick: () => { close(); openCycleFor(cycle, data, changed); } }, "Reassign Follow-Up…") : null,
      el("button", { type: "button", onClick: close }, "Done")),
  ].filter(Boolean));
  node.addEventListener("cancel", close);
  document.body.append(node);
  node.showModal();
}

async function openCycleFor(raw, data, changed) {
  const { cycleRecord, cycleStatus } = await import("./cycles.js");
  const { holidayDays } = await import("./metrics.js");
  const record = cycleRecord(raw, data.settings);
  record.status = cycleStatus(record, holidayDays(data.settings));
  openCycle(record, { data, changed });
}
