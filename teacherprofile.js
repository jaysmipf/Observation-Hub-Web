// Teacher Profile (the app's TeacherProfileView): one teacher's observations compared with
// everyone at their campus (when there are at least 3 other teachers with 10 observations),
// look-fors, score mix, action steps by date, feedback cycles, observations, their T-TESS with
// each dimension's latest rating, and Observations and T-TESS in plain words. Only the date
// filter applies. The tier and New Teacher show only when that teacher's tier was shared (a
// teacher shared on their own never receives it).

import { openObservation } from "./observe.js";
import { el, tile, headline, info, table, lineChart, ratingMixChart } from "./ui.js";
import { observationMetrics, format, buckets, routinePeriods, shortName, tierFor, holidayDays, hasTeacherList } from "./metrics.js";
import { applyFilters } from "./filters.js";
import { displayName, firstLast } from "./names.js";
import { periodBar } from "./trends.js";
import { ttessMetrics, filteredTTESS } from "./ttess.js";
import { cycleRecord, cycleStatus } from "./cycles.js";
import { hasEnough, scoreCounts, lookForBars, ttessSection, lowerFirst } from "./campusprofile.js";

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

/// Feedback cycle sheets write teacher names loosely ("Dodd", "Conoley, Kristie", "Charlotte
/// Keifer"): match on last name, then first name when given, at the same campus when the
/// record has one (store.observationTeachers in the app).
function matchesTeacher(record, teacherName, campuses, settings) {
  const raw = (record.teacher ?? "").trim().toLowerCase();
  if (!raw) return false;
  // Matched by hand in Data Quality (store.observationTeachers in the app).
  const matched = settings?.teacherAliases?.[`${record.campus ?? ""}|${raw}`];
  if (matched) return displayName(matched).toLowerCase() === teacherName.toLowerCase();
  let last, first = "";
  if (raw.includes(",")) [last, first] = raw.split(",").map((p) => p.trim());
  else {
    const words = raw.split(/\s+/);
    last = words.at(-1);
    first = words.length > 1 ? words[0] : "";
  }
  const [teacherLast, teacherFirst = ""] = teacherName.toLowerCase().split(",").map((p) => p.trim());
  if (last !== teacherLast) return false;
  if (first && !teacherFirst.startsWith(first) && !first.startsWith(teacherFirst)) return false;
  return !record.campus || campuses.has(record.campus);
}

export function teacherProfilePage({ data, view, setView }) {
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
  const tiles = [
    tile("Observations", metrics.count.toLocaleString(), { change: change("count", (v) => Math.round(v).toLocaleString(), false) }),
    tile("High Quality", format.percent(metrics.highQualityRate), { caption: comparison ? `Campus: ${format.percent(comparison.metrics.highQualityRate)}` : null, change: change("highQualityRate", points) }),
    tile("% With Action Step", format.percent(metrics.actionStepRate), { caption: comparison ? `Campus: ${format.percent(comparison.metrics.actionStepRate)}` : null, change: change("actionStepRate", points) }),
  ];
  if (mine.some((o) => o.documentStatus)) {
    tiles.push(tile("Not Released", mine.filter((o) => o.documentStatus.trim().toLowerCase().startsWith("not viewable")).length.toLocaleString(), { caption: "Not yet seen by teachers" }));
  }
  tiles.push(tile("Last Observed", mine[0]?.date ? mine[0].date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "–"));
  page.append(el("div", { className: "headline-row" },
    headline("Observation Average", format.score(metrics.average), {
      caption: comparison && metrics.average != null && comparison.metrics.average != null
        ? `${signed(metrics.average - comparison.metrics.average)} vs. Campus` : "The teacher's average across every look-for scored, on the 1–4 scale",
      change: change("average", (v) => v.toFixed(2)),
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

    // Action steps by date
    const steps = mine.flatMap((o) => [...o.actionSteps.map((s) => s.name), ...(o.nextActionStep ? [o.nextActionStep] : [])]
      .map((step) => ({ date: o.date, step, observer: o.observer })));
    page.append(el("section", { className: "card" }, el("h3", {}, "Action Steps"),
      steps.length
        ? table([{ title: "Date" }, { title: "Action Step" }, { title: "Observer" }],
          steps.map((s) => ({ cells: [s.date ? s.date.toLocaleDateString() : "–", s.step, s.observer], sort: [s.date?.getTime() ?? 0, s.step, s.observer] })))
        : el("p", { className: "muted" }, "No action steps in these dates.")));
  }

  // Feedback cycles matched to this teacher
  const holidays = holidayDays(settings);
  const name = mine[0]?.teacher ?? chosen.name;
  const cycles = data.cycles.filter((raw) => matchesTeacher(raw, name, campuses.size ? campuses : new Set([campus]), settings))
    .map((raw) => cycleRecord(raw, settings)).sort((a, b) => (b.observationDate?.getTime() ?? 0) - (a.observationDate?.getTime() ?? 0));
  if (cycles.length) {
    page.append(el("section", { className: "card" }, el("h3", {}, "Feedback Cycles"),
      table([{ title: "Observed" }, { title: "Action Step" }, { title: "Observer" }, { title: "Status" }],
        cycles.map((r) => {
          const status = cycleStatus(r, holidays);
          return { cells: [r.observationDate ? r.observationDate.toLocaleDateString() : "–", r.actionStep, r.observer, status],
            sort: [r.observationDate?.getTime() ?? 0, r.actionStep, r.observer, status], tints: status.endsWith("Delayed") ? { 3: "late" } : {} };
        }))));
  }

  if (mine.length) {
    page.append(el("section", { className: "card" }, el("h3", {}, "Observations"),
      table([{ title: "Date" }, { title: "Observer" }, { title: "Campus" }, { title: "Average", numeric: true }, { title: "Action Steps" }],
        mine.map((o) => {
          const steps = [...o.actionSteps.map((s) => s.name), ...(o.nextActionStep ? [o.nextActionStep] : [])];
          const average = observationMetrics([o]).average;
          return { cells: [o.date ? o.date.toLocaleDateString() : "–", o.observer, o.school, format.score(average), steps.length ? steps.join("; ") : "–"],
            sort: [o.date?.getTime() ?? 0, o.observer, o.school, average ?? -1, steps.join("; ")],
            onSelect: () => openObservation(o), hint: "Opens the observation" };
        }))));
  }

  // T-TESS, with each dimension's latest rating
  const ttessPool = filteredTTESS(data, { datesOnly: true });
  const evaluations = ttessPool.filter((e) => e.employeeID === id);
  if (evaluations.length) {
    const ttessCampus = [...evaluations].sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0))[0].school || campus;
    const campusTTESS = ttessPool.filter((e) => e.school === ttessCampus);
    const ttessComparison = hasEnough(campusTTESS, (e) => e.employeeID === id, (e) => e.employeeID || e.teacher)
      ? { label: `Everyone at ${ttessCampus}`, shortLabel: "Campus", metrics: ttessMetrics(campusTTESS) } : null;
    page.append(...ttessSection(evaluations, ttessComparison, "This Teacher", view, null, routines, { latestRatings: true }));
  }

  // Observations and T-TESS in plain words
  // Left out when only this one teacher was shared (likely the teacher themselves), like the app.
  const singleTeacherShare = !data.hasCampusShares && data.hasTeacherShares && choices.length === 1;
  if ((mine.length || evaluations.length) && !singleTeacherShare) {
    page.append(el("h2", { className: "section-heading" }, "Teacher Details"), alignment(metrics, ttessMetrics(evaluations)));
  }
  return page;
}

/// Look-for category averages beside the matching T-TESS domain: Learning Environment with
/// Domain 3, Instructional Delivery and Monitoring & Responding with Domain 2 (Instruction).
function alignment(metrics, ttess) {
  const categories = metrics.categoryAverages;
  const instruction = [categories["Instructional Delivery"], categories["Monitoring & Responding to Student Learning"]].filter((v) => v != null);
  const areas = [
    { name: "Learning Environment", domain: "Domain 3: Learning Environment", observations: categories["Learning Environment"] ?? null, ttess: ttess.domainAverages["Learning Environment"] ?? null },
    { name: "Instruction", domain: "Domain 2: Instruction", observations: instruction.length ? instruction.reduce((a, b) => a + b, 0) / instruction.length : null, ttess: ttess.domainAverages.Instruction ?? null },
  ];
  return el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Observations and T-TESS"),
      info("Whether observations (High Quality is 3 or higher on the 1–4 scale) and T-TESS (Proficient is 3 or higher on the 1–5 scale) agree in each area.")),
    areas.map((area) => {
      const observationsMeet = area.observations == null ? null : area.observations >= 3;
      const ttessMeets = area.ttess == null ? null : area.ttess >= 3;
      const agreement = observationsMeet == null || ttessMeets == null ? null : observationsMeet === ttessMeets ? "They agree" : "They disagree";
      return el("div", { className: "alignment" },
        el("div", { className: "row", style: "margin-top:0;justify-content:space-between" },
          el("strong", {}, area.name),
          agreement ? el("span", { className: agreement === "They agree" ? "agree" : "disagree" }, agreement === "They agree" ? `✓ ${agreement}` : `⚠ ${agreement}`) : null),
        el("div", {}, `Observations: ${area.observations == null ? "–" : `${area.observations.toFixed(2)} of 4 · ${observationsMeet ? "At High Quality" : "Below High Quality"}`}`),
        el("div", {}, `T-TESS, ${area.domain}: ${area.ttess == null ? "–" : `${area.ttess.toFixed(2)} of 5 · ${ttessMeets ? "Proficient or above" : "Below Proficient"}`}`));
    }));
}
