// Data Quality (district admins and super admins): the app's DataQualityView checks, grouped, each
// with what to do, and its fixing tools: Action Step Matching (`categoryMap.stepMatches`), Campus
// Matching (`campusMatches`), and Campus Grade Bands (`gradeBands`). Each fix saves just that
// setting (save_district_settings) and then rewrites the affected observations and T-TESS
// evaluations itself (merge_observation_upload / merge_ttess_upload, which leave unchanged rows
// alone), so every page and every device shows the correction at once, not only after an admin's
// app syncs. A district whose feedback cycles are Uploaded also gets the tracker sheet's checks:
// missing information, and teachers and observers whose names aren't certain (`teacherAliases`,
// `observerAliases`); matching one updates who sees its cycles (rematch_uploaded_cycles, 0053).

import { el, displayDate, card, info } from "./ui.js";
import { displayName } from "./names.js";
import { gradeBand } from "./metrics.js";
import { guideSteps, aliases } from "./guides.js";
import { normalize } from "./actionsteps.js";
import { correctObservation, campusMatcher } from "./exportreader.js";
import { comparable } from "./userlist.js";
import { hasNoScores } from "./data.js";
import { uploadsCycles } from "./remote.js";
import {
  similarity, missingInformation, uncertainTeachers, teachersByCampus, suggestedTeacher, unmatchedObservers, districtObservers, suggestedObserver, rematchCycles,
} from "./cyclesheet.js";

const bands = ["Elementary School", "Intermediate School", "Middle School", "Junior High School", "High School", "Other"];
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const guideKeys = new Map(guideSteps.map(([name, category]) => [normalize(name), { name, category }]));
const dateText = (seconds) => (seconds ? displayDate(new Date(seconds * 1000)) : "No date");

/// The guide step closest to a written one, when it's close enough to be a misspelling (≥ 0.75).
export function suggestedStep(key) {
  let best = null;
  for (const guideKey of guideKeys.keys()) {
    const ratio = similarity(key, guideKey);
    if (!best || ratio > best.ratio) best = { key: guideKey, ratio };
  }
  return best && best.ratio >= 0.75 ? best.key : null;
}

export function dataQualityPage({ supabase, district, data, changed, sample = false }) {
  const page = el("div");
  if (!district) {
    page.append(card("Data Quality", el("p", { className: "muted" }, "Choose one district in the sidebar to check its data.")));
    return page;
  }
  const status = el("p", { className: "muted", role: "status" });
  // Where the checks are drawn (first, since the campus check can finish before the page does).
  const list = el("div");
  const raw = data.settings.copies?.[0] ?? {};
  const observations = data.observations.filter((o) => !o.entry || o.entry.status !== "draft");
  const evaluations = data.ttess;
  const uploadedCycles = uploadsCycles(district) ? data.cycles : [];

  /// Saves one setting (fresh read, only that key), then rewrites what it changes.
  async function saveSetting(key, change, rewrite) {
    status.textContent = "Saving…";
    const { data: rows, error: readError } = await supabase.from("district_settings").select("settings").eq("district_id", district.id);
    if (readError) { status.textContent = `Couldn't read the settings: ${readError.message}`; return; }
    const current = rows?.[0]?.settings ?? {};
    const next = change(structuredClone(current[key] ?? null));
    const { error } = await supabase.rpc("save_district_settings", { p_district: district.id, p_set: { [key]: next }, p_remove: [] });
    if (error) { status.textContent = `Couldn't save: ${error.message}`; return; }
    const settings = { ...current, [key]: next };
    if (rewrite) {
      status.textContent = "Updating the observations…";
      const failure = await rewrite(settings);
      if (failure) { status.textContent = `Saved, but couldn't update every observation: ${failure.message ?? failure}`; return; }
    }
    if (uploadedCycles.length && ["campusMatches", "teacherAliases", "observerAliases"].includes(key)) {
      status.textContent = "Updating the feedback cycles…";
      const failure = await rematchCycles({ supabase, district, data, settings });
      if (failure) { status.textContent = `Saved, but couldn't update every feedback cycle: ${failure.message ?? failure}. An admin's app finishes it at its next sync.`; return; }
    }
    status.textContent = sample ? "Saved in this browser." : "Saved. Every page and device shows the change.";
    await changed();
  }

  /// Applies the current step and campus matches to the given observations and T-TESS evaluations
  /// (by external ID) and saves the ones that change.
  async function rewriteRows(settings, observationIDs, ttessIDs) {
    const campuses = (await supabase.from("campuses").select("id, name, tea_number").eq("district_id", district.id)).data ?? [];
    const campus = campuses.length ? campusMatcher(campuses, settings.campusMatches ?? {}) : null;
    const campusIDs = new Map(campuses.map((c) => [c.name, c.id]));
    const stepMatches = settings.categoryMap?.stepMatches ?? {};
    for (const [table, ids, fn, isTTESS] of [["observations", observationIDs, "merge_observation_upload", false], ["ttess_evaluations", ttessIDs, "merge_ttess_upload", true]]) {
      for (let start = 0; start < ids.length; start += 200) {
        const { data: found, error } = await supabase.from(table).select("id, external_id, source, campus_id, teacher_employee_id, observed_on, released, feedback_to_teacher, payload, removed_on")
          .eq("district_id", district.id).in("external_id", ids.slice(start, start + 200));
        if (error) return error;
        const rows = (found ?? []).filter((r) => r.source === "import" && !r.removed_on).map((r) => {
          const payload = isTTESS ? { ...r.payload, details: correctObservation(r.payload.details, { campus }) } : correctObservation(r.payload, { stepMatches, campus });
          const school = isTTESS ? payload.details.school : payload.school;
          return { id: r.id, external_id: r.external_id, campus_id: campusIDs.get(school) ?? r.campus_id, teacher_employee_id: r.teacher_employee_id,
            observed_on: r.observed_on, released: r.released, feedback_to_teacher: r.feedback_to_teacher ?? "", payload };
        });
        if (rows.length) { const saved = await supabase.rpc(fn, { p_district: district.id, p_rows: rows }); if (saved.error) return saved.error; }
      }
    }
    return null;
  }

  // MARK: The checks

  const checks = [];
  const add = (group, title, advice, items, tool = null) => checks.push({ group, title, advice, items, tool });
  const sorted = (list) => [...new Set(list)].sort(byName);

  add("Observations", "Observations Missing a Date", "Without a date these don't appear in any chart over time or date range. Fix them in your observation system and export again.",
    sorted(observations.filter((o) => !o.date).map((o) => `${o.teacher} · ${o.observer} · ${o.id}`)));
  add("Observations", "Observations Missing an Employee ID", "Without an Employee ID these teachers can't be matched to tiers, the new teacher list, or the roster.",
    sorted(observations.filter((o) => !o.employeeID).map((o) => `${o.teacher} · ${o.school || "No campus"}`)));
  add("Observations", "Observations Missing a Campus", "These are grouped as Not Set and can't be given to a campus's people.",
    sorted(observations.filter((o) => !o.school).map((o) => `${o.teacher} · ${o.observer}`)));

  // Action steps not in the guides (and not already matched).
  const unmatchedSteps = new Map();
  for (const o of observations) for (const step of o.actionSteps ?? []) {
    const key = normalize(step.name);
    if (step.writtenAs || guideKeys.has(key) || aliases[key]) continue;
    const found = unmatchedSteps.get(key) ?? { key, name: step.name, count: 0, ids: new Set() };
    found.count += 1; found.ids.add(o.id);
    unmatchedSteps.set(key, found);
  }
  const steps = [...unmatchedSteps.values()].sort((a, b) => byName(a.name, b.name));
  add("Observations", "Action Steps Not in the Guides", "These step names don't match a step in the Action Step Guides, usually a misspelling in the form. Match each to the step it means, and every page shows the guide's name. A step your district added on purpose can be left as it is.",
    steps.map((s) => `${s.name} · ${s.count === 1 ? "1 time" : `${s.count} times`}`), steps.length ? stepTool(steps) : null);
  add("Observations", "Observations With No Scores", "Every look-for is blank or N/A. They're left out of every page while Hide Unscored is on (Settings), so totals here can be lower than in other reports.",
    sorted(observations.filter(hasNoScores).map((o) => `${o.teacher} · ${o.observer} · ${dateText(o.raw?.date)}`)));
  add("T-TESS", "T-TESS Evaluations With No Ratings", "No dimension is rated. They're left out of every page while Hide Unscored is on (Settings).",
    sorted(evaluations.filter((e) => !Object.values(e.ratings ?? {}).some((v) => v >= 1 && v <= 5)).map((e) => `${e.teacher} · ${e.observer}`)));

  // The tracker sheet's names were typed by hand; cycles made from observations have the observation's own.
  if (uploadedCycles.length) {
    add("Feedback Cycles", "Feedback Cycle Records Missing Information", "These rows in the feedback cycle sheet are missing an observation date, observer, teacher, campus, or action step. Without them a record can't be matched, filtered, or given a status (no observation date shows as Observation Date Blank). Fill them in the sheet and upload it again.",
      missingInformation(uploadedCycles, data.settings));
    const teachers = uncertainTeachers(uploadedCycles, data);
    add("Feedback Cycles", "Feedback Cycle Records Without a Teacher", "The teacher's name in the feedback cycle sheet doesn't clearly mean one teacher at that campus (a last name alone, a misspelling, or two teachers with the name), so that teacher can't see it. Match each name to a teacher, or fix it in the sheet (Last, First) and upload it again.",
      teachers.map((t) => `${displayName(t.name)} · ${t.campus || "No campus"}`), teachers.length ? teacherTool(teachers) : null);
    const observers = unmatchedObservers(uploadedCycles, data);
    add("Feedback Cycles", "Feedback Cycle Observers Not Matched", "These observer names in the feedback cycle sheet don't match an observer in the observation data, so those observers may not see their cycles. Match them here.",
      observers.map((o) => o.name), observers.length ? observerTool(observers) : null);
    const matched = [...Object.entries(data.settings.teacherAliases ?? {}).map(([key, to]) => ["teacherAliases", key, to]),
      ...Object.entries(data.settings.observerAliases ?? {}).map(([key, to]) => ["observerAliases", key, to])];
    if (matched.length) checks.push({ group: "Feedback Cycles", title: "Names Already Matched", matched: true, items: [], advice: "", tool: matchedTool(matched) });
  }

  // Campuses in the Other grade band.
  const campusNames = sorted([...observations, ...evaluations].map((o) => o.school).filter(Boolean));
  const otherBand = campusNames.filter((c) => gradeBand(c, data.settings) === "Other");
  add("Campuses and People", "Campuses in the Other Grade Band", "These campus names don't say Elementary, Intermediate, Middle, Junior High, or High, so they're grouped as Other in Grade Band filters and charts. Choose a grade band for each.",
    otherBand, otherBand.length ? bandTool(otherBand) : null);
  add("Campuses and People", "Roster Campuses Not in the Data", "These campus names on the Teacher Roster don't match any campus in the observations, so those teachers won't line up with campus filters.",
    sorted(data.settings.roster.map((r) => r.campus).filter((c) => c && !campusNames.includes(c))));
  const observerNames = new Set([...observations, ...evaluations].map((o) => o.observer.toLowerCase()));
  add("Campuses and People", "Campus Leaders Not Found as Observers", "These leaders' names don't match any observer, so they count 0 on the Leader Board. Check the spelling on District Settings › Campus Leaders, or add a Name Correction.",
    sorted((raw.leaders ?? []).filter((l) => !l.personID && !observerNames.has(displayName(l.name).toLowerCase())).map((l) => `${displayName(l.name)} · ${l.campus}`)));
  const rawNames = new Set(observations.flatMap((o) => o.raw ? [[o.raw.staffLastName, o.raw.staffFirstName], [o.raw.evaluatorLastName, o.raw.evaluatorFirstName]] : [])
    .map(([last, first]) => [last, first].filter(Boolean).join(", ").toLowerCase()));
  add("Campuses and People", "Name Corrections Matching No One", "The original name isn't in the data anymore. Remove the correction on District Settings › Data Rules.",
    sorted(Object.entries(raw.nameCorrections ?? {}).filter(([key]) => !rawNames.has(key)).map(([key, to]) => `${key} → ${to}`)));

  // People made from uploads (Observation Hub districts; admins download them).
  const waiting = data.waitingPeople ?? [];
  if (!sample) {
    const items = (list) => list.map((p) => `${displayName(p.name)}${p.place ? ` · ${p.place}` : ""}${p.hasEmail ? " · Needs Activation" : ""}`);
    add("Campuses and People", "Observers Waiting for an Email", "These observers were made from uploaded observations, so their observations and feedback cycles are already linked to them, but they can't sign in. Add their emails on People (Add Emails…), or merge a misspelled name with Same Person As….",
      items(waiting.filter((p) => p.role !== "teacher")));
    add("Campuses and People", "Teachers Waiting for an Email", "These teachers came from uploaded observations or the roster. With an email they can see their own released observations. Add emails on People, or upload a user list.",
      items(waiting.filter((p) => p.role === "teacher")));
    add("Campuses and People", "Campus Leaders Not Linked to a Person", "These leaders count by name until their observations are linked to one person. If two people's observations use this name, merge them on People with Same Person As….",
      sorted((raw.leaders ?? []).filter((l) => !l.personID).map((l) => `${displayName(l.name)} · ${l.campus}`)));
  }

  // Campus names not matched to the district's TEA campuses (filled in once the campuses load).
  const campusCheck = { group: "Campuses and People", title: "Campus Names Not Matched to TEA Campuses",
    advice: "These campus names in your files don't read like any of your district's campuses. Match each to the campus it means, and every page uses the official name. A name that isn't a campus, like a district office, can be left as written.",
    items: null, tool: null };
  checks.push(campusCheck);

  // MARK: Tools

  function stepTool(list) {
    const options = [...guideKeys.entries()].sort((a, b) => byName(a[1].name, b[1].name));
    return el("div", { className: "dq-tool" }, list.map((s) => {
      const suggestion = suggestedStep(s.key);
      const select = el("select", { "aria-label": `Guide step for ${s.name}` },
        el("option", { value: "" }, "Choose the guide step…"),
        options.map(([key, step]) => el("option", { value: key, selected: key === suggestion }, step.name)));
      return el("div", { className: "dq-row" },
        el("span", {}, el("strong", {}, s.name), el("span", { className: "muted small block" }, `${s.count} time${s.count === 1 ? "" : "s"}${suggestion ? " · suggested match selected" : ""}`)),
        select,
        el("button", { type: "button", className: "secondary", onClick: () => {
          if (!select.value) { alert("Choose the guide step it means."); return; }
          saveSetting("categoryMap", (map) => ({ ...(map ?? { overrides: {} }), stepMatches: { ...(map?.stepMatches ?? {}), [s.key]: select.value } }),
            (settings) => rewriteRows(settings, [...s.ids], []));
        } }, "Match"));
    }));
  }

  function cycleCount(n) { return `${n.toLocaleString()} feedback cycle${n === 1 ? "" : "s"}`; }
  function options(names, chosen = null) { return names.map((name) => el("option", { value: name, selected: name === chosen }, displayName(name))); }

  function teacherTool(list) {
    const byCampus = teachersByCampus(data);
    return el("div", { className: "dq-tool" }, list.map((t) => {
      const local = byCampus.get(t.campus) ?? [];
      const choices = local.length ? local : sorted([...byCampus.values()].flat());
      const suggestion = suggestedTeacher(t.name, choices);
      const select = el("select", { "aria-label": `Teacher for ${t.name}` }, el("option", { value: "" }, "Choose the teacher…"), options(choices, suggestion));
      return el("div", { className: "dq-row" },
        el("span", {}, el("strong", {}, displayName(t.name)), el("span", { className: "muted small block" }, `${t.campus || "No campus"} · ${cycleCount(t.count)}${suggestion ? " · suggested match selected" : ""}`)),
        select,
        el("button", { type: "button", className: "secondary", onClick: () => {
          if (!select.value) { alert("Choose the teacher it means."); return; }
          saveSetting("teacherAliases", (map) => ({ ...(map ?? {}), [t.key]: select.value }));
        } }, "Match"));
    }));
  }

  function observerTool(list) {
    const all = districtObservers(data);
    return el("div", { className: "dq-tool" }, list.map((o) => {
      const local = sorted([...observations, ...evaluations].filter((x) => o.campuses.includes(x.school) && x.observer).map((x) => x.observer));
      const suggestion = suggestedObserver(o.name, all, local);
      const select = el("select", { "aria-label": `Observer for ${o.name}` }, el("option", { value: "" }, "Choose the observer…"),
        local.length ? [el("optgroup", { label: "At These Campuses" }, options(local, suggestion)), el("optgroup", { label: "All Observers" }, options(all, local.includes(suggestion) ? null : suggestion))]
          : options(all, suggestion));
      return el("div", { className: "dq-row" },
        el("span", {}, el("strong", {}, o.name), el("span", { className: "muted small block" }, `${o.campuses.join(", ") || "No campus"} · ${cycleCount(o.count)}${suggestion ? " · suggested match selected" : ""}`)),
        select,
        el("button", { type: "button", className: "secondary", onClick: () => {
          if (!select.value) { alert("Choose the observer it means."); return; }
          saveSetting("observerAliases", (map) => ({ ...(map ?? {}), [o.name.toLowerCase()]: select.value }));
        } }, "Match"));
    }));
  }

  function matchedTool(list) {
    return el("div", { className: "dq-tool" }, list.map(([setting, key, to]) => {
      const name = setting === "teacherAliases" ? key.slice(key.indexOf("|") + 1) : key;
      const campus = setting === "teacherAliases" ? key.slice(0, key.indexOf("|")) : "Observer";
      return el("div", { className: "dq-row" },
        el("span", {}, el("strong", {}, displayName(name)), el("span", { className: "muted small block" }, campus || "No campus")), el("span", {}, displayName(to)),
        el("button", { type: "button", className: "secondary", "aria-label": `Clear the match for ${displayName(name)}`, onClick: () =>
          saveSetting(setting, (map) => { const { [key]: _, ...rest } = map ?? {}; return rest; }) }, "Clear"));
    }));
  }

  function bandTool(list) {
    return el("div", { className: "dq-tool" }, list.map((campus) => {
      const select = el("select", { "aria-label": `Grade band for ${campus}` },
        el("option", { value: "" }, "Choose…"), bands.filter((b) => b !== "Other").map((b) => el("option", { value: b }, b)));
      return el("div", { className: "dq-row" }, el("strong", {}, campus), select,
        el("button", { type: "button", className: "secondary", onClick: () => {
          if (!select.value) { alert("Choose a grade band."); return; }
          saveSetting("gradeBands", (map) => ({ ...(map ?? {}), [campus.toLowerCase()]: select.value }));
        } }, "Save"));
    }));
  }

  // Campus matching needs the district's campuses.
  const campusHost = el("div");
  supabase.from("campuses").select("id, name, tea_number, included").eq("district_id", district.id).then(({ data: campuses }) => {
    campuses = (campuses ?? []).filter((c) => c.tea_number);
    if (!campuses.length) { campusCheck.items = []; draw(); return; }
    const official = new Set(campuses.map((c) => c.name));
    const matches = raw.campusMatches ?? {};
    const keyOf = (name) => name.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
    const counts = new Map(), ids = new Map(), ttessIDs = new Map();
    const note = (name, writtenAs, id, isTTESS) => {
      if (!name || writtenAs || official.has(name) || keyOf(name) in matches) return;
      counts.set(name, (counts.get(name) ?? 0) + 1);
      (isTTESS ? ttessIDs : ids).set(name, [...((isTTESS ? ttessIDs : ids).get(name) ?? []), id]);
    };
    for (const o of observations) note(o.school, o.raw?.schoolWrittenAs, o.id, false);
    for (const e of evaluations) note(e.school, null, e.id, true);
    for (const r of data.settings.roster) note(r.campus, r.campusWrittenAs, null, false);
    for (const r of uploadedCycles) note(r.campus, r.campusWrittenAs, null, false);
    const names = [...counts.keys()].sort(byName);
    campusCheck.items = names.map((n) => `${n} · ${counts.get(n) === 1 ? "1 record" : `${counts.get(n)} records`}`);
    campusCheck.tool = names.length ? el("div", { className: "dq-tool" }, names.map((name) => {
      const guess = [...campuses].sort((a, b) => similarity(comparable(name), comparable(b.name)) - similarity(comparable(name), comparable(a.name)))[0];
      const select = el("select", { "aria-label": `Campus for ${name}` },
        el("option", { value: "" }, "Choose the campus…"),
        campuses.slice().sort((a, b) => byName(a.name, b.name)).map((c) => el("option", { value: c.tea_number, selected: c === guess && similarity(comparable(name), comparable(c.name)) >= 0.6 }, c.name)),
        el("option", { value: "-" }, "Leave As Written"));
      return el("div", { className: "dq-row" }, el("strong", {}, name), select,
        el("button", { type: "button", className: "secondary", onClick: () => {
          if (!select.value) { alert("Choose the campus it means, or Leave As Written."); return; }
          const number = select.value === "-" ? "" : select.value;
          saveSetting("campusMatches", (map) => ({ ...(map ?? {}), [keyOf(name)]: number }), async (settings) => {
            // Matching a campus that's off turns it on (the app's matchCampus).
            const chosen = campuses.find((c) => c.tea_number === number);
            if (chosen && !chosen.included) {
              await supabase.from("campuses").update({ included: true }).eq("id", chosen.id);
              const choices = { ...(settings.campusChoices ?? {}), [number]: true };
              await supabase.rpc("save_district_settings", { p_district: district.id, p_set: { campusChoices: choices }, p_remove: [] });
            }
            // Teachers matched under the campus's written name follow it (the app's renameCampusSettings).
            const aliases = settings.teacherAliases ?? {};
            if (chosen && Object.keys(aliases).some((key) => key.startsWith(`${name}|`))) {
              settings.teacherAliases = Object.fromEntries(Object.entries(aliases).map(([key, to]) => [key.startsWith(`${name}|`) ? `${chosen.name}${key.slice(name.length)}` : key, to]));
              await supabase.rpc("save_district_settings", { p_district: district.id, p_set: { teacherAliases: settings.teacherAliases }, p_remove: [] });
            }
            return rewriteRows(settings, (ids.get(name) ?? []).filter(Boolean), ttessIDs.get(name) ?? []);
          });
        } }, "Match"));
    })) : null;
    draw();
  });

  // MARK: Drawing

  function draw() {
    const groups = ["Observations", "T-TESS", ...(uploadedCycles.length ? ["Feedback Cycles"] : []), "Campuses and People"];
    list.replaceChildren(...groups.map((group) => {
      const inGroup = checks.filter((c) => c.group === group && c.items != null);
      return el("section", { className: "card" }, el("h3", {}, group),
        inGroup.map((c) => (c.matched ? el("details", { className: "dq-check" }, el("summary", {}, el("span", {}, c.title)), c.tool) : el("details", { className: "dq-check", open: c.items.length > 0 && c.items.length <= 10 },
          el("summary", {}, el("span", {}, c.title), el("span", { className: c.items.length ? "dq-count warn" : "dq-count ok" }, c.items.length ? c.items.length.toLocaleString() : "✓")),
          c.items.length ? el("div", {}, el("p", { className: "muted" }, c.advice),
            c.tool ?? el("ul", { className: "dq-items" }, c.items.slice(0, 200).map((i) => el("li", {}, i)), c.items.length > 200 ? el("li", { className: "muted" }, `…and ${c.items.length - 200} more`) : null))
            : el("p", { className: "muted" }, "Nothing to fix.")))));
    }));
  }
  const total = () => checks.reduce((n, c) => n + (c.items?.length ?? 0), 0);
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Data Quality"),
      info("Checks on the district's data, each with what to do. Matching a misspelled action step, campus, or feedback cycle name, or choosing a grade band, saves the district's setting and updates every record it touches.")),
    el("p", { className: "muted" }, `Checks with something to look at are open. ${sample ? "In the sample, fixes stay in this browser." : ""}`)), status, list);
  draw();
  return page;
}
