// Observe › Inbox on the website (the app's InboxView): messages like email (sender, subject,
// date and time), newest first, unread in bold with a dot. Opening one marks it read and offers
// its observation or feedback cycle (where a follow-up is reassigned); each can be marked unread
// or removed. Read and unread are kept in Observation Hub (in the browser for the sample).
// Also Settings › Inbox (inboxSettingsCard): the Weekly Goal and Unreleased Observations
// reminders (the database writes them, 0044) and the messages that always arrive.

import { el, displayDate } from "./ui.js";
import { icon } from "./icons.js";
import { firstLast } from "./names.js";
import { observationContext, openObservation } from "./observe.js";
import { openCycle } from "./cycledetail.js";
import { saveYou, you } from "./settings.js";

const columns = "id, kind, subject, body, sender_name, observation_external_id, cycle_id, created_at, read_at, districts(name, tea_number)";
let messages = [];
let loadedFor = null;

/// Messages about feedback cycles, hidden for districts with cycles off (they come back with them).
const cycleKinds = new Set(["follow_up_assigned", "feedback_delayed", "follow_up_delayed"]);
function shownMessages() {
  const without = observationContext().withoutCycles?.() ?? new Set();
  return without.size ? messages.filter((m) => !(cycleKinds.has(m.kind) && without.has(m.districts?.tea_number))) : messages;
}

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
  return shownMessages().filter((m) => !m.read_at).length;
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

/// An icon beside a message; its tooltip names it, and screen readers also hear which message.
const actionButton = (label, symbol, m, onClick, extra = "") => el("button", { type: "button", className: `icon-button${extra}`,
  title: label, "aria-label": `${label}: ${m.subject}`, onClick }, icon(symbol));

let goToPage = () => {};

export function inboxPage({ data, rerender, header = null, openPage = null }) {
  if (openPage) goToPage = openPage;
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
      const unread = shownMessages().filter((m) => !m.read_at);
      const now = new Date().toISOString();
      for (const m of unread) m.read_at = now;
      await observationContext().supabase.from("messages").update({ read_at: now }).in("id", unread.map((m) => m.id));
      rerender();
    } }, "Mark All as Read")));
  const shown = shownMessages();
  if (!shown.length) {
    page.append(el("section", { className: "card" }, el("h3", {}, "No Messages"),
      el("p", { className: "muted" }, "New messages arrive here, such as when an observation of you is released, someone assigns you a follow-up, or a reminder is due.")));
    return page;
  }
  page.append(el("section", { className: "card inbox" }, el("ul", { className: "inbox-list" }, shown.map((m) => {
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
        actionButton(m.read_at ? "Mark as Unread" : "Mark as Read", m.read_at ? "mail" : "mail-open", m, async () => { await setRead(m, !m.read_at); rerender(); }),
        actionButton("Remove", "trash-2", m, async () => { await remove(m); rerender(); }, " destructive")));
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
    m.kind === "weekly_goal" || m.kind === "unreleased_observations"
      ? el("p", { className: "muted" }, "Turn this reminder off in Settings › Inbox.") : null,
    el("div", { className: "dialog-buttons" },
      el("button", { type: "button", className: "link", onClick: async () => { await setRead(m, false); close(); rerender(); } }, "Mark as Unread"),
      observation ? el("button", { type: "button", className: "secondary", onClick: () => { close(); openObservation(observation); } }, "Open Observation") : null,
      cycle ? el("button", { type: "button", className: "secondary", onClick: () => { close(); openCycleFor(cycle, data, changed); } }, "Open Feedback Cycle") : null,
      cycle ? el("button", { type: "button", className: "secondary", onClick: () => { close(); openCycleFor(cycle, data, changed); } }, "Reassign Follow-Up…") : null,
      m.kind === "unreleased_observations" ? el("button", { type: "button", className: "secondary", onClick: () => { close(); goToPage("thisWeek"); } }, "Open This Week") : null,
      m.kind === "weekly_goal" ? el("button", { type: "button", className: "secondary", onClick: () => { close(); goToPage("glance"); } }, "Open At a Glance") : null,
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

// MARK: Settings › Inbox

/// What each kind of message is (the app's InboxMessage.Kind title and about).
const kinds = {
  observation_released: ["Observation Released", "When an observation of you is released."],
  follow_up_assigned: ["Follow-Up Assigned", "When someone gives you a follow-up."],
  feedback_delayed: ["Feedback Delayed", "Weekday mornings, when a feedback cycle of yours has waited too long for feedback."],
  follow_up_delayed: ["Follow-Up Delayed", "Weekday mornings, when a feedback cycle of yours has waited too long for its follow-up."],
  bulk_change: ["Large Changes", "When someone deletes, removes, or changes a lot at once."],
  weekly_goal: ["Weekly Goal Reminder", "Thursday afternoons, when you're below your weekly observation goal."],
  unreleased_observations: ["Unreleased Observations Reminder", "Weekday mornings, when any of your observations has waited more than 5 school days to be released."],
};

/// The messages that always arrive, for these roles (the app's Kind.core).
function coreKinds(access, showsAll) {
  const list = [];
  if (access.isTeacher || showsAll) list.push("observation_released");
  if (access.makesCycles !== false && (!access.isTeacherOnly || showsAll)) list.push("follow_up_assigned", "feedback_delayed", "follow_up_delayed");
  if (access.isAdmin || showsAll) list.push("bulk_change");
  return list;
}

const defaults = { weekly_goal_reminder: true, unreleased_reminder: true, weekly_goal: null };

/// The person's saved choices in the shown district (the defaults when there are none).
async function loadInboxSettings() {
  const { supabase, district } = observationContext();
  const { data, error } = await supabase.from("inbox_settings").select("weekly_goal_reminder, unreleased_reminder, weekly_goal")
    .eq("district_id", district().id).limit(1);
  if (error) throw error;
  return { ...defaults, ...(data?.[0] ?? {}) };
}

async function saveInboxSettings(settings) {
  const { supabase, district } = observationContext();
  const { error } = await supabase.rpc("save_inbox_settings", {
    p_district: district().id, p_weekly_goal_reminder: settings.weekly_goal_reminder,
    p_unreleased_reminder: settings.unreleased_reminder, p_weekly_goal: settings.weekly_goal });
  if (error) throw error;
}

/// Saves a goal set on Settings › Your Name and Goal, for the reminder and other devices.
export async function saveGoal(goal) {
  if (isSampleDistrict() || !observationContext().personID()) return;
  try {
    const settings = await loadInboxSettings();
    if (settings.weekly_goal !== goal) await saveInboxSettings({ ...settings, weekly_goal: goal });
  } catch { /* the goal still shows in this browser */ }
}

/// Brings the goal saved in Observation Hub into this browser (set in the app or elsewhere).
export async function adoptGoal(rerender) {
  if (isSampleDistrict() || !observationContext().personID()) return;
  try {
    const { weekly_goal: goal } = await loadInboxSettings();
    if (goal && goal !== you().goal) { saveYou({ goal }); rerender?.(); }
  } catch { /* keep this browser's goal */ }
}

const isSampleDistrict = () => observationContext().district?.()?.id === "sample";

/// Settings › Inbox: the two reminders (switches), and the messages that always arrive.
export function inboxSettingsCard(districtName = null) {
  const access = observationContext().access() ?? {};
  const sample = isSampleDistrict();
  const card = el("section", { className: "card" });
  const status = el("p", { className: "muted small", role: "status" });
  const row = (kind, control = null) => el("li", {},
    control ? el("label", { className: "check" }, control, el("strong", {}, kinds[kind][0])) : el("strong", {}, kinds[kind][0]),
    el("span", { className: "muted" }, kinds[kind][1]));
  const always = el("div", { className: "setting" },
    el("h4", {}, "Always in Your Inbox"),
    el("ul", { className: "role-list" }, coreKinds(access, sample).map((kind) => row(kind))),
    el("p", { className: "muted small" }, access.makesCycles === false ? "These can't be turned off." : "These keep feedback cycles moving and your district's data safe, so they can't be turned off."));
  const draw = (settings, note = null) => {
    const reminders = access.isTeacherOnly && !sample ? null : el("div", { className: "setting" },
      el("h4", {}, districtName ? `Reminders in ${districtName}` : "Reminders"),
      el("ul", { className: "role-list" },
        [["weekly_goal", "weekly_goal_reminder"], ["unreleased_observations", "unreleased_reminder"]].map(([kind, key]) => row(kind,
          el("input", { type: "checkbox", checked: settings?.[key] ?? true, disabled: !settings || sample, onChange: async (e) => {
            const next = { ...settings, [key]: e.target.checked };
            try {
              await saveInboxSettings(next);
              Object.assign(settings, next);
              status.textContent = "Saved.";
            } catch (error) {
              e.target.checked = !e.target.checked;
              status.textContent = `Couldn't save your choice. ${error.message ?? ""}`;
            }
          } })))),
      el("p", { className: "muted small" }, note ?? "Reminders arrive in your Inbox here and in the app. The Weekly Goal reminder uses your weekly goal in Your Name and Goal."),
      status);
    card.replaceChildren(el("h3", {}, "Inbox"), reminders, always,
      el("p", { className: "muted small" }, "Nothing is emailed or sent as a notification: messages wait in your Inbox."));
  };
  if (sample) {
    draw(null, "In the sample, reminders aren't sent. Signed in to your district, they're on until you turn them off.");
  } else if (!observationContext().personID()) {
    draw(null, "Sign in to get reminders in your Inbox.");
  } else {
    draw(null, "Loading…");
    loadInboxSettings().then((settings) => draw(settings))
      .catch((error) => draw(null, `Couldn't load your reminder choices. ${error.message ?? ""}`));
  }
  return card;
}
