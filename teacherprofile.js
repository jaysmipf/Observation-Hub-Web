// Teacher Profile (the app's TeacherProfileView): one teacher's observations compared with
// everyone at their campus (when there are at least 3 other teachers with 10 observations),
// look-fors, score mix, every observation (with its action steps, feedback cycle, and document
// status), observation Document Status, their T-TESS with
// each dimension's latest rating, and Observations and T-TESS in plain words (with closer pairs). Only the date
// filter applies. The tier and New Teacher show only when that teacher's tier was shared (a
// teacher shared on their own never receives it).

import { openObservation } from "./observe.js";
import { el, tile, headline, info, table, lineChart, ratingMixChart, barChart } from "./ui.js";
import { observationMetrics, format, buckets, routinePeriods, shortName, tierFor, holidayDays, hasTeacherList, lookFors } from "./metrics.js";
import { applyFilters, documentStatusName } from "./filters.js";
import { displayName, firstLast } from "./names.js";
import { periodBar } from "./trends.js";
import { ttessMetrics, filteredTTESS } from "./ttess.js";
import { cycleRecord, cycleStatus } from "./cycles.js";
import { hasEnough, scoreCounts, lookForBars, ttessSection, lowerFirst } from "./campusprofile.js";
import { actionStepPairs, followUpObservations, categoryFor, stepName } from "./actionsteps.js";
import { countRatings } from "./lookfors.js";
import { byHour, hourLabel } from "./timeofday.js";

/// Every teacher in the shared data (observations, T-TESS, roster), by name.
function teacherChoices(data) {
  const byID = new Map();
  const add = (id, name, campus, date) => {
    if (!id) return;
    const known = byID.get(id);
    if (!known || (date && (!known.date || date > known.date))) byID.set(id, { id, name, campus, date });
  };
  for (const o of data.observations) add(o.employeeID, o.teacher, o.school, o.date);
  for (const e of data.ttess) add(e.employeeID, e.teacher, e.school, e.date);
  for (const r of data.settings.roster) if (!byID.has(r.employeeID)) add(r.employeeID, r.name ? displayName(r.name) : `Employee ${r.employeeID}`, r.campus, null);
  return [...byID.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/// `access`: the viewer's roles; a teacher looking at their own profile sees no Not Released counts.
export function teacherProfilePage({ data, view, setView, access = null }) {
  const { settings } = data;
  const choices = teacherChoices(data);
  if (!choices.length) return el("p", { className: "muted" }, "No teachers shared yet.");
  // Someone shared a single teacher sees that teacher right away.
  const chosen = choices.find((c) => c.id === view.profileTeacher) ?? (choices.length === 1 ? choices[0] : null);

  const search = el("input", { type: "search", placeholder: "Teacher or Campus", "aria-label": "Search teachers", value: view.teacherSearch ?? "" });
  const picker = el("select", { "aria-label": "Teacher", onChange: (e) => setView({ profileTeacher: e.target.value }) });
  const fill = () => {
    const query = search.value.trim().toLowerCase();
    picker.replaceChildren(el("option", { value: "", selected: !chosen, disabled: true }, "Choose a teacher…"),
      ...choices.filter((c) => !query || c.name.toLowerCase().includes(query) || c.campus.toLowerCase().includes(query))
        .map((c) => el("option", { value: c.id, selected: c.id === chosen?.id }, `${c.name} · ${c.campus}`)));
  };
  search.addEventListener("input", fill);
  fill();
  const chooser = choices.length > 1 ? el("div", { className: "row", style: "margin-top:0" }, search, picker) : null;

  if (!chosen) {
    return el("section", { className: "card" }, el("h3", {}, "Choose a Teacher"),
      el("p", { className: "muted" }, "See one teacher's observations, look-fors, action steps, T-TESS ratings, and feedback cycles."), chooser);
  }

  const id = chosen.id;
  // Teachers only ever see observations released to them, so Not Released means nothing to them.
  const hidesNotReleased = !!access && (access.isTeacherOnly || (access.teacherEmployeeIDs ?? []).some((e) => String(e).toLowerCase() === String(id).toLowerCase()));
  const pool = applyFilters(data.observations, settings, null, { datesOnly: true });
  const mine = pool.filter((o) => o.employeeID === id).sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
  const metrics = observationMetrics(mine);
  const campus = mine[0]?.school ?? chosen.campus;
  const campuses = new Set(mine.map((o) => o.school).filter(Boolean));
  const routines = routinePeriods(settings);
  const periods = buckets(mine, view.grain, routines);
  const campusPool = pool.filter((o) => o.school === campus);
  const comparison = campus && hasEnough(campusPool, (o) => o.employeeID === id, (o) => o.employeeID || o.teacher)
    ? { label: `Everyone at ${campus}`, shortLabel: "Campus", metrics: observationMetrics(campusPool), counts: scoreCounts(campusPool) } : null;

  // Header: the tier and New Teacher only when this teacher's tier was shared.
  const hasTier = settings.tierHistory[id] != null;
  const parts = [...campuses];
  if (mine[0]?.grade) parts.push(mine[0].grade);
  if (mine[0]?.subject) parts.push(mine[0].subject);
  if (hasTier) parts.push(tierFor({ employeeID: id, date: new Date() }, settings));
  // TIA designations and DOI are public, so they show for everyone.
  if (hasTeacherList(settings, "tia") && settings.tia[id]) parts.push(`TIA ${settings.tia[id]}`);
  if (hasTeacherList(settings, "doi") && settings.doi.has(id)) parts.push("DOI");
  const page = el("div", {},
    chooser,
    el("div", { className: "profile-header" },
      el("div", {}, el("h3", { className: "profile-name" }, firstLast(chosen.name)), el("div", { className: "muted" }, parts.join(" · "))),
      hasTier && settings.newTeacherIDs.has(id) ? el("span", { className: "badge" }, "New Teacher") : null),
    periodBar(view.grain, null, null, setView, routines.length > 0,
      `Tiles cover every date in the filters; their changes compare the latest ${view.grain === "pmRoutine" ? "PM Routine" : view.grain} with the one before. Average Over Time shows one point per ${view.grain === "pmRoutine" ? "PM Routine" : view.grain}.`),
    el("h2", { className: "section-heading" }, "Observations"));

  // Tiles
  const now = periods.length ? observationMetrics(periods.at(-1).observations) : null;
  const before = periods.length > 1 ? observationMetrics(periods.at(-2).observations) : null;
  const since = periods.length > 1 ? `since ${shortName(periods.at(-2).period, view.grain)}` : "";
  const change = (key, text, colored = true) => (now && before ? { now: now[key], before: before[key], text, colored, since } : null);
  const points = (v) => `${(v * 100).toFixed(1)} pts`;
  const signed = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
  // The last 12 periods of each quality measure, for the tiles' sparklines (like the app's profiles).
  const recent = periods.slice(-12).map((b) => observationMetrics(b.observations));
  const spark = (key) => recent.map((r) => r[key]);
  const tiles = [
    tile("Observations", metrics.count.toLocaleString(), { change: change("count", (v) => Math.round(v).toLocaleString(), false) }),
    tile("High Quality", format.percent(metrics.highQualityRate), { caption: comparison ? `Campus: ${format.percent(comparison.metrics.highQualityRate)}` : null, change: change("highQualityRate", points), spark: spark("highQualityRate") }),
    tile("% With Action Step", format.percent(metrics.actionStepRate), { caption: comparison ? `Campus: ${format.percent(comparison.metrics.actionStepRate)}` : null, change: change("actionStepRate", points), spark: spark("actionStepRate") }),
  ];
  if (mine.some((o) => o.documentStatus) && !hidesNotReleased) {
    tiles.push(tile("Not Released", mine.filter((o) => o.documentStatus.trim().toLowerCase().startsWith("not viewable")).length.toLocaleString(), { caption: "Not yet seen by teachers" }));
  }
  tiles.push(tile("Last Observed", mine[0]?.date ? mine[0].date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "–"));
  page.append(el("div", { className: "headline-row" },
    headline("Observation Average", format.score(metrics.average), {
      caption: comparison && metrics.average != null && comparison.metrics.average != null
        ? `${signed(metrics.average - comparison.metrics.average)} vs. Campus` : "The teacher's average across every look-for scored, on the 1–4 scale",
      change: change("average", (v) => v.toFixed(2)),
      spark: spark("average"),
    }),
    el("div", { className: "tiles" }, tiles)));

  if (!mine.length) {
    page.append(el("p", { className: "muted" }, "No observations of this teacher in these dates."));
  } else {
    page.append(el("div", { className: "card-grid two" },
      el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Average Over Time"), info("The teacher's observation average in each period, on the 1–4 scale.")),
        lineChart(periods.map((b) => b.period.label), [{ name: "Average", values: periods.map((b) => observationMetrics(b.observations).average) }], { label: "Average Over Time" })),
      el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Look-Fors"),
          info(`Each look-for's average, in the usual order by category. Red and orange bars are below 3, the High Quality line.${comparison ? ` ▼ marks the average for ${lowerFirst(comparison.label)}.` : ""}`)),
        lookForBars(metrics.lookForAverages, comparison?.metrics.lookForAverages, comparison?.label))));
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Score Mix"), info("The share of 1s, 2s, 3s, and 4s across every look-for scored.")),
      ratingMixChart([{ name: "This Teacher", counts: scoreCounts(mine) }, ...(comparison ? [{ name: comparison.label, counts: comparison.counts }] : [])], { label: "Score Mix" })));
    const hours = byHour(mine);
    if (hours.length) {
      page.append(el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Times Observed"),
          info("The hour each of these observations began. Visits always at the same time may see only one subject or class period.")),
        barChart(hours.map((h) => hourLabel(h.hour)), hours.map((h) => h.observations.length), { label: "Observations" })));
    }
    const byLookFor = lookFors.map((l) => ({ name: l.name, counts: countRatings(mine, [l.name]) })).filter((r) => r.counts.some((n) => n > 0));
    if (byLookFor.length) {
      page.append(el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Score Mix by Look-For"),
          info("The share of 1s, 2s, 3s, and 4s each look-for received in this teacher's observations, in the usual order. A look-for with mostly 2s is a steadier place to grow than one with a few 1s among 4s.")),
        ratingMixChart(byLookFor, { label: "Score Mix by Look-For" })));
    }
  }

  // Every observation in one table, newest first: its action steps, its feedback cycle's status,
  // and whether it reached the teacher (the app's TeacherProfileView).
  const holidays = holidayDays(settings);
  const cycleByRow = new Map();
  for (const raw of data.cycles) {
    const row = raw.cycle?.observationRowID;
    if (row) cycleByRow.set(String(row).toLowerCase(), raw);
  }
  const statusFor = (o) => {
    const raw = o.rowID ? cycleByRow.get(String(o.rowID).toLowerCase()) : null;
    return raw ? cycleStatus(cycleRecord(raw, settings), holidays) : "";
  };
  if (mine.length) {
    const showsCycles = mine.some((o) => statusFor(o));
    const showsDocuments = mine.some((o) => o.documentStatus);
    const columns = [{ title: "Date" }, { title: "Observer" }, { title: "Campus" }, { title: "Average", numeric: true }, { title: "Action Steps" },
      ...(showsCycles ? [{ title: "Feedback Cycle" }] : []), ...(showsDocuments ? [{ title: "Document Status" }] : [])];
    page.append(el("section", { className: "card" },
      el("div", { className: "card-title" }, el("h3", {}, "Observations"),
        info("Each observation of this teacher, newest first, with its action steps, where its feedback cycle stands, and whether it has reached the teacher. Click one to open it.")),
      table(columns, mine.map((o) => {
        const steps = [...o.actionSteps.map((s) => s.name), ...(o.nextActionStep ? [o.nextActionStep] : [])];
        const average = observationMetrics([o]).average;
        const status = statusFor(o) || "–";
        const document = documentStatusName(o) || "Not Set";
        const cells = [o.date ? o.date.toLocaleDateString() : "–", o.observer, o.school, format.score(average), steps.length ? steps.join("; ") : "–"];
        const sort = [o.date?.getTime() ?? 0, o.observer, o.school, average ?? -1, steps.join("; ")];
        const tints = {};
        if (showsCycles) { cells.push(status); sort.push(status); if (status.endsWith("Delayed")) tints[cells.length - 1] = "late"; }
        if (showsDocuments) { cells.push(document); sort.push(document); }
        return { cells, sort, tints, onSelect: () => openObservation(o), hint: "Opens the observation" };
      }))));
    // Action Steps and What Followed (the app's ActionStepImpact for one teacher).
    const shown = new Set(mine.map((o) => o.id));
    const history = data.observations.filter((o) => o.employeeID === id);
    const pairs = actionStepPairs(history, { categoryOf: (step) => categoryFor(step.name, settings.categoryOverrides ?? {}),
      followUps: followUpObservations(data.cycles), isAssignment: (o) => shown.has(o.id) }).reverse();
    if (pairs.length) {
      const short = (name) => name.replace(" to Student Learning", "");
      page.append(el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Action Steps and What Followed"),
          info("Each action step in these dates, newest first: the teacher's average for the step's category (Learning Environment, Instructional Delivery, or Monitoring & Responding) when it was given and at the follow-up (the feedback cycle's follow-up observation when one is linked, else the next observation). Held: the visit after the follow-up was still above where it started. One visit is a snapshot; look for a pattern.")),
        table([{ title: "Given" }, { title: "Action Step" }, { title: "Category" }, { title: "Then", numeric: true }, { title: "Follow-Up" },
          { title: "At Follow-Up", numeric: true }, { title: "Change", numeric: true }, { title: "Held" }],
          pairs.map((p) => ({
            cells: [p.assignedOn.toLocaleDateString(), stepName(p.step.name), short(p.category), format.score(p.before), p.followUpOn.toLocaleDateString(),
              format.score(p.after), Math.round(p.change * 100) === 0 ? "+0.00" : `${p.change > 0 ? "+" : ""}${p.change.toFixed(2)}`, p.held == null ? "Not Yet" : p.held ? "Yes" : "No"],
            sort: [p.assignedOn.getTime(), p.step.name, p.category, p.before, p.followUpOn.getTime(), p.after, p.change, p.held == null ? -1 : p.held ? 1 : 0],
            tints: { 6: p.change >= 0.005 ? "good" : p.change <= -0.005 ? "late" : "" },
          })))));
    }
    if (showsDocuments) {
      const counts = hidesNotReleased ? { Viewed: 0, "Released, Not Viewed": 0 } : { Viewed: 0, "Released, Not Viewed": 0, "Not Released": 0 };
      for (const o of mine) { const name = documentStatusName(o); if (name in counts) counts[name] += 1; }
      const share = (n) => format.percent(n / Math.max(mine.length, 1));
      page.append(el("div", { className: "card-grid" }, el("section", { className: "card" },
        el("div", { className: "card-title" }, el("h3", {}, "Observation Document Status"),
          info("Whether these observations have reached the teacher: viewed, released but not viewed, or not released. An observation counts as viewed once the teacher opens it in Observation Hub, or when the observation system's export says so.")),
        table([{ title: "Status" }, { title: "Observations", numeric: true }, { title: "Share", numeric: true }],
          Object.entries(counts).map(([name, count]) => ({ cells: [name, count.toLocaleString(), share(count)] }))))));
    }
  }

  // T-TESS, with each dimension's latest rating
  const ttessPool = filteredTTESS(data, { datesOnly: true });
  const evaluations = ttessPool.filter((e) => e.employeeID === id);
  if (evaluations.length) {
    const ttessCampus = [...evaluations].sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))[0].school || campus;
    const campusTTESS = ttessPool.filter((e) => e.school === ttessCampus);
    const ttessComparison = hasEnough(campusTTESS, (e) => e.employeeID === id, (e) => e.employeeID || e.teacher)
      ? { label: `Everyone at ${ttessCampus}`, shortLabel: "Campus", metrics: ttessMetrics(campusTTESS) } : null;
    page.append(...ttessSection(evaluations, ttessComparison, "This Teacher", view, null, routines, { latestRatings: true, hidesNotReleased }));
  }

  // Observations and T-TESS in plain words
  // Left out when only this one teacher was shared (likely the teacher themselves), like the app.
  const singleTeacherShare = !data.hasCampusShares && data.hasTeacherShares && choices.length === 1;
  if ((mine.length || evaluations.length) && !singleTeacherShare) {
    page.append(el("h2", { className: "section-heading" }, "Teacher Details"), alignment(mine, evaluations));
  }
  return page;
}

/// Observations beside T-TESS (the app's ObservationsAndTTESS): two broad areas (look-for
/// categories with T-TESS domains), then closer pairs (a look-for with the dimension it matches).
/// Only observations from the evaluations' school years count. Close: one side within 0.25 of its bar.
export function alignmentAreas(observations, evaluations) {
  const yearOf = (date) => (date.getMonth() >= 6 ? date.getFullYear() : date.getFullYear() - 1);
  const years = new Set(evaluations.filter((e) => e.date).map((e) => yearOf(e.date)));
  const pool = observations.filter((o) => o.date && years.has(yearOf(o.date)));
  const namesIn = (category) => lookFors.filter((l) => l.category === category).map((l) => l.name);
  const observed = (names) => {
    const values = pool.flatMap((o) => names.map((n) => o.scores[n]).filter((v) => v != null));
    return { average: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
      count: pool.filter((o) => names.some((n) => o.scores[n] != null)).length };
  };
  const rated = (codes) => {
    const values = evaluations.flatMap((e) => codes.map((c) => e.ratings?.[c]).filter((v) => v != null));
    return { average: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
      count: evaluations.filter((e) => codes.some((c) => e.ratings?.[c] != null)).length };
  };
  const area = (name, domain, names, codes, detail = false) => {
    const left = observed(names), right = rated(codes);
    return { name, domain, observations: left.average, observationCount: left.count, ttess: right.average, evaluationCount: right.count, detail };
  };
  const all = [
    area("Learning Environment", "Domain 3: Learning Environment", namesIn("Learning Environment"), ["3.1", "3.2", "3.3"]),
    area("Instruction", "Domain 2: Instruction", [...namesIn("Instructional Delivery"), ...namesIn("Monitoring & Responding to Student Learning")], ["2.1", "2.2", "2.3", "2.4", "2.5"]),
    area("Routines", "3.1 Classroom Environment, Routines, and Procedures", ["Routines"], ["3.1"], true),
    area("Classroom Management", "3.2 Managing Student Behavior", ["Classroom Management"], ["3.2"], true),
    area("Classroom Culture", "3.3 Classroom Culture", ["Classroom Culture"], ["3.3"], true),
    area("Monitoring & Responding", "2.5 Monitor and Adjust", namesIn("Monitoring & Responding to Student Learning"), ["2.5"], true),
  ];
  return all.filter((a) => !a.detail || (a.observations != null && a.ttess != null)).map((a) => ({ ...a, agreement: agreementOf(a) }));
}

function agreementOf(area) {
  if (area.observations == null || area.ttess == null) return null;
  if ((area.observations >= 3) === (area.ttess >= 3)) return "They agree";
  return Math.abs(area.observations - 3) <= 0.25 || Math.abs(area.ttess - 3) <= 0.25 ? "Close" : "They disagree";
}

function alignment(observations, evaluations) {
  const areas = alignmentAreas(observations, evaluations);
  const gap = (v) => { const r = Math.round((v - 3) * 100) / 100; return r === 0 ? "+0.00" : `${r > 0 ? "+" : ""}${r.toFixed(2)}`; };
  const plural = (n, noun) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Observations and T-TESS"),
      info("Whether the teacher's observations and T-TESS evaluations tell the same story. First the broad areas: Learning Environment (look-fors) with T-TESS Domain 3, and Instruction (Instructional Delivery and Monitoring & Responding) with Domain 2. Then closer pairs: Routines with 3.1, Classroom Management with 3.2, Classroom Culture with 3.3, and Monitoring & Responding with 2.5 Monitor and Adjust. Observations meet the bar at 3 (High Quality) on their 1–4 scale; T-TESS at 3 (Proficient) on its 1–5 scale. The number in parentheses is the distance from that bar. Close: one side is within 0.25 of its bar, too near to call a disagreement. Only observations from the school years of these evaluations count, and the counts show how much each side rests on.")),
    areas.map((area) => el("div", { className: area.detail ? "alignment detail" : "alignment" },
      el("div", { className: "row", style: "margin-top:0;justify-content:space-between" },
        el("strong", {}, area.name),
        area.agreement ? el("span", { className: area.agreement === "They agree" ? "agree" : area.agreement === "Close" ? "close-call" : "disagree" },
          `${area.agreement === "They agree" ? "✓" : area.agreement === "Close" ? "=" : "⇄"} ${area.agreement}`) : null),
      el("div", {}, `Observations: ${area.observations == null ? "–" : `${area.observations.toFixed(2)} of 4 · ${area.observations >= 3 ? "At High Quality" : "Below High Quality"} (${gap(area.observations)})`} `,
        el("span", { className: "count" }, `· ${plural(area.observationCount, "observation")}`)),
      el("div", {}, `T-TESS, ${area.domain}: ${area.ttess == null ? "–" : `${area.ttess.toFixed(2)} of 5 · ${area.ttess >= 3 ? "Proficient or above" : "Below Proficient"} (${gap(area.ttess)})`} `,
        el("span", { className: "count" }, `· ${plural(area.evaluationCount, "evaluation")}`)))));
}
