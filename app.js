// Observation Insights on the web: phase 1 (proof of concept).
// Signs in with an Apple Account, accepts invitation links, reads what's been shared with
// this person from the app's iCloud container (the shared database), and shows counts and
// observations per week. Read-only: nothing is ever written.

import { config } from "./config.js";

const $ = (id) => document.getElementById(id);

CloudKit.configure({
  containers: [{
    containerIdentifier: config.containerIdentifier,
    apiTokenAuth: {
      apiToken: config.apiToken,
      persist: true,
      signInButton: { id: "apple-sign-in-button", theme: "black" },
      signOutButton: { id: "apple-sign-out-button", theme: "white-with-outline" },
    },
    environment: config.environment,
  }],
});

const container = CloudKit.getDefaultContainer();
const database = container.sharedCloudDatabase;
let weeklyChart;

// MARK: Signing in

async function start() {
  try {
    const user = await container.setUpAuth();
    if (user) signedIn(user); else signedOut();
  } catch (error) {
    showError("Couldn't connect to iCloud", error);
  }
}

function signedOut() {
  isSignedIn = false;
  $("signed-in").hidden = true;
  $("signed-out").hidden = false;
  $("user-name").textContent = "";
  container.whenUserSignsIn().then(signedIn).catch((error) => {
    showError("Sign in didn't finish", error);
    // Listen again, so trying the sign-in button again works without reloading the page.
    signedOut();
  });
}

// The sign-in window doesn't always report back to the page, so check again when the person
// returns to it while it still shows Sign In.
window.addEventListener("focus", async () => {
  if ($("signed-out").hidden) return;
  try {
    const user = await container.setUpAuth();
    if (user) signedIn(user);
  } catch { /* still signed out */ }
});

let isSignedIn = false;

function signedIn(user) {
  if (isSignedIn) return;
  isSignedIn = true;
  $("signed-out").hidden = true;
  $("signed-in").hidden = false;
  const name = [user.nameParts?.givenName, user.nameParts?.familyName].filter(Boolean).join(" ");
  $("user-name").textContent = name || user.lookupInfo?.emailAddress || "Signed in";
  container.whenUserSignsOut().then(signedOut);
  load();
}

// MARK: Accepting invitations

/// The iCloud share IDs in a pasted invitation: the app's link
/// ("observationinsights://accept?share=…") or the iCloud links listed in the message.
function shareIDs(text) {
  let decoded = text;
  try { decoded = decodeURIComponent(text); } catch { /* keep the text as pasted */ }
  const ids = [...decoded.matchAll(/icloud\.com\/share\/([A-Za-z0-9_-]+)/g)].map((match) => match[1]);
  return [...new Set(ids)];
}

async function acceptInvitation() {
  const ids = shareIDs($("invitation").value);
  const status = $("accept-status");
  if (ids.length === 0) {
    status.textContent = "No invitation links were found.";
    return;
  }
  $("accept-button").disabled = true;
  status.textContent = `Accepting ${ids.length} ${ids.length === 1 ? "invitation" : "invitations"}…`;
  try {
    const response = await container.acceptShares(ids);
    if (response?.hasErrors) {
      const failed = response.errors.length;
      status.textContent = `${ids.length - failed} accepted, ${failed} couldn't be.`;
      console.warn("acceptShares errors", response.errors);
    } else {
      status.textContent = `Accepted ${ids.length}.`;
      $("invitation").value = "";
    }
    await load();
  } catch (error) {
    status.textContent = "";
    showError("Couldn't accept the invitation", error);
  } finally {
    $("accept-button").disabled = false;
  }
}

// MARK: Loading shared data

async function load() {
  hideError();
  $("load-status").textContent = "Loading…";
  try {
    const zonesResponse = await database.fetchAllRecordZones();
    throwIfErrors(zonesResponse);
    const zones = zonesResponse.zones ?? [];
    if (zones.length === 0) {
      $("load-status").textContent = "Nothing has been shared with this Apple Account yet. Paste an invitation above.";
      $("zones-table").hidden = true;
      $("chart-card").hidden = true;
      return;
    }
    const results = [];
    for (const zone of zones) {
      $("load-status").textContent = `Loading ${results.length + 1} of ${zones.length}…`;
      results.push({ zone, records: await fetchAllRecords(zone.zoneID) });
    }
    show(results);
  } catch (error) {
    $("load-status").textContent = "";
    showError("Couldn't load the shared data", error);
  }
}

/// Every record in one shared zone, following CloudKit's pages until there are no more.
async function fetchAllRecords(zoneID) {
  const records = [];
  let syncToken;
  let moreComing = true;
  while (moreComing) {
    const response = await database.fetchRecordZoneChanges({ zoneID, syncToken });
    throwIfErrors(response);
    const zone = response.zones[0];
    records.push(...(zone.records ?? []).filter((record) => !record.deleted));
    syncToken = zone.syncToken;
    moreComing = zone.moreComing;
  }
  return records;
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

// MARK: Showing it

/// A readable name for a zone with no records to take a campus name from:
/// "District-x-TTESS-Campus-North-Elementary" → "North Elementary".
function zoneLabel(zoneName) {
  const marker = zoneName.lastIndexOf("Campus-");
  return marker >= 0 ? zoneName.slice(marker + "Campus-".length).replaceAll("-", " ") : zoneName;
}

/// What a shared zone holds, from the markers in its name (see CloudRecords in the app).
function zoneKind(zoneName) {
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

function show(results) {
  const tbody = $("zones-table").querySelector("tbody");
  tbody.replaceChildren();
  const observations = [];
  let totals = { observations: 0, ttess: 0, cycles: 0 };

  for (const { zone, records } of results) {
    const counts = { observations: 0, ttess: 0, cycles: 0 };
    let label = "";
    for (const record of records) {
      const name = record.recordName;
      if (name.startsWith("obs-")) {
        const item = payload(record);
        if (!item || item.removedOn) continue;
        counts.observations += 1;
        observations.push(item);
        label ||= item.school;
      } else if (name.startsWith("ttess-")) {
        const item = payload(record);
        if (!item || item.details?.removedOn) continue;
        counts.ttess += 1;
        label ||= item.details?.school;
      } else if (name.startsWith("til-")) {
        counts.cycles += 1;
        label ||= payload(record)?.campus;
      }
    }
    totals.observations += counts.observations;
    totals.ttess += counts.ttess;
    totals.cycles += counts.cycles;
    const row = tbody.insertRow();
    row.insertCell().textContent = label || zoneLabel(zone.zoneID.zoneName);
    row.insertCell().textContent = zoneKind(zone.zoneID.zoneName);
    for (const key of ["observations", "ttess", "cycles"]) {
      const cell = row.insertCell();
      cell.className = "number";
      cell.textContent = counts[key].toLocaleString();
    }
  }

  const total = tbody.insertRow();
  total.innerHTML = "<th>Total</th><th></th>";
  for (const key of ["observations", "ttess", "cycles"]) {
    const cell = document.createElement("th");
    cell.className = "number";
    cell.textContent = totals[key].toLocaleString();
    total.appendChild(cell);
  }

  $("zones-table").hidden = false;
  $("load-status").textContent = `${results.length} shared ${results.length === 1 ? "area" : "areas"} · updated ${new Date().toLocaleTimeString()}`;
  showWeeklyChart(observations);
}

/// The Monday that starts the week a date falls in (dates are seconds since 1970).
function weekStart(seconds) {
  const date = new Date(seconds * 1000);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date;
}

function showWeeklyChart(observations) {
  const counts = new Map();
  for (const observation of observations) {
    if (observation.date == null) continue;
    const key = weekStart(observation.date).getTime();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const observed = [...counts.keys()].sort((a, b) => a - b);
  $("chart-card").hidden = observed.length === 0;
  if (observed.length === 0) return;
  // Every week from the first to the last, so a week without observations shows as 0.
  const weeks = [];
  for (let week = new Date(observed[0]); week.getTime() <= observed.at(-1); week.setDate(week.getDate() + 7)) {
    weeks.push(weekStart(week.getTime() / 1000).getTime());
  }

  const labels = weeks.map((time) => new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
  const data = weeks.map((time) => counts.get(time) ?? 0);
  weeklyChart?.destroy();
  weeklyChart = new Chart($("weekly-chart"), {
    type: "bar",
    data: { labels, datasets: [{ label: "Observations", data, backgroundColor: "#1071b6", borderRadius: 4 }] },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
    },
  });
}

// MARK: Errors

function throwIfErrors(response) {
  if (response?.hasErrors) throw response.errors[0];
}

function showError(message, error) {
  console.error(message, error);
  const detail = error?.reason || error?.serverErrorCode || error?.ckErrorCode || error?.message || "";
  $("error").textContent = detail ? `${message}: ${detail}` : message;
  $("error").hidden = false;
}

function hideError() {
  $("error").hidden = true;
}

$("accept-button").addEventListener("click", acceptInvitation);
$("refresh-button").addEventListener("click", load);
start();
