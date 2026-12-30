// The browser's copy of the person's data (IndexedDB, cleared at sign-out), and turning the
// app's records (as remote.js arranges them, or the public sample) into the plain objects the
// pages read.

import { rawName, displayName, setNameCorrections } from "./names.js";
import { holidayDays, hasTeacherList, setCampusHolidays, readCycleTiming, setCycleTiming } from "./metrics.js";

// MARK: Browser cache

const cacheName = "observation-hub";

function openCache() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(cacheName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("zones");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readCache(key) {
  const db = await openCache();
  return new Promise((resolve) => {
    const request = db.transaction("zones").objectStore("zones").get(key);
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => resolve(null);
  });
}

export async function writeCache(key, value) {
  const db = await openCache();
  return new Promise((resolve) => {
    const transaction = db.transaction("zones", "readwrite");
    transaction.objectStore("zones").put(value, key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => resolve();
  });
}

/// Removes every cached copy (on sign out, so the next person on this computer starts clean).
export async function clearCache() {
  const db = await openCache();
  return new Promise((resolve) => {
    const transaction = db.transaction("zones", "readwrite");
    transaction.objectStore("zones").clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => resolve();
  });
}

/// The cached copy for this person and environment, or null.
export function cachedZones(cacheKey) {
  return readCache(cacheKey);
}

// MARK: Turning records into data

/// Everything the pages use, from the cached zones: observations, T-TESS evaluations, and
/// feedback cycle records (removed ones left out, like the app), the shared settings combined,
/// and a summary of each shared zone.
export function buildData(cache, districtChoice = "all") {
  const allZones = Object.values(cache?.zones ?? {});
  // Each of the owner's districts (from the zone names), named from its settings copies.
  const names = new Map();
  for (const zone of allZones) {
    const id = districtOfZone(zone.zoneID.zoneName);
    const name = (zone.records["campus-lookups"] ?? (zone.own ? zone.records.lookups : null))?.payload?.districtName;
    if (!names.has(id) || (name && !names.get(id))) names.set(id, name ?? "");
  }
  const districts = [...names].map(([id, name]) => ({ id, name: name || displayNameFromID(id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // With two or more districts: one district on its own, or All Districts (the default).
  const multiple = districts.length >= 2;
  const choice = multiple && districts.some((d) => d.id === districtChoice) ? districtChoice : "all";
  const isAllDistricts = multiple && choice === "all";
  const included = (zone) => !multiple || isAllDistricts || districtOfZone(zone.zoneID.zoneName) === choice;
  const districtName = (id) => districts.find((d) => d.id === id)?.name ?? displayNameFromID(id);

  // All Districts: a campus name used in more than one district gets its district's name.
  const owners = new Map();
  if (isAllDistricts) {
    for (const zone of allZones) {
      const id = districtOfZone(zone.zoneID.zoneName);
      for (const record of Object.values(zone.records)) {
        const item = record.payload;
        const campus = item?.school ?? item?.details?.school ?? item?.campus;
        if (!campus || typeof campus !== "string") continue;
        if (!owners.has(campus)) owners.set(campus, new Set());
        owners.get(campus).add(id);
      }
    }
  }
  const named = (campus, id) => (isAllDistricts && campus && (owners.get(campus)?.size ?? 0) > 1 ? `${campus} (${districtName(id)})` : campus);

  const observations = [];
  // Observations entered in the app and still drafts: they count nowhere (Observations lists them under Mine).
  const drafts = [];
  const ttess = [];
  const cycles = [];
  const copiesByDistrict = new Map();
  const zones = [];
  // The Leader Board's ranks, and with "Include Numbers" each campus's counts too.
  let ranking = null;
  let rankingNumbers = null;
  // This person's profile access (My Profile, Can See Observer Profiles), from their own share.
  let myAccess = null;

  // Settings first: name corrections decide how every name is shown.
  for (const zone of allZones.filter(included)) {
    const id = districtOfZone(zone.zoneID.zoneName);
    for (const [name, record] of Object.entries(zone.records)) {
      // A shared copy, or (for the admin's own district) the district's full settings.
      if ((name === "campus-lookups" || (zone.own && name === "lookups")) && record.payload) {
        if (!copiesByDistrict.has(id)) copiesByDistrict.set(id, []);
        copiesByDistrict.get(id).push(record.payload);
      }
      // The Leader Board and profiles belong to one district; All Districts doesn't show them.
      if (isAllDistricts) continue;
      if (name === "leadership-ranking" && record.payload) ranking = record.payload;
      if (name === "leadership-ranking-numbers" && record.payload) rankingNumbers = record.payload;
      if (name === "viewer-access" && record.payload) myAccess = record.payload;
    }
  }
  const settings = isAllDistricts ? combinedSettings(copiesByDistrict, named) : mergeSettings([...copiesByDistrict.values()].flat());
  setNameCorrections(settings.nameCorrections);
  const campusHolidays = new Map();
  const campusTiming = new Map();
  const districtByCampus = {};
  const teachersByDistrict = new Map();
  const ownDistricts = new Set();

  let unreadableRecords = 0;
  for (const zone of allZones) {
    const counts = { observations: 0, ttess: 0, cycles: 0 };
    let label = "";
    const id = districtOfZone(zone.zoneID.zoneName);
    const keep = included(zone);
    if (!teachersByDistrict.has(id)) teachersByDistrict.set(id, new Set());
    const teachersHere = teachersByDistrict.get(id);
    const note = (campus) => {
      if (!isAllDistricts || !campus) return campus;
      const shown = named(campus, id);
      districtByCampus[shown] = districtName(id);
      if (settings.holidaysByDistrict?.has(id)) campusHolidays.set(shown, settings.holidaysByDistrict.get(id));
      if (settings.timingByDistrict?.has(id)) campusTiming.set(shown, settings.timingByDistrict.get(id));
      return shown;
    };
    for (const [name, record] of Object.entries(zone.records)) {
      const item = record.payload;
      if (!item) continue;
      // A record that isn't the app's shape (a bug, or someone writing to the database directly)
      // is skipped, so it can't break the pages for everyone else's data.
      if ((name.startsWith("obs-") && !wellFormed(item)) || (name.startsWith("ttess-") && !(wellFormed(item.details) && isPlainObject(item.ratings ?? {})))) {
        unreadableRecords += 1;
        continue;
      }
      if (name.startsWith("til-") && !wellFormedCycle(item)) { unreadableRecords += 1; continue; }
      if (name.startsWith("obs-")) {
        if (item.removedOn != null) continue;
        if (item.entry?.status === "draft") {
          if (keep) drafts.push({ ...observation(item, record), school: note(item.school) });
          continue;
        }
        counts.observations += 1;
        label ||= item.school;
        teachersHere.add(item.employeeID ?? "");
        if (keep) observations.push({ ...observation(item, record), school: note(item.school) });
      } else if (name.startsWith("ttess-")) {
        if (item.details?.removedOn != null) continue;
        counts.ttess += 1;
        label ||= item.details?.school;
        teachersHere.add(item.details?.employeeID ?? "");
        if (keep) ttess.push({ ...observation(item.details), ownerID: record.ownerID ?? null, school: note(item.details?.school), ratings: item.ratings ?? {}, rowID: record.rowID ?? null, rawEvaluation: item });
      } else if (name.startsWith("til-")) {
        counts.cycles += 1;
        label ||= item.campus;
        if (keep) cycles.push({ ...item, campus: note(item.campus) });
      }
    }
    const zoneName = zone.zoneID.zoneName;
    // The admin's settings zone isn't data to list.
    if (zone.own && zoneName.endsWith("-Lookups")) { if (keep) ownDistricts.add(id); continue; }
    zones.push({ zoneName, kind: zoneKind(zoneName), label: label || zoneLabel(zoneName), counts, district: multiple ? districtName(id) : "", own: !!zone.own });
    if (zone.own && keep) ownDistricts.add(id);
  }
  setCampusHolidays(campusHolidays);
  setCycleTiming(settings.cycleTiming, campusTiming);
  if (isAllDistricts) {
    settings.districtByCampus = districtByCampus;
    for (const entry of settings.roster) teachersByDistrict.get(entry.district)?.add(entry.employeeID);
    settings.withoutList = teachersWithoutList(teachersByDistrict, settings.listsByDistrict);
  }
  // The admin viewing their own district sees every observer's profile.
  const ownsDistrict = !isAllDistricts && ownDistricts.size > 0;
  if (ownsDistrict && !myAccess) myAccess = { canSeeObserverProfiles: true };
  // Teacher shares are named by the teacher (a feedback cycles zone may have no records, and
  // the others would show the campus). Zone names hold the Employee ID as the app's slug.
  const teacherNames = new Map();
  for (const item of [...observations, ...ttess]) {
    if (item.employeeID && item.teacher) teacherNames.set(slug(item.employeeID), item.teacher);
  }
  for (const zone of zones) {
    const marker = zone.zoneName.lastIndexOf("Teacher-");
    if (marker < 0) continue;
    const id = zone.zoneName.slice(marker + "Teacher-".length);
    zone.label = teacherNames.get(id) ?? `Employee ${id}`;
  }
  zones.sort((a, b) => a.district.localeCompare(b.district) || a.label.localeCompare(b.label) || a.kind.localeCompare(b.kind));
  // Regional totals come without teachers (and no roster): no Teacher filter, grouping, or lists.
  settings.anonymousTeachers = observations.length + ttess.length > 0 && !(settings.roster?.length)
    && [...observations, ...ttess].every((o) => !o.teacher || o.teacher === "Unknown");
  // Like the app: with only teachers shared (no campus), just Teacher Profile (and the board).
  const hasCampusShares = zones.some((z) => z.zoneName.includes("Campus-"));
  const hasTeacherShares = zones.some((z) => z.zoneName.includes("Teacher-"));
  return {
    observations, drafts, ttess, cycles, settings, zones, hasCampusShares, hasTeacherShares, unreadableRecords,
    ranking: rankingNumbers ?? ranking, hasRankingNumbers: rankingNumbers != null, myAccess,
    districts: multiple ? districts : [], districtChoice: multiple ? choice : null, isAllDistricts, ownsDistrict,
  };
}

/// The district a zone belongs to (District.id(fromZone:) in the app):
/// "District-texas-school-isd-Campus-North-Elementary" → "texas-school-isd".
export function districtOfZone(zoneName) {
  if (!zoneName.startsWith("District-")) return "";
  const rest = zoneName.slice("District-".length);
  const markers = ["-TTESS-Campus-", "-Cycles-Campus-", "-Campus-", "-TTESS-Teacher-", "-Cycles-Teacher-", "-Tier-Teacher-",
    "-Teacher-", "-Board-Numbers", "-Board", "-Person-", "-Lookups", "-Notes"];
  let best = -1;
  for (const marker of markers) {
    const index = rest.indexOf(marker);
    if (index > 0 && (best < 0 || index < best)) best = index;
  }
  return best > 0 ? rest.slice(0, best) : rest;
}

/// "texas-school-isd" → "Texas School ISD", when a district's copies don't carry its name.
function displayNameFromID(id) {
  // A new install's starting district ("my-district-k7q4m2", District.isStarter in the app).
  if (id === "my-district" || /^my-district-(?=[a-z0-9]*[0-9])[a-z0-9]{6}$/.test(id)) return "My District";
  return id.split("-").map((word) => (["isd", "cisd", "msd"].includes(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1))).join(" ");
}

const teacherLists = ["newTeachers", "tia", "doi"];

/// All Districts: for each teacher list, the teachers whose district hasn't uploaded it, who stay
/// Unknown (teachersWithoutList in the app). An ID in both kinds of district goes by the one with it.
function teachersWithoutList(teachersByDistrict, listsByDistrict) {
  return Object.fromEntries(teacherLists.map((list) => {
    const uploaded = [], missing = [];
    for (const [id, teachers] of teachersByDistrict) (listsByDistrict.get(id)?.has(list) ? uploaded : missing).push(...teachers);
    const known = new Set(uploaded);
    return [list, new Set(missing.filter((teacher) => !known.has(teacher)))];
  }));
}

/// All Districts' settings (the app's loadCombined): each district's copies merged on their own,
/// then combined. Campus names follow `named`; holidays stay per district (`holidaysByDistrict`),
/// with the days every district is off for counts that span them; no PM Routines.
function combinedSettings(copiesByDistrict, named) {
  const all = mergeSettings([...copiesByDistrict.values()].flat());
  all.isAllDistricts = true;
  all.routines = [];
  all.pastSchoolYears = [];
  all.roster = [];
  all.gradeBands = {};
  all.teacherAliases = {};
  all.holidaysByDistrict = new Map();
  // Each district's feedback cycle timing; text names a number only when they all agree.
  all.timingByDistrict = new Map();
  // Which teacher lists each district has uploaded.
  all.listsByDistrict = new Map();
  const timings = new Set();
  let everyoneOff = null;
  let starts = [];
  for (const [id, copies] of copiesByDistrict) {
    const own = mergeSettings(copies);
    const days = holidayDays(own);
    all.holidaysByDistrict.set(id, days);
    all.timingByDistrict.set(id, own.cycleTiming);
    all.listsByDistrict.set(id, new Set(teacherLists.filter((list) => hasTeacherList(own, list))));
    timings.add(`${own.cycleTiming.feedbackDays}/${own.cycleTiming.followUpDays}`);
    everyoneOff = everyoneOff == null ? new Set(days) : new Set([...everyoneOff].filter((day) => days.has(day)));
    for (const entry of own.roster) all.roster.push({ ...entry, campus: named(entry.campus, id), ownCampus: entry.campus, district: id });
    for (const [campus, band] of Object.entries(own.gradeBands)) all.gradeBands[named(campus, id).toLowerCase()] = band;
    // Teacher matches are by campus, so they follow the campus's name here.
    for (const [key, teacher] of Object.entries(own.teacherAliases)) {
      const split = key.indexOf("|");
      all.teacherAliases[`${named(key.slice(0, split), id)}${key.slice(split)}`] = teacher;
    }
    if (own.schoolYearStart) starts.push(own.schoolYearStart);
  }
  all.holidaySet = everyoneOff ?? new Set();
  all.cycleTiming = timings.size <= 1 ? (all.timingByDistrict.values().next().value ?? readCycleTiming(null)) : null;
  all.schoolYearStart = starts.length ? new Date(Math.min(...starts)) : null;
  return all;
}

/// One observation as the pages use it. Look-for scores: a number 1–4, or null for N/A.
/// `record`: where it came from in Observation Hub (its row and district), for opening and releasing.
function observation(item, record = null) {
  const scores = {};
  for (const [lookFor, score] of Object.entries(item.scores ?? {})) {
    scores[lookFor] = score?.rating?._0 ?? null;
  }
  const teacherRaw = rawName(item.staffLastName, item.staffFirstName);
  const observerRaw = rawName(item.evaluatorLastName, item.evaluatorFirstName);
  return {
    id: item.id,
    teacher: displayName(teacherRaw),
    observer: displayName(observerRaw),
    employeeID: item.employeeID ?? "",
    school: item.school ?? "",
    grade: item.gradeLevel ?? "",
    subject: item.subject ?? "",
    form: item.form ?? "",
    date: item.date != null ? new Date(item.date * 1000) : null,
    documentStatus: releasedStatus(item),
    beginTime: item.beginTime ?? "",
    endTime: item.endTime ?? "",
    scores,
    actionSteps: item.actionSteps ?? [],
    nextActionStep: item.nextActionStep ?? "",
    notes: item.notes ?? "",
    // Scores as the app keeps them (N/A apart from blank), entered observations' own sections, and
    // the record as stored (for releasing).
    scoreLabels: Object.fromEntries(Object.entries(item.scores ?? {}).map(([lookFor, score]) => [lookFor, score?.rating?._0 != null ? String(score.rating._0) : "N/A"])),
    entry: item.entry ?? null,
    releasedInApp: item.releasedInApp ?? null,
    rowID: record?.rowID ?? null,
    // Who it belongs to in Observation Hub (the database links uploads to people), or who entered it.
    ownerID: record?.ownerID ?? item.entry?.observerPersonID ?? null,
    districtID: record?.districtID ?? null,
    raw: record ? item : null,
  };
}

/// The export's Document Status, except that an observation released in the app (still "Not
/// Viewable" in its export) reads as released on that day (the app's `releasedInApp`).
function releasedStatus(item) {
  const status = item.documentStatus ?? "";
  const pad = (n) => String(n).padStart(2, "0");
  // Opened by its teacher in Observation Hub (0022 `viewedInApp`): Viewed on that day, unless the
  // export already says Viewed.
  if (item.viewedInApp != null && !/^viewed/i.test(status.trim())) {
    const day = new Date(item.viewedInApp * 1000);
    return `Viewed on ${pad(day.getMonth() + 1)}/${pad(day.getDate())}/${day.getFullYear()}`;
  }
  if (item.releasedInApp == null || !/not viewable/i.test(status)) return status;
  const day = new Date(item.releasedInApp * 1000);
  return `Viewable on ${pad(day.getMonth() + 1)}/${pad(day.getDate())}/${day.getFullYear()}`;
}

/// The app's "unscored": every look-for blank or N/A.
export function hasNoScores(observation) {
  return !Object.values(observation.scores).some((score) => score != null);
}

/// Each shared zone carries its own trimmed copy of the settings; together they're the
/// settings this person sees (SyncedLookups.merged in the app).
function mergeSettings(copies) {
  const merged = {
    nameCorrections: {}, schoolYearStart: null, holidays: [], routines: [], pastSchoolYears: [],
    tierHistory: {}, newTeacherIDs: new Set(), tia: {}, doi: new Set(), uploadedLists: new Set(), gradeBands: {}, leaders: [], leaderWeeklyGoal: null, roster: [],
    observerAliases: {}, teacherAliases: {}, categoryOverrides: {}, phaseOverrides: {}, copies,
  };
  const leaderKeys = new Set();
  const rosterKeys = new Set();
  for (const copy of copies) {
    Object.assign(merged.nameCorrections, copy.nameCorrections ?? {});
    // Feedback cycle sheet observer names matched to observers (Data Quality in the app).
    Object.assign(merged.observerAliases, copy.observerAliases ?? {});
    // Feedback cycle teachers matched in Data Quality ("campus|sheet name" → name as imported).
    Object.assign(merged.teacherAliases, copy.teacherAliases ?? {});
    // Action steps the admin moved to another category (Action Step Mapping in the app).
    Object.assign(merged.categoryOverrides, copy.categoryMap?.overrides ?? {});
    // Phases changed in Action Step Mapping (absent until the district changes one).
    Object.assign(merged.phaseOverrides, copy.categoryMap?.phaseOverrides ?? {});
    // Each campus's copy holds only its own teachers' tiers and new-teacher status.
    for (const [id, history] of Object.entries(copy.tierHistory?.entries ?? {})) {
      merged.tierHistory[id] ??= history.map((entry) => ({ tier: entry.tier, effectiveDate: new Date(entry.effectiveDate * 1000) }));
    }
    for (const id of copy.newTeacherIDs ?? []) merged.newTeacherIDs.add(id);
    // TIA designations and DOI teachers (public), and which teacher lists the district uploaded.
    Object.assign(merged.tia, copy.tiaDesignations ?? {});
    for (const id of copy.doiTeacherIDs ?? []) merged.doi.add(id);
    for (const list of copy.uploadedLists ?? []) merged.uploadedLists.add(list);
    for (const [campus, band] of Object.entries(copy.gradeBands ?? {})) merged.gradeBands[campus.toLowerCase()] = band;
    // Each campus's copy names only its own leaders and roster.
    for (const leader of copy.leaders ?? []) {
      const key = `${leader.name.toLowerCase()}|${leader.campus}`;
      if (!leaderKeys.has(key)) { leaderKeys.add(key); merged.leaders.push(leader); }
    }
    merged.leaderWeeklyGoal ??= copy.leaderWeeklyGoal ?? null;
    for (const entry of copy.roster ?? []) {
      const key = `${entry.campus}|${entry.employeeID}`;
      if (!rosterKeys.has(key)) { rosterKeys.add(key); merged.roster.push(entry); }
    }
    if (merged.schoolYearStart == null && copy.schoolYearStart != null) {
      merged.schoolYearStart = new Date(copy.schoolYearStart * 1000);
    }
    if (merged.holidays.length === 0 && copy.holidays?.length) merged.holidays = copy.holidays;
    if (merged.routines.length === 0 && copy.routines?.length) merged.routines = copy.routines;
    if (merged.pastSchoolYears.length === 0 && copy.pastSchoolYears?.length) merged.pastSchoolYears = copy.pastSchoolYears;
  }
  // School days before a feedback cycle is delayed (Settings › Feedback Cycles in the app).
  merged.cycleTiming = readCycleTiming(copies.find((c) => c?.cycleTiming != null)?.cycleTiming);
  return merged;
}

/// What a shared zone holds, from the markers in its name (see CloudRecords in the app).
export function zoneKind(zoneName) {
  if (zoneName.includes("Person-")) return "Your Profile Access";
  if (zoneName.endsWith("Board-Numbers")) return "Leader Board (Numbers)";
  if (zoneName.endsWith("Board")) return "Leader Board";
  if (zoneName.includes("Tier-Teacher-")) return "Teacher Settings";
  if (zoneName.includes("TTESS-Teacher-")) return "Teacher · T-TESS";
  if (zoneName.includes("Cycles-Teacher-")) return "Teacher · Feedback Cycles";
  if (zoneName.includes("Teacher-")) return "Teacher · Observations";
  if (zoneName.includes("TTESS-Campus-")) return "Campus · T-TESS";
  if (zoneName.includes("Cycles-Campus-")) return "Campus · Feedback Cycles";
  if (zoneName.includes("Campus-")) return "Campus · Observations";
  return "Other";
}

/// "District-x-TTESS-Campus-North-Elementary" → "North Elementary", for zones with no records.
/// The app's zone-name slug (CloudRecords.slug): anything but letters and digits becomes "-".
function slug(text) {
  return text.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 170) || "Unknown";
}

function zoneLabel(zoneName) {
  if (zoneName.endsWith("Board") || zoneName.endsWith("Board-Numbers")) return "District Leader Board";
  if (zoneName.includes("Person-")) return "Your Profile";
  const marker = zoneName.lastIndexOf("Campus-");
  return marker >= 0 ? zoneName.slice(marker + "Campus-".length).replaceAll("-", " ") : zoneName;
}

// MARK: Checking records

const isPlainObject = (value) => value != null && typeof value === "object" && !Array.isArray(value);
const isText = (value) => value == null || typeof value === "string";
const textKeys = ["id", "form", "processName", "staffFirstName", "staffLastName", "employeeID", "subject", "gradeLevel", "additionalInfo",
  "formType", "beginTime", "endTime", "documentStatus", "evaluatorFirstName", "evaluatorLastName", "evaluatorTitle", "school", "notes", "nextActionStep"];
const numberKeys = ["date", "removedOn", "releasedInApp", "viewedInApp"];

/// Whether a record has the app's ClassroomObservation shape where the pages read it.
const cycleTextKeys = ["campus", "teacher", "gradeLevel", "classPeriod", "subject", "observer", "actionStepCategory", "actionStep", "progress", "notes"];
/// Whether a feedback cycle record is the app's shape (CoachingRecord).
function wellFormedCycle(item) {
  return isPlainObject(item) && cycleTextKeys.every((key) => item[key] == null || typeof item[key] === "string")
    && ["observationDate", "feedbackDate", "followUpDate"].every((key) => item[key] == null || Number.isFinite(item[key]));
}

function wellFormed(item) {
  if (!isPlainObject(item)) return false;
  if (!textKeys.every((key) => isText(item[key]))) return false;
  if (!numberKeys.every((key) => item[key] == null || (typeof item[key] === "number" && Number.isFinite(item[key])))) return false;
  if (item.scores != null && !(isPlainObject(item.scores) && Object.values(item.scores).every(isPlainObject))) return false;
  if (item.actionSteps != null && !(Array.isArray(item.actionSteps) && item.actionSteps.every((s) => isPlainObject(s) && isText(s.name) && isText(s.phase)))) return false;
  if (item.entry != null && !isPlainObject(item.entry)) return false;
  return true;
}
