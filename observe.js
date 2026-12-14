// My Observations and one observation's details (the app's MyObservationsView and
// ObservationDetailView). Observers list the observations they entered (drafts, not released,
// released); teachers see their own classroom's once released. Opening an observation shows its
// scores, action step, feedback, and (for those the database lets read them) private notes;
// district admins, and an observer for their own, release it to the teacher here.

import { el, table } from "./ui.js";
import { format, lookFors, observationMetrics } from "./metrics.js";
import { documentState } from "./docstatus.js";
import { firstLast } from "./names.js";
import { showEntryForm } from "./entryform.js";

/// The observation open in the form (a new one, or the observer's draft or submitted one).
let editing = null;

/// Set by app.js: the database client, the signed-in person's ID, their access in the shown
/// district, and a refresh after a change.
let context = { supabase: null, personID: () => null, access: () => ({}), changed: async () => {} };

export function configureObservations(values) {
  context = { ...context, ...values };
}

/// The database client, person, access, and district, for the other observation pages.
export function observationContext() {
  return context;
}

const formTitles = { "Content Agnostic": "Content Agnostic", Math: "Math", Comprehension: "RLA: Comprehension", "Foundational Skills": "RLA: K-3 Foundational Skills" };
const sameID = (a, b) => a != null && b != null && String(a).toLowerCase() === String(b).toLowerCase();
const day = (date) => date?.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) ?? "";
const fromSeconds = (seconds) => (seconds == null ? null : new Date(seconds * 1000));

/// Whether the teacher can see it (the app's isReleasedToTeacher).
export function isReleasedToTeacher(o) {
  if (o.entry) return o.entry.status === "released";
  return documentState(o) !== "notReleased";
}

// MARK: My Observations

export function myObservationsPage({ data, rerender }) {
  const access = context.access();
  const me = context.personID();
  const page = el("div");
  const district = context.district?.();
  const canEnter = access.isObserver && district != null && me != null;
  if (editing && canEnter) {
    showEntryForm(page, {
      data, supabase: context.supabase, district, personID: me, observer: context.personName?.() ?? "",
      existing: editing.record, privateNotes: editing.privateNotes,
      done: async (changed) => {
        editing = null;
        if (changed) await context.changed(); else rerender();
      },
    });
    return page;
  }
  editing = null;
  if (canEnter) {
    page.append(el("div", { className: "page-actions" },
      el("button", { type: "button", onClick: () => { editing = { record: null, privateNotes: "" }; rerender(); } }, "+ New Observation")));
  }
  /// Opens an entered observation: the form while it can change, else its details.
  const open = async (o) => {
    if (!canEnter || !o.entry || o.entry.status === "released" || !sameID(o.entry.observerPersonID, me)) return openObservation(o);
    const { data: notes } = o.rowID
      ? await context.supabase.from("private_notes").select("body").eq("target_kind", "observation").eq("target_id", o.rowID).is("deleted_at", null)
      : { data: [] };
    const { notes: feedback, ...record } = o.raw ?? {};
    editing = { record: { ...record, notes: "" }, privateNotes: (notes ?? []).map((n) => n.body).join("\n\n") };
    rerender();
  };
  const entered = access.isObserver
    ? [...data.drafts, ...data.observations].filter((o) => o.entry && sameID(o.entry.observerPersonID, me)) : [];
  const mine = new Set(access.teacherEmployeeIDs ?? []);
  const ofMyClassroom = access.isTeacher
    ? data.observations.filter((o) => mine.has(o.employeeID) && isReleasedToTeacher(o)) : [];
  const newest = (a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0) || String(b.beginTime).localeCompare(String(a.beginTime));

  if (!entered.length && !ofMyClassroom.length) {
    page.append(el("section", { className: "card" },
      el("h3", {}, "No Observations Yet"),
      el("p", { className: "muted" }, access.isObserver
        ? "Observations you enter are listed here. Drafts are saved as you go, and teachers see an observation only after you release it."
        : "Observations of your classroom appear here after your observer releases them.")));
    return page;
  }
  const rows = (list, title) => list.sort(newest).map((o) => ({
    cells: [title(o), day(o.date), formTitles[o.form] ?? o.form, o.school, format.score(observationMetrics([o]).average)],
    sort: [title(o), o.date?.getTime() ?? 0, o.form, o.school, observationMetrics([o]).average ?? -1],
    onSelect: () => open(o),
    hint: "Opens the observation",
  }));
  const columns = (first) => [{ title: first }, { title: "Date" }, { title: "Form" }, { title: "Campus" }, { title: "Average", numeric: true }];
  if (ofMyClassroom.length) {
    page.append(el("section", { className: "card" }, el("h3", {}, "Observations of Your Classroom"),
      el("p", { className: "muted" }, "Released to you by your observers: scores, action steps, and feedback."),
      table(columns("Observer"), rows(ofMyClassroom, (o) => o.observer))));
  }
  const sections = [
    ["draft", "Drafts", "Only you and your district's admins see drafts, and they count nowhere until submitted."],
    ["submitted", "Not Released", "These count on the dashboards. Teachers see them after you release them."],
    ["released", "Released", "The teacher can see these. A released observation can't be changed."],
  ];
  for (const [status, title, note] of sections) {
    const list = entered.filter((o) => o.entry.status === status);
    if (!list.length) continue;
    page.append(el("section", { className: "card" }, el("h3", {}, title), el("p", { className: "muted" }, note),
      table(columns("Teacher"), rows(list, (o) => o.teacher || "No Teacher Chosen"))));
  }
  return page;
}

// MARK: One observation

/// District admins release imported ones (and anyone's submitted entries); observers their own.
function canRelease(o) {
  const access = context.access();
  if (!o.rowID || isReleasedToTeacher(o)) return false;
  if (o.entry) return o.entry.status === "submitted" && (access.isAdmin || (access.isObserver && sameID(o.entry.observerPersonID, context.personID())));
  return !!access.isAdmin;
}

function releaseText(o) {
  if (o.entry) {
    if (o.entry.status === "draft") return "Draft";
    if (o.entry.status === "submitted") return "Not Yet";
    return day(fromSeconds(o.entry.releasedAt)) || "Yes";
  }
  if (o.releasedInApp != null) return `${day(fromSeconds(o.releasedInApp))} (in Observation Hub)`;
  return isReleasedToTeacher(o) ? "Yes" : "Not Yet";
}

/// "01:20:37 PM" → "1:20 PM".
function shortTime(text) {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)$/i.exec(String(text ?? "").trim());
  return match ? `${Number(match[1])}:${match[2]} ${match[3].toUpperCase()}` : text ?? "";
}

/// Opens an observation in a dialog over the page.
export function openObservation(o) {
  const dialog = el("dialog", { className: "observation-sheet", "aria-labelledby": "observation-title" });
  const close = () => { dialog.close(); dialog.remove(); };
  const body = el("div", { className: "observation-body" });
  const details = [
    ["Teacher", o.teacher], ["Observer", o.observer], ["Campus", o.school], ["Date", o.date?.toLocaleDateString(undefined, { dateStyle: "long" })],
    ["Time", [o.beginTime, o.endTime].map(shortTime).filter(Boolean).join(" – ")], ["Grade", o.grade], ["Subject", o.subject],
    ["Form", formTitles[o.form] ?? o.form], ["Average", format.score(observationMetrics([o]).average)], ["Released to Teacher", releaseText(o)],
  ].filter(([, value]) => value);
  body.append(el("dl", { className: "facts" }, details.flatMap(([title, value]) => [el("dt", {}, title), el("dd", {}, value)])));

  const categories = [...new Set(lookFors.map((l) => l.category))];
  for (const category of categories) {
    const scored = lookFors.filter((l) => l.category === category && o.scoreLabels?.[l.name] != null);
    if (!scored.length) continue;
    body.append(el("h4", {}, category),
      el("dl", { className: "facts" }, scored.flatMap((l) => [el("dt", {}, l.name), el("dd", { className: "number" }, o.scoreLabels[l.name])])));
  }
  const steps = [...o.actionSteps.map((s) => s.name), ...(o.nextActionStep ? [o.nextActionStep] : [])];
  if (steps.length) body.append(el("h4", {}, steps.length === 1 ? "Next Action Step" : "Action Steps"), el("ul", {}, steps.map((s) => el("li", {}, s))));
  if (o.entry?.stepHow && o.actionSteps.length) body.append(el("p", { className: "prewrap" }, el("strong", {}, "How: "), o.entry.stepHow));
  if (o.notes) body.append(el("h4", {}, "Feedback to Teacher"), el("p", { className: "prewrap" }, o.notes));

  // Private notes, only for those the database lets read them (the observer and the district's admins).
  const notes = el("div");
  body.append(notes);
  if (o.rowID && context.supabase) {
    context.supabase.from("private_notes").select("body").eq("target_kind", "observation").eq("target_id", o.rowID).is("deleted_at", null)
      .then(({ data }) => {
        const text = (data ?? []).map((n) => n.body).filter(Boolean).join("\n\n");
        if (text) notes.replaceChildren(el("h4", {}, "Observation Notes"), el("p", { className: "prewrap" }, text),
          el("p", { className: "muted" }, "🔒 Private: only the observer and the district's admins see these."));
      });
  }

  // The feedback cycle this observation started: who it's assigned to, where it stands, and a way to open it.
  const data = context.data?.();
  const rawCycle = o.rowID ? (data?.cycles ?? []).find((c) => sameID(c.cycle?.observationRowID, o.rowID)) : null;
  if (rawCycle && data) {
    const cycleHost = el("div");
    body.append(cycleHost);
    import("./cycles.js").then(({ cycleRecord, cycleStatus, assigneeName }) => import("./metrics.js").then(({ holidayDays }) => {
      const record = cycleRecord(rawCycle, data.settings);
      record.status = cycleStatus(record, holidayDays(data.settings), new Date());
      const facts = [["Assigned To", assigneeName(record, data)], ["Status", record.status],
        ["Feedback Given", record.feedbackDate ? day(record.feedbackDate) : "Not Yet"], ["Follow-Up", record.followUpDate ? day(record.followUpDate) : "Not Yet"]];
      cycleHost.replaceChildren(el("h4", {}, "Feedback Cycle"),
        el("dl", { className: "facts" }, facts.flatMap(([title, value]) => [el("dt", {}, title), el("dd", {}, value)])),
        el("button", { type: "button", className: "secondary", onClick: async () => {
          const { openCycle } = await import("./cycledetail.js");
          openCycle(record, { data, changed: context.changed });
        } }, "Open Feedback Cycle…"),
        el("p", { className: "muted small" }, "Who gives the feedback and the follow-up for this observation's action step. The person it's assigned to, the observer, and district admins can change it."));
    }));
  }

  const status = el("p", { className: "muted", role: "status" });
  const buttons = el("div", { className: "dialog-buttons" });
  if (canRelease(o)) {
    body.append(el("p", { className: "muted" }, o.entry
      ? "The teacher will see it after you release it. A released observation can't be changed."
      : "The observation system's export says this observation isn't viewable yet. Releasing it here shows it to the teacher in Observation Hub, and it stays released whatever later uploads say."));
    const release = el("button", { type: "button", className: "secondary", onClick: async () => {
      if (!confirm(`Release this observation to ${firstLast(o.teacher) || "the teacher"}? They'll see the scores, action step, and feedback. Private notes stay private.`)) return;
      release.disabled = true;
      status.textContent = "Releasing…";
      const error = await releaseObservation(o);
      if (error) {
        status.textContent = `Couldn't release it: ${error.message ?? error}`;
        release.disabled = false;
        return;
      }
      close();
      // With an action step there's a feedback cycle: ask whether the feedback was given.
      if (o.actionSteps.length || o.nextActionStep) await askFeedbackGiven(o);
      await context.changed();
    } }, "Release to Teacher…");
    buttons.append(release);
  }
  // District admins delete any observation, even a released one; an observer deletes their own
  // until it's released.
  const ownUnreleased = o.entry && o.entry.status !== "released" && sameID(o.entry.observerPersonID, context.personID());
  if (o.rowID && (context.access().isAdmin || ownUnreleased)) {
    const remove = el("button", { type: "button", className: "secondary destructive", onClick: async () => {
      const warning = o.entry
        ? "Delete this observation? It's deleted from Observation Hub for everyone, the teacher included, with its private notes. This can't be undone."
        : "Delete this observation? It's deleted from Observation Hub for everyone, the teacher included. If a later upload still includes it, it comes back.";
      if (!confirm(warning)) return;
      remove.disabled = true;
      status.textContent = "Deleting…";
      const error = await deleteObservation(o);
      if (error) {
        status.textContent = `Couldn't delete it: ${error.message ?? error}`;
        remove.disabled = false;
        return;
      }
      close();
      await context.changed();
    } }, "Delete Observation…");
    buttons.prepend(remove);
  }
  buttons.append(el("button", { type: "button", onClick: close }, "Done"));
  dialog.append(el("h3", { id: "observation-title" }, firstLast(o.teacher) || "Observation"), body, status, buttons);
  dialog.addEventListener("cancel", close);
  dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); });
  document.body.append(dialog);
  dialog.showModal();
}

/// "Viewable on 12/07/2026", as the exports write a released observation's status.
function viewableOn(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `Viewable on ${pad(date.getMonth() + 1)}/${pad(date.getDate())}/${date.getFullYear()}`;
}

/// Releases an observation in Observation Hub (the app's store.release): an entered one becomes
/// released and locked; an imported one gets `releasedInApp`, which later uploads keep.
async function releaseObservation(o) {
  const now = new Date();
  const seconds = now.getTime() / 1000;
  const { notes, ...payload } = o.raw ?? {};
  const changes = { released: true };
  if (o.entry) {
    payload.entry = { ...payload.entry, status: "released", releasedAt: seconds };
    payload.documentStatus = viewableOn(now);
    changes.entry_status = "released";
  } else {
    payload.releasedInApp = seconds;
  }
  changes.payload = payload;
  const { error } = await context.supabase.from("observations").update(changes).eq("id", o.rowID).select("id").single();
  return error;
}

/// Deletes an observation (district admins): its row and private notes are marked deleted, so
/// every device and browser drops them at their next update.
export async function deleteObservation(o) {
  const now = new Date().toISOString();
  const { error } = await context.supabase.from("observations").update({ deleted_at: now }).eq("id", o.rowID).select("id").single();
  if (error) return error;
  const notes = await context.supabase.from("private_notes").update({ deleted_at: now })
    .eq("target_kind", "observation").eq("target_id", o.rowID).is("deleted_at", null);
  return notes.error ?? null;
}

/// After releasing: "Have you given this feedback to the teacher?" Yes records today as the
/// cycle's Feedback Given date (unless one is there); Not Yet leaves it for later.
function askFeedbackGiven(o) {
  return new Promise((resolve) => {
    const node = el("dialog", { className: "welcome" });
    const finish = async (given) => {
      node.close();
      node.remove();
      if (given && o.rowID) {
        const pad = (n) => String(n).padStart(2, "0");
        const today = new Date();
        await context.supabase.from("feedback_cycles")
          .update({ feedback_on: `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}` })
          .eq("observation_id", o.rowID).is("feedback_on", null);
      }
      resolve();
    };
    node.append(
      el("h3", {}, "Have you given this feedback to the teacher?"),
      el("p", { className: "muted" }, "If you have, today is recorded as the feedback cycle's Feedback Given date. If not, record it on Feedback Cycles when you do."),
      el("div", { className: "dialog-buttons" },
        el("button", { type: "button", className: "secondary", onClick: () => finish(false) }, "Not Yet"),
        el("button", { type: "button", onClick: () => finish(true) }, "Yes, Feedback Given Today")));
    node.addEventListener("cancel", () => finish(false));
    document.body.append(node);
    node.showModal();
  });
}
