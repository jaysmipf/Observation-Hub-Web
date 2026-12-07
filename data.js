// Loading what's shared with the signed-in person from the app's iCloud container, keeping a
// copy in the browser (IndexedDB) so the site opens quickly, and turning the app's records into
// plain objects. Mirrors the app's SharedSync: read-only, notes never arrive.

import { rawName, displayName, setNameCorrections } from "./names.js";
import { holidayDays, setCampusHolidays } from "./metrics.js";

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

// MARK: Fetching

/// The cached copy for this person and environment, or null.
export function cachedZones(cacheKey) {
  return readCache(cacheKey);
}

/// Brings the cached copy up to date: new zones in full, known zones by their changes since
/// the last visit, and zones no longer shared removed. Returns the updated copy. `filter` keeps
/// only some zones (the admin's own data: see `isOwnDataZone`); `own` marks them as the admin's.
export async function refreshZones(database, cacheKey, onProgress, { filter = null, own = false } = {}) {
  const cached = (await readCache(cacheKey)) ?? { zones: {} };
  const response = await database.fetchAllRecordZones();
  throwIfErrors(response);
  const zones = {};
  const list = (response.zones ?? []).filter((zone) => !filter || filter(zone.zoneID.zoneName));
  for (const [index, zone] of list.entries()) {
    onProgress?.(index + 1, list.length);
    const name = zone.zoneID.zoneName;
    const known = cached.zones[name];
    try {
      zones[name] = await fetchZone(database, zone.zoneID, known);
    } catch (error) {
      // An expired change token or similar: start that zone over.
      console.warn("Reloading zone in full", name, error);
      zones[name] = await fetchZone(database, zone.zoneID, null);
    }
    if (own) zones[name].own = true;
  }
  if (!own) await findAccountEmail(database, zones);
  const updated = { zones, savedAt: Date.now() };
  await writeCache(cacheKey, updated);
  return updated;
}

async function fetchZone(database, zoneID, known) {
  const records = { ...(known?.records ?? {}) };
  let syncToken = known?.syncToken;
  let email = known?.email ?? null;
  let moreComing = true;
  while (moreComing) {
    const response = await database.fetchRecordZoneChanges({ zoneID, syncToken });
    throwIfErrors(response);
    const zone = response.zones[0];
    for (const record of zone.records ?? []) {
      if (record.deleted) {
        delete records[record.recordName];
      } else if (record.recordType === "cloudkit.share") {
        // The share says which email address it was sent to for the person signed in.
        email = shareEmail(record) ?? email;
      } else {
        records[record.recordName] = { type: record.recordType, payload: payload(record) };
      }
    }
    syncToken = zone.syncToken;
    moreComing = zone.moreComing;
  }
  return { zoneID, syncToken, records, ...(email ? { email } : {}) };
}

/// The signed-in person's email address on a share record, if CloudKit includes it.
function shareEmail(record) {
  const me = record.currentUserParticipant
    ?? (record.participants ?? []).find((p) => p.isCurrentUser || p.userIdentity?.isCurrentUser);
  return me?.userIdentity?.lookupInfo?.emailAddress ?? null;
}

/// Zones cached before the email was kept never send their share record again, so one share
/// is looked up directly when no zone has the email yet.
async function findAccountEmail(database, zones) {
  const list = Object.values(zones);
  if (list.length === 0 || list.some((zone) => zone.email)) return;
  const zone = list[0];
  try {
    const response = await database.fetchRecords([{ recordName: "cloudkit.zoneshare", zoneID: zone.zoneID }]);
    const record = response.records?.[0];
    const email = record && !record.serverErrorCode ? shareEmail(record) : null;
    if (email) zone.email = email;
  } catch (error) {
    console.warn("Couldn't read the share for the signed-in email", error);
  }
}

/// The email address shares were sent to for the person signed in, from any shared zone.
export function accountEmail(cache) {
  for (const zone of Object.values(cache?.zones ?? {})) {
    if (zone.email) return zone.email;
  }
  return null;
}

/// A record's data: the app stores each item as JSON in its "payload" bytes field.
function payload(record) {
  const value = record.fields?.payload?.value;
  if (!value) return null;
  try {
    const text = typeof value === "string"
      ? new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)))
      : new TextDecoder().decode(value);
    return JSON.parse(text);
  } catch (error) {
    console.warn("Couldn't read a record", record.recordName, error);
    return null;
  }
}

export function throwIfErrors(response) {
  if (response?.hasErrors) throw response.errors[0];
}

/// The admin's own zones worth reading from their private database: each district's settings
/// (Lookups) and its campus zones (observations, T-TESS, feedback cycles, notes already blanked).
/// Notes zones and the copies made for sharing (teachers, the Leader Board, people) are left out,
/// so nothing is counted twice and notes never reach the browser.
export function isOwnDataZone(zoneName) {
  if (!zoneName.startsWith("District-")) return false;
  if (zoneName.includes("-Campus-")) return true;
  return zoneName.endsWith("-Lookups");
}

/// The shared copy and the admin's own data together (zone names never overlap: one is shared
/// with this person, the other is theirs).
export function combineCaches(shared, own) {
  if (!shared && !own) return null;
  return { zones: { ...(shared?.zones ?? {}), ...(own?.zones ?? {}) }, savedAt: Math.max(shared?.savedAt ?? 0, own?.savedAt ?? 0) };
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
  const districtByCampus = {};
  const ownDistricts = new Set();

  for (const zone of allZones) {
    const counts = { observations: 0, ttess: 0, cycles: 0 };
    let label = "";
    const id = districtOfZone(zone.zoneID.zoneName);
    const keep = included(zone);
    const note = (campus) => {
      if (!isAllDistricts || !campus) return campus;
      const shown = named(campus, id);
      districtByCampus[shown] = districtName(id);
      if (settings.holidaysByDistrict?.has(id)) campusHolidays.set(shown, settings.holidaysByDistrict.get(id));
      return shown;
    };
    for (const [name, record] of Object.entries(zone.records)) {
      const item = record.payload;
      if (!item) continue;
      if (name.startsWith("obs-")) {
        if (item.removedOn != null) continue;
        counts.observations += 1;
        label ||= item.school;
        if (keep) observations.push({ ...observation(item), school: note(item.school) });
      } else if (name.startsWith("ttess-")) {
        if (item.details?.removedOn != null) continue;
        counts.ttess += 1;
        label ||= item.details?.school;
        if (keep) ttess.push({ ...observation(item.details), school: note(item.details?.school), ratings: item.ratings ?? {} });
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
  if (isAllDistricts) settings.districtByCampus = districtByCampus;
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
  // Like the app: with only teachers shared (no campus), just Teacher Profile (and the board).
  const hasCampusShares = zones.some((z) => z.zoneName.includes("Campus-"));
  const hasTeacherShares = zones.some((z) => z.zoneName.includes("Teacher-"));
  return {
    observations, ttess, cycles, settings, zones, hasCampusShares, hasTeacherShares,
    ranking: rankingNumbers ?? ranking, hasRankingNumbers: rankingNumbers != null, myAccess,
    districts: multiple ? districts : [], districtChoice: multiple ? choice : null, isAllDistricts, ownsDistrict,
    // Each shown district's license text (from its settings copies), for the plan check.
    licenses: [...copiesByDistrict].map(([id, copies]) => ({ id, name: districtName(id), text: copies.find((c) => c.license)?.license ?? null })),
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

/// All Districts' settings (the app's loadCombined): each district's copies merged on their own,
/// then combined. Campus names follow `named`; holidays stay per district (`holidaysByDistrict`),
/// with the days every district is off for counts that span them; no PM Routines.
function combinedSettings(copiesByDistrict, named) {
  const all = mergeSettings([...copiesByDistrict.values()].flat());
  all.isAllDistricts = true;
  all.routines = [];
  all.roster = [];
  all.gradeBands = {};
  all.teacherAliases = {};
  all.holidaysByDistrict = new Map();
  let everyoneOff = null;
  let starts = [];
  for (const [id, copies] of copiesByDistrict) {
    const own = mergeSettings(copies);
    const days = holidayDays(own);
    all.holidaysByDistrict.set(id, days);
    everyoneOff = everyoneOff == null ? new Set(days) : new Set([...everyoneOff].filter((day) => days.has(day)));
    for (const entry of own.roster) all.roster.push({ ...entry, campus: named(entry.campus, id) });
    for (const [campus, band] of Object.entries(own.gradeBands)) all.gradeBands[named(campus, id).toLowerCase()] = band;
    // Teacher matches are by campus, so they follow the campus's name here.
    for (const [key, teacher] of Object.entries(own.teacherAliases)) {
      const split = key.indexOf("|");
      all.teacherAliases[`${named(key.slice(0, split), id)}${key.slice(split)}`] = teacher;
    }
    if (own.schoolYearStart) starts.push(own.schoolYearStart);
  }
  all.holidaySet = everyoneOff ?? new Set();
  all.schoolYearStart = starts.length ? new Date(Math.min(...starts)) : null;
  return all;
}

/// One observation as the pages use it. Look-for scores: a number 1–4, or null for N/A.
function observation(item) {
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
    documentStatus: item.documentStatus ?? "",
    beginTime: item.beginTime ?? "",
    endTime: item.endTime ?? "",
    scores,
    actionSteps: item.actionSteps ?? [],
    nextActionStep: item.nextActionStep ?? "",
  };
}

/// The app's "unscored": every look-for blank or N/A.
export function hasNoScores(observation) {
  return !Object.values(observation.scores).some((score) => score != null);
}

/// Each shared zone carries its own trimmed copy of the settings; together they're the
/// settings this person sees (SyncedLookups.merged in the app).
function mergeSettings(copies) {
  const merged = {
    nameCorrections: {}, schoolYearStart: null, holidays: [], routines: [],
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
  }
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
