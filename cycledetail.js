// Feedback Cycles › Action Required and one cycle's window (the app's ActionRequiredCard and
// CycleDetailView): the person's open cycles, and for a cycle who it's assigned to, the Feedback
// Given date, the follow-up (an observation, or just a date), and private notes. The assignee,
// the observer, and district admins change it; saving writes to Observation Hub.

import { el, displayDate, cycleBadge, showNote, doneNote } from "./ui.js";
import { displayName } from "./names.js";
import { observationContext, sheet, factRows, sectionTitle, group } from "./observe.js";
import { firstLast } from "./names.js";
import { personLabel } from "./cycles.js";
import { sameID, isoDay, schoolYearDates, dateProblem } from "./helpers.js";

const day = (date) => (date ? displayDate(date) : "");

/// Whether the cycle is this person's to work on: assigned to them, or from their observation.
export function isMine(cycle, personID) {
  return !!cycle && (sameID(cycle.assignedTo, personID) || sameID(cycle.observerPersonID, personID));
}

/// A cycle from the district's tracker sheet, as the sheet has it (the app's UploadedCycleView).
/// It's only looked at here: changes are made in the sheet, which an admin uploads again.
export function openUploadedCycle(record) {
  const { dialog, header } = sheet(firstLast(record.teacher) || "Feedback Cycle", "uploaded-cycle-title");
  const facts = (rows) => factRows(rows.filter(([, value]) => value != null).map(([title, value]) => [title, value || "Not Set"]));
  dialog.append(header, el("div", { className: "observation-body" },
    el("div", { className: "cycle-summary" },
      el("div", { className: "cycle-summary-top" },
        el("span", { className: "cycle-step" }, record.actionStep || "No Action Step"),
        record.status ? cycleBadge(record.status) : null),
      record.category ? el("div", { className: "muted small" }, record.category) : null),
    facts([["Teacher", record.teacher], ["Campus", record.campus], ["Observer", record.observer], ["Observed", day(record.observationDate)],
      ["Grade", record.grade || null], ["Subject", record.subject || null], ["Class Period", record.classPeriod || null],
      ["Feedback", day(record.feedbackDate)], ["Follow-Up", day(record.followUpDate)], ["Progress in the Sheet", record.progress || null]]),
    el("p", { className: "group-footer" }, "From the district's tracker sheet. To change it, change the sheet and upload it again."),
    ...(record.notes ? [sectionTitle("Notes in the Sheet"), group(el("div", { className: "group-row prewrap" }, record.notes)),
      el("p", { className: "group-footer" }, "Only the district's admins see these.")] : [])));
  document.body.append(dialog);
  dialog.showModal();
}

/// The person's open cycles, oldest first, as a card (nothing when there are none).
export function actionRequiredCard(records, { data, changed }) {
  const me = observationContext().personID();
  const mine = records.filter((r) => r.cycle && r.status !== "Complete" && isMine(r.cycle, me))
    .sort((a, b) => (a.observationDate?.getTime() ?? 0) - (b.observationDate?.getTime() ?? 0));
  if (!mine.length) return null;
  // The oldest five until Show All, like the app, so the card doesn't push the charts down.
  const limit = 5;
  let showsAll = false;
  const list = el("ul", { className: "previous-steps action-required" });
  const toggle = el("button", { type: "button", className: "link show-all", onClick: () => { showsAll = !showsAll; fill(); } });
  function fill() {
    const shown = showsAll ? mine : mine.slice(0, limit);
    list.replaceChildren(...shown.map((r) => el("li", {},
      el("button", { type: "button", className: "row-button", onClick: () => openCycle(r, { data, changed }) },
        el("div", {}, el("strong", {}, r.teacher || r.cycle.teacherEmployeeID),
          el("div", { className: "muted" }, [r.actionStep, day(r.observationDate)].filter(Boolean).join(" · "))),
        cycleBadge(r.status)))));
    toggle.textContent = showsAll ? "▴ Show Fewer" : `▾ Show All ${mine.length.toLocaleString()}`;
    toggle.setAttribute("aria-expanded", String(showsAll));
  }
  fill();
  return el("section", { className: "card" },
    el("h3", {}, "Action Required"),
    el("p", { className: "muted" }, "Feedback cycles assigned to you, or from your observations, that aren't complete."),
    list,
    ...(mine.length > limit ? [toggle] : []));
}

/// One cycle in a window.
export async function openCycle(record, { data, changed }) {
  const context = observationContext();
  const cycle = record.cycle;
  const me = context.personID();
  // Viewing as someone: only looked at, and the notes (which stay private) say so.
  const viewOnly = !!context.access().viewOnly;
  const canEdit = !viewOnly && (isMine(cycle, me) || context.access().isAdmin);
  const district = context.district?.();
  const status = el("p", { className: "muted", role: "status" });

  const assigneeNames = new Map();
  // Assigned To: observers and instructional coaches in the district.
  const assigned = el("select", { disabled: !canEdit, "aria-label": "Assigned To" }, el("option", { value: cycle.assignedTo ?? "" }, "Loading…"));
  if (district) {
    context.supabase.rpc("follow_up_people", { p_district: district.id }).then(({ data: people }) => {
      const list = people ?? [];
      for (const p of list) assigneeNames.set(p.person_id, p.name);
      assigned.replaceChildren(
        ...(cycle.assignedTo ? [] : [el("option", { value: "", selected: true }, "Unassigned")]),
        ...list.map((p) => el("option", { value: p.person_id, selected: sameID(p.person_id, cycle.assignedTo) },
          sameID(p.person_id, me) ? `Me (${displayName(p.name)})` : displayName(p.name))),
        ...(cycle.assignedTo && !list.some((p) => sameID(p.person_id, cycle.assignedTo)) ? [el("option", { value: cycle.assignedTo, selected: true }, sameID(cycle.assignedTo, me) ? "Me" : personLabel(cycle.assignedTo, data))] : []));
    });
  }

  // Feedback Given: the date and how (In Person or By Email).
  const dates = schoolYearDates();
  const feedbackOn = el("input", { type: "date", min: dates.min, max: dates.max, value: cycle.feedbackOn ?? isoDay(new Date()), disabled: !canEdit, "aria-label": "Feedback Given On" });
  const feedbackGiven = el("input", { type: "checkbox", checked: !!cycle.feedbackOn, disabled: !canEdit, "aria-label": "Feedback Given" });
  let method = cycle.feedbackOn ? cycle.feedbackMethod ?? null : null;
  const methodControl = el("div", { className: "segmented", role: "radiogroup", "aria-label": "How the feedback was given" },
    [["in_person", "In Person"], ["email", "By Email"]].map(([value, label]) => el("label", {},
      el("input", { type: "radio", name: `feedback-method-${cycle.id}`, value, checked: method === value, disabled: !canEdit, onChange: () => { method = value; } }),
      el("span", {}, label))));
  const feedbackDateRow = el("div", { className: "group-row inline" }, el("span", {}, "Given On"), feedbackOn);
  const methodRow = el("div", { className: "group-row inline" }, el("span", {}, "How"), methodControl);
  const syncFeedback = () => { feedbackDateRow.hidden = !feedbackGiven.checked; methodRow.hidden = !feedbackGiven.checked; };
  feedbackGiven.addEventListener("change", syncFeedback);
  syncFeedback();

  // Follow-up: not yet, a date only, or one of the teacher's later observations.
  const later = data.observations.filter((o) => o.employeeID === cycle.teacherEmployeeID && o.id !== cycle.observationID && o.rowID
    && (!record.observationDate || (o.date && o.date >= record.observationDate)))
    .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
  const currentFollowUp = cycle.followUpRowID ? `obs:${cycle.followUpRowID}` : cycle.followUpOn ? "date" : "";
  const followUp = el("select", { disabled: !canEdit, "aria-label": "Follow-Up" },
    el("option", { value: "", selected: currentFollowUp === "" }, "Not Yet"),
    el("option", { value: "date", selected: currentFollowUp === "date" }, "Date Only"),
    later.map((o) => el("option", { value: `obs:${o.rowID}`, selected: currentFollowUp === `obs:${o.rowID}` },
      `Observation: ${day(o.date)} · ${o.observer}`)));
  const followUpOn = el("input", { type: "date", min: dates.min, max: dates.max, value: cycle.followUpOn ?? isoDay(new Date()), disabled: !canEdit, "aria-label": "Followed Up On" });
  const syncFollowUp = () => { followUpOn.hidden = followUp.value !== "date"; };
  followUp.addEventListener("change", syncFollowUp);
  syncFollowUp();

  // Notes: yours to edit; others' (admins see everyone's) to read.
  const mineNote = cycle.notes.find((n) => sameID(n.authorID, me))?.body ?? "";
  const note = el("textarea", { rows: 4, value: mineNote, disabled: !canEdit, "aria-label": "Your Notes" });
  const others = cycle.notes.filter((n) => !sameID(n.authorID, me));

  // Laid out like the observation window: a title bar, a summary, then grouped sections.
  const { dialog: node, close, header } = sheet(firstLast(record.teacher) || "Feedback Cycle", `cycle-title-${cycle.id}`);
  // Editing has Cancel and Save at the bottom; read-only keeps the title bar's Done.
  if (canEdit) header.querySelector("button").remove();
  const summary = el("div", { className: "cycle-summary" },
    el("div", { className: "cycle-summary-top" },
      el("span", { className: "cycle-step" }, record.actionStep || cycle.actionStep),
      record.status ? cycleBadge(record.status) : null),
    record.category ? el("div", { className: "muted small" }, record.category) : null);
  const body = el("div", { className: "observation-body" },
    summary,
    factRows([["Teacher", record.teacher || cycle.teacherEmployeeID], ["Campus", record.campus], ["Observer", record.observer],
      ["Observed", day(record.observationDate)]].filter(([, v]) => v)),
    sectionTitle("Assigned To"),
    group(el("div", { className: "group-row" }, assigned)),
    el("p", { className: "group-footer" }, "Observers and instructional coaches in the district can be given the follow-up."),
    sectionTitle("Feedback"),
    group(el("label", { className: "group-row inline check" }, el("span", {}, "Feedback Given"), feedbackGiven), feedbackDateRow, methodRow),
    el("p", { className: "group-footer" }, "In Person or By Email, so the district can see how often feedback is given face to face."),
    sectionTitle("Follow-Up"),
    group(el("div", { className: "group-row" }, followUp), el("div", { className: "group-row inline", hidden: true }, el("span", {}, "Followed Up On"), followUpOn)),
    el("p", { className: "group-footer" }, "Choose the observation that followed up, or just the date. A new observation of this teacher also offers to complete this cycle. The cycle is complete with feedback given and a follow-up."),
    sectionTitle("Notes"),
    viewOnly ? null : group(el("div", { className: "group-row" }, note), ...others.map((n) => el("div", { className: "group-row prewrap" }, n.body))),
    el("p", { className: "group-footer" }, viewOnly ? "Private notes aren't shown while you're viewing as someone else." : "🔒 Private: only the writer and the district's admins see these."),
    status,
    el("div", { className: "dialog-buttons" },
      el("button", { type: "button", className: "secondary", onClick: () => close() }, canEdit ? "Cancel" : "Done"),
      canEdit ? el("button", { type: "button", onClick: save }, "Save") : null));
  // The follow-up date row shows only for Date Only.
  const followUpDateRow = followUpOn.parentElement ?? null;
  const syncFollowUpRow = () => { if (followUpDateRow) followUpDateRow.hidden = followUp.value !== "date"; };
  followUp.addEventListener("change", syncFollowUpRow);
  syncFollowUpRow();
  node.append(header, body);
  document.body.append(node);
  node.showModal();

  async function save() {
    if (!district) { status.textContent = "Open one district to save feedback cycles."; return; }
    const problem = (feedbackGiven.checked ? dateProblem(feedbackOn.value, dates, cycle.feedbackOn) : null)
      ?? (followUp.value === "date" ? dateProblem(followUpOn.value, dates, cycle.followUpOn) : null);
    if (problem) { status.textContent = problem; return; }
    status.textContent = "Saving…";
    const changes = {
      feedback_on: feedbackGiven.checked && feedbackOn.value ? feedbackOn.value : null,
      feedback_method: feedbackGiven.checked && feedbackOn.value ? method : null,
      ...(assigned.value && !sameID(assigned.value, cycle.assignedTo) ? { assigned_to: assigned.value } : {}),
    };
    if (followUp.value.startsWith("obs:")) {
      const rowID = followUp.value.slice(4);
      const observation = later.find((o) => o.rowID === rowID);
      changes.follow_up_observation_id = rowID;
      changes.follow_up_on = observation?.date ? isoDay(observation.date) : null;
    } else {
      changes.follow_up_observation_id = null;
      changes.follow_up_on = followUp.value === "date" && followUpOn.value ? followUpOn.value : null;
    }
    const { error } = await context.supabase.from("feedback_cycles").update(changes).eq("id", cycle.id);
    if (error) { status.textContent = `Couldn't save: ${error.message}`; return; }
    if (note.value.trim() !== mineNote.trim() && me) {
      const noteError = await saveNote(context.supabase, { cycleID: cycle.id, district: district.id, author: me, body: note.value });
      if (noteError) { status.textContent = `Couldn't save the note: ${noteError.message}`; return; }
    }
    close();
    // What changed most: complete now, a new assignee, or just saved (the app's ActionNotes.cycle).
    const name = firstLast(record.teacher);
    if (changes.feedback_on && changes.follow_up_on && !(cycle.feedbackOn && cycle.followUpOn)) doneNote("Feedback cycle", name, "complete");
    else if (changes.assigned_to) showNote(sameID(changes.assigned_to, me) ? "Follow-up assigned to you" : `Follow-up assigned to ${firstLast(assigneeNames.get(changes.assigned_to) ?? "") || "someone new"}`, { done: true });
    else doneNote("Feedback cycle", name, "saved");
    await changed();
  }
}

/// This person's private note on a cycle (the app's CycleService.saveNote: one per cycle per writer).
async function saveNote(supabase, { cycleID, district, author, body }) {
  const { rowID } = await import("./entryform.js");
  const id = await rowID("cycle-note", district, `${String(cycleID).toUpperCase()}|${String(author).toUpperCase()}`);
  const text = body.trim();
  const result = text
    ? await supabase.from("private_notes").upsert({ id, district_id: district, deleted_at: null, target_kind: "feedback_cycle", target_id: cycleID, author_id: author, body: text }, { onConflict: "id" })
    : await supabase.from("private_notes").update({ deleted_at: new Date().toISOString() }).eq("id", id);
  return result.error ?? null;
}
