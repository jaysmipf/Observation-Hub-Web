// Observation Hub on the web: sign in with a work email (account.js), and see the districts
// your roles cover (remote.js, roles.js) with the same pages and filters as the app. The public
// sample (/sample) needs no sign-in.

import { config } from "./config.js";
import { cachedZones, buildData, clearCache } from "./data.js";
import { filters, dimensions, dateChoices, options, setSelection, clearFilters, activeCount, hiddenSummary, summary, save } from "./filters.js";
import { el, clearCharts, displayDate, prepareForPrint, restoreAfterPrint, showNote } from "./ui.js";
import { addCardActions } from "./exports.js";
import { setDistrictColors } from "./theme.js";
import { trendsPage } from "./trends.js";
import { lookForsPage } from "./lookfors.js";
import { dataTablePage } from "./datatable.js";
import { leaderBoardPage } from "./leaderboard.js";
import { campusProfilePage } from "./campusprofile.js";
import { ttessTrendsPage, ttessDimensionsPage, isRated } from "./ttess.js";
import { documentStatusPage } from "./docstatus.js";
import { cyclesPage, cycleFilterBar } from "./cycles.js";
import { atAGlancePage } from "./glance.js";
import { teacherProfilePage, nothingReleased, nothingReleasedCard } from "./teacherprofile.js";
import { teacherGrowthPage, observerCalibrationPage } from "./growth.js";
import { observerProfilePage, observerAccess } from "./observerprofile.js";
import { coveragePage } from "./coverage.js";
import { actionStepsPage } from "./actionsteps.js";
import { settingsPage, identity } from "./settings.js";
import { helpPage, openQuickStart, showWelcomeIfNeeded } from "./help.js";
import { applyTheme } from "./theme.js";
import { storage, setTemporaryStorage } from "./storage.js";
import { icon } from "./icons.js";
import { followDates } from "./showing.js";
import { isSample, loadSample, sampleRanking, rankingPeriods } from "./sample.js";
import { watchIdle, hasBeenIdle, markActive, clearActivity } from "./idle.js";
import { startAccount, signOut as accountSignOut, reloadRoles } from "./account.js";
import { loadRemoteCache, lastChanged, accessKey, districtKey as remoteDistrictKey, entersObservations, usesCycles, makesCycles, uploadsCycles } from "./remote.js";
import { roleAccess, combinedAccess, pageAllowed, caseloadText } from "./roles.js";
import { displayName, firstLast } from "./names.js";
import { profileKinds, profileReportsCard, openProfileReportsDialog, profileSubjects, printableProfile, countText } from "./profilereports.js";
import { supabase } from "./account.js";
import { observationsPage, evaluationsPage, configureObservations } from "./observe.js";
import { peoplePage, requestAccessReview } from "./people.js";
import { districtSettingsPage } from "./districtsettings.js";
import { dataImportsPage } from "./teacherfiles.js";
import { dataQualityPage } from "./dataquality.js";
import { districtsPage } from "./districts.js";
import { regionalUsersPage, superAdminsPage } from "./hubadmin.js";
import { inboxPage, loadInbox, unreadCount, inboxSettingsCard, saveGoal, adoptGoal } from "./inbox.js";
import { thisWeekPage } from "./thisweek.js";
import { samplePeople, sampleRoleAccess, narrowForRole, samplePeoplePage, previewText } from "./sampleroles.js";
import { savedViewsButton } from "./savedviews.js";
import { viewedPerson, viewedAccess, viewedFirstPage, narrowForPerson, viewedLeaderCounts, viewOnlyClient, recordViewAs, viewAsBanner, viewAsClosedPage } from "./viewas.js";
import { sampleClient, seedSample, sampleZone, sampleLookups, sampleDistrict, sampleObservers, sampleMe, setSampleMe, personOf, resetSample, setSampleSetup } from "./sampledb.js";

const $ = (id) => document.getElementById(id);

const viewKey = "observationHubView";

const state = {
  data: buildData(null),
  page: storage.getItem("observationHubPage") || "glance",
  openFilter: null,
  /// Choices shared by pages and remembered in this browser: Period, Group By, and whether
  /// Trends' table shows every group.
  view: { grain: "week", grouping: "campus", tableExpanded: false, ...JSON.parse(storage.getItem(viewKey) || "{}") },
};
let cacheKey = "";
let isSignedIn = false;
/// The data as last loaded, so choosing another district rebuilds without fetching.
let lastCache = null;
const districtKey = "observationHubDistrict";

/// Builds the pages' data for the chosen district (or All Districts). All Districts groups by
/// District and has no PM Routines; one district groups by Campus.
function rebuild(cache) {
  lastCache = cache;
  state.data = buildData(cache, storage.getItem(districtKey) ?? "all");
  // Signed in to a district from Observation Hub: "your" observations are the ones you own.
  state.data.myPersonID = supabaseMode && !isSample && myID() && !state.data.isAllDistricts ? myID() : null;
  // Admins: people waiting for an email or activation in the shown district (Feedback Cycles' note).
  const shownRemote = supabaseMode ? shownDistrict() : null;
  state.data.waitingPeople = shownRemote ? cache?.remote?.districts?.[shownRemote.id]?.waiting ?? [] : [];
  // Names of the people cycles are assigned to (assignees, follow-up people, and people waiting for
  // an email), from every downloaded district, so All Districts has them too.
  const downloaded = Object.values(cache?.remote?.districts ?? {});
  // The public sample's people are its observers ("sample:<name>").
  state.data.samplePeople = isSample ? Object.fromEntries(sampleObservers().map((name) => [personOf(name).toLowerCase(), name])) : {};
  state.data.personNames = Object.fromEntries([
    ...downloaded.flatMap((t) => t?.waiting ?? []).map((p) => [String(p.personID).toLowerCase(), p.name]),
    ...downloaded.flatMap((t) => t?.people ?? []).map((p) => [String(p.person_id).toLowerCase(), p.name]),
  ]);
  // Viewing as someone: only what the database would give them. The whole district's data stays
  // aside for the leader counts, which the database works out from every campus.
  const full = state.data;
  if (viewing) state.data = narrowForPerson(full, viewing);
  // Observation Hub: Observer Profiles follow the person's roles (every observer; an observer's
  // own, My Profile; or none).
  if (supabaseMode) {
    const access = currentAccess();
    state.data.myAccess = access.seesObserverProfiles ? { canSeeObserverProfiles: true }
      : access.isObserver ? { observer: myObserverName() } : null;
    state.data.boardAccess = access;
  }
  // One district: its Leader Board ranks are worked out here
  // (from the database's leader counts for campus users and coaches).
  if (state.data.ownsDistrict) {
    const district = shownDistrict();
    const remote = supabaseMode && district && state.data.boardAccess?.usesLeaderBoardCounts
      ? (grain, period) => viewing ? viewedLeaderCounts(full, period) : leaderCounts.get(leaderCountKey(district, grain, period)) ?? null : undefined;
    setRanking((data) => sampleRanking(data, remote));
  } else {
    setRanking(null);
  }
  // The district's colors, when its admins chose some (All Districts and the sample keep this browser's).
  setDistrictColors(state.data.isAllDistricts ? null : state.data.settings?.copies?.[0]?.colors ?? null);
  if (state.data.isAllDistricts) {
    if (state.view.grouping === "campus") state.view.grouping = "district";
    if (state.view.grain === "pmRoutine") state.view.grain = "week";
  } else if (state.view.grouping === "district") {
    state.view.grouping = "campus";
  }
}

function chooseDistrict(choice) {
  if (viewing) {
    showNote(`Stopped viewing as ${firstLast(viewing.name)}`);
    stopViewing(false);
  }
  storage.setItem(districtKey, choice);
  filters.selections = {};
  save();
  rebuild(lastCache);
  showUpdated();
  render();
  // Campus users' and coaches' Leader Boards rank every campus from the database's counts.
  if (supabaseMode && isSignedIn) loadLeaderCounts().then((loaded) => { if (loaded) { rebuild(lastCache); render(); } });
}

function setView(changes) {
  Object.assign(state.view, changes);
  storage.setItem(viewKey, JSON.stringify(state.view));
  render();
}

// MARK: Signing in

/// The signed-in person (name and work email), shown under the district like the app's sidebar.
let signedInEmail = "";
let signedInName = "";

function showAccount() {
  // Initials for the collapsed sidebar: "Smith, Jay" → "JS"; an email → its first letter.
  const [last, first] = (signedInName || "").split(",").map((part) => part.trim());
  const initials = first && last ? `${first[0]}${last[0]}` : (signedInName || signedInEmail).slice(0, 1);
  $("account-initials").textContent = initials.toUpperCase();
  $("account-initials").title = [signedInName, signedInEmail].filter(Boolean).join(" · ");
  $("account-initials").setAttribute("aria-label", `Account: ${signedInName || signedInEmail}`);
  $("account-name").textContent = signedInName || signedInEmail;
  $("account-email").textContent = signedInName ? signedInEmail : "";
  $("account-email").title = signedInEmail;
  $("account-row").hidden = !signedInEmail || isSample;
}

function confirmSignOut() {
  if (confirm("Sign out of Observation Hub?\n\nYour districts' data is removed from this browser until you sign in again.")) accountSignOut();
}
$("sign-out").addEventListener("click", confirmSignOut);

/// The collapsed sidebar's account menu (the initials): who's signed in, and Sign Out….
function setAccountMenuOpen(open) {
  const menu = $("account-menu");
  if (open) {
    const box = $("account-initials").getBoundingClientRect();
    menu.style.left = `${box.right + 8}px`;
    menu.style.top = `${box.top}px`;
    menu.replaceChildren(
      el("strong", {}, signedInName || signedInEmail),
      ...(signedInName ? [el("span", { className: "muted small" }, signedInEmail)] : []),
      el("button", { type: "button", className: "secondary small", onClick: () => { setAccountMenuOpen(false); confirmSignOut(); } }, "Sign Out…"));
  }
  menu.hidden = !open;
  $("account-initials").setAttribute("aria-expanded", String(open));
}
$("account-initials").addEventListener("click", (event) => {
  event.stopPropagation();
  setAccountMenuOpen($("account-menu").hidden);
});
document.addEventListener("click", (event) => {
  if (!$("account-menu").hidden && !$("account-menu").contains(event.target)) setAccountMenuOpen(false);
});
document.addEventListener("keydown", (event) => { if (event.key === "Escape") setAccountMenuOpen(false); });

// MARK: The public sample

/// observationhub.app/sample: the fictional Sample District, as a district leader shared every
/// campus would see it, with no sign-in.
async function startSample() {
  await askForSampleCode();
  watchSampleIdle();
  isSignedIn = true;
  $("signed-out").hidden = true;
  $("signed-in").hidden = false;
  $("sample-banner").hidden = false;
  $("stop-sample-view").addEventListener("click", () => viewSampleAs(null));
  document.body.classList.add("sample");
  $("account-row").hidden = true;
  // "/sample" redirects to "/?sample"; show the short address again.
  if (location.pathname !== "/sample/") history.replaceState(null, "", "/sample/");
  $("sync-status").textContent = "Loading the sample…";
  try {
    sampleFile = await loadSample();
    seedSample(sampleFile.zones[sampleZoneKey()], sampleLookupsZone()?.records?.lookups?.payload);
    refreshSample(false);
    $("sync-status").textContent = "Sample data";
  } catch (error) {
    $("sync-status").textContent = "";
    showError("Couldn't load the sample", error);
  }
  render();
}

/// The sample's access code (config.sampleAccessCodeHash): asked once, then remembered until
/// the visitor presses Exit Sample or leaves the sample unused for config.idleSignOutMinutes.
const sampleAccessKey = "observationHubSampleAccess";
const sampleActiveKey = "observationHubSampleLastActive";
const sampleNoteKey = "observationHubSampleNote";

async function askForSampleCode() {
  const expected = config.sampleAccessCodeHash;
  if (!expected) return;
  const hash = async (code) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  // A remembered code left unused past the limit is asked for again.
  if (localStorage.getItem(sampleAccessKey) === expected && hasBeenIdle(config.idleSignOutMinutes, sampleActiveKey)) {
    sessionStorage.setItem(sampleNoteKey, lockedNote());
    localStorage.removeItem(sampleAccessKey);
  }
  if (localStorage.getItem(sampleAccessKey) === expected) return;
  if (location.pathname !== "/sample/") history.replaceState(null, "", "/sample/");
  const note = sessionStorage.getItem(sampleNoteKey);
  sessionStorage.removeItem(sampleNoteKey);
  $("sample-gate-note").textContent = note ?? "";
  $("sample-gate-note").hidden = !note;
  $("signed-out").hidden = true;
  $("sample-gate").hidden = false;
  $("sample-code").focus();
  await new Promise((resolve) => {
    $("sample-code-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const code = $("sample-code").value.replace(/\D/g, "");
      if (await hash(code) === expected) {
        localStorage.setItem(sampleAccessKey, expected);
        markActive(sampleActiveKey);
        $("sample-gate").hidden = true;
        resolve();
      } else {
        $("sample-code-error").textContent = "That code isn't right. Check it and try again.";
        $("sample-code-error").hidden = false;
        $("sample-code").select();
      }
    });
  });
}

const lockedNote = () => `The sample closed after ${config.idleSignOutMinutes} minutes without use. Your changes are still here; enter the code to continue.`;

/// Closes the sample: forgets the access code (the visitor's changes stay in this browser) and
/// opens the code page again with a note saying why.
function closeSample(note) {
  localStorage.removeItem(sampleAccessKey);
  clearActivity(sampleActiveKey);
  sessionStorage.setItem(sampleNoteKey, note);
  location.replace("/sample/");
}

/// Exit Sample in the banner, and closing the sample after the same idle time as signing out.
function watchSampleIdle() {
  if (!config.sampleAccessCodeHash) {
    $("exit-sample").hidden = true;
    return;
  }
  const minutes = config.idleSignOutMinutes;
  const exit = () => closeSample("You've left the sample. Your changes are still here; enter the code to open it again.");
  $("exit-sample").addEventListener("click", exit);
  watchIdle({
    minutes, key: sampleActiveKey,
    onTimeout: () => closeSample(lockedNote()),
    onSignOut: exit,
    leaveLabel: "Exit Sample", stayLabel: "Keep Exploring",
    warning: (countdown) => ["The sample will close in ", countdown, ` because it hasn't been used for ${minutes} minutes. Your changes will be kept.`],
  });
}

/// The sample as loaded (before the visitor's changes), and its records zone's key.
let sampleFile = null;
const sampleZoneKey = () => Object.keys(sampleFile?.zones ?? {}).find((key) => key.endsWith("-Campus-All"));
const sampleLookupsKey = () => Object.keys(sampleFile?.zones ?? {}).find((key) => key.endsWith("-Lookups"));
const sampleLookupsZone = () => sampleFile?.zones?.[sampleLookupsKey()];

/// Rebuilds the sample's pages with the visitor's changes (kept in this browser by sampledb.js).
async function refreshSample(renders = true) {
  const key = sampleZoneKey();
  // The visitor's District Settings changes too.
  rebuild({ zones: { ...sampleFile.zones, [key]: sampleZone(sampleFile.zones[key]), [sampleLookupsKey()]: sampleLookups(sampleLookupsZone()) } });
  // Viewing the sample as one of its made-up people: People lists them from the whole sample;
  // the pages see only that role's data.
  state.data.samplePeopleList = samplePeople(state.data.observations, state.data.settings.roster);
  const full = { ...state.data };
  narrowForRole(state.data, samplePreview);
  // The role's Leader Board access; campus users and coaches rank every campus from the whole sample's counts.
  state.data.boardAccess = samplePreview ? currentSampleAccess() : undefined;
  const remote = state.data.boardAccess?.usesLeaderBoardCounts ? (grain, period) => viewedLeaderCounts(full, period) : undefined;
  setRanking((data) => sampleRanking(data, remote));
  await loadInbox();
  if (renders) render();
}

/// The made-up person the sample is viewed as (null: everything). In memory only.
let samplePreview = null;
let samplePreviewMe = null;

async function viewSampleAs(person) {
  // An observer is "you" in the sample (Mine, My Profile); put back who you were afterward.
  if (person?.role === "observer") {
    samplePreviewMe ??= sampleMe();
    setSampleMe(person.observer);
  } else if (samplePreviewMe != null) {
    setSampleMe(samplePreviewMe);
    samplePreviewMe = null;
  }
  samplePreview = person;
  seedSample(sampleFile.zones[sampleZoneKey()], sampleLookupsZone()?.records?.lookups?.payload);
  await refreshSample(false);
  if (!person) state.page = "people";
  else if (person.role === "teacher") { state.view.profileTeacher = person.employeeID; storage.setItem(viewKey, JSON.stringify(state.view)); state.page = "teacherProfile"; }
  else if (person.role === "observer") state.page = "thisWeek";
  else if (person.role !== "district_admin") state.page = "glance";
  render();
}

/// Tries another setup in the sample (District Settings › Setup).
async function changeSampleSetup(setup) {
  setSampleSetup(setup);
  seedSample(sampleFile.zones[sampleZoneKey()], sampleLookupsZone()?.records?.lookups?.payload);
  await refreshSample();
}

/// In the sample: who "you" are (one of the sample's observers) and Reset Sample Data.
function sampleBar() {
  // Viewing as someone: the banner says who; "You are" comes back afterward.
  if (!isSample || samplePreview) return null;
  const select = el("select", { "aria-label": "You are", onChange: async () => {
    setSampleMe(select.value);
    seedSample(sampleFile.zones[sampleZoneKey()], sampleLookupsZone()?.records?.lookups?.payload);
    await refreshSample();
  } }, sampleObservers().map((name) => el("option", { value: name, selected: name === sampleMe() }, name)));
  return el("section", { className: "card sample-bar print-hidden" },
    el("label", { className: "check" }, "You are:", select),
    el("p", { className: "muted" }, `${sampleHint()} Changes stay in this browser.`),
    el("button", { type: "button", className: "secondary destructive", onClick: async () => {
      if (!confirm("Reset the sample? Everything you entered or changed in it is removed.")) return;
      resetSample();
      seedSample(sampleFile.zones[sampleZoneKey()], sampleLookupsZone()?.records?.lookups?.payload);
      await refreshSample();
    } }, "Reset Sample Data"));
}

function sampleHint() {
  const enters = entersObservations(sampleDistrict), makes = makesCycles(sampleDistrict);
  if (enters && makes) return "Try the sample as one of its observers: enter observations, assign follow-ups, and work on feedback cycles.";
  const uploads = uploadsCycles(sampleDistrict);
  const tries = enters ? `enter observations${uploads ? " and look at uploaded feedback cycles" : ""}`
    : `look at uploaded observations${uploads ? " and feedback cycles" : makes ? ", and work on feedback cycles" : ""}`;
  return `Try the sample as one of its observers: ${tries}. Its setup is in District Settings.`;
}

// MARK: Observation Hub (Supabase)

// MARK: View As

/// Who an admin is viewing the open district as (viewas.js), and the admin's own filters and view
/// to put back. In memory only.
let viewing = null;
let beforeViewing = null;
/// Whose name and observations the pages treat as "you": the person being viewed, else the signed-in person.
const myID = () => viewing?.id ?? personID;
const myName = () => viewing?.name ?? personName;

/// Starts viewing as someone from People; returns an error to show there.
async function startViewing(member) {
  const district = shownDistrict();
  if (!district || !lastChecked) return { message: "It's available when your district's data has finished downloading." };
  const person = viewedPerson(member, district);
  const error = await recordViewAs(supabase, person);
  if (error) return error;
  // Another district may have opened, or the person signed out, meanwhile.
  if (!isSignedIn || shownDistrict()?.id !== district.id) return { message: "Another district is open now." };
  beforeViewing ??= { filters: structuredClone(filters), view: { ...state.view } };
  viewing = person;
  setTemporaryStorage(true);
  Object.assign(filters, { selections: {}, range: { kind: "all" }, hideUnscored: true, hideUnreleased: false, hiddenCampuses: [] });
  replaceView({ grain: "week", grouping: "campus", tableExpanded: false });
  const access = viewedAccess(person);
  if (access.isTeacherOnly) state.view.profileTeacher = access.teacherEmployeeIDs[0];
  configureObservations({ supabase: viewOnlyClient });
  rebuild(lastCache);
  openPage(viewedFirstPage(person));
  return null;
}

/// Stop Viewing: the admin's own pages, filters, and view again.
function stopViewing(redraw = true) {
  if (!viewing) return;
  viewing = null;
  setTemporaryStorage(false);
  Object.assign(filters, beforeViewing.filters);
  replaceView(beforeViewing.view);
  beforeViewing = null;
  state.openFilter = null;
  configureObservations({ supabase });
  if (!redraw) return;
  rebuild(lastCache);
  openPage("people");
  loadInbox(() => renderSidebar());
}

function replaceView(view) {
  for (const key of Object.keys(state.view)) delete state.view[key];
  Object.assign(state.view, view);
}

/// Signed in through Observation Hub (always, except the public sample).
let supabaseMode = false;
/// The person's roles in every district, and the districts they can see.
let roleAssignments = [];
let remoteDistricts = [];
/// The signed-in person on the user list (`people.id`) and their name there ("Last, First").
let personID = null;
let personName = "";

function startSupabase() {
  supabaseMode = true;
  startAccount({
    onSignedIn: supabaseSignedIn,
    onSignedOut: async () => {
      stopViewing(false);
      isSignedIn = false;
      signedInEmail = "";
      signedInName = "";
      roleAssignments = [];
      personID = null;
      updateRun += 1;
      isUpdating = false;
      lastChecked = null;
      $("sync-status").replaceChildren();
      // A shared computer shouldn't keep the last person's data.
      await clearCache();
      rebuild(null);
    },
  });
}

async function supabaseSignedIn({ session, name, rawName, personID: id, assignments }) {
  isSignedIn = true;
  roleAssignments = assignments;
  personID = id;
  personName = rawName ?? "";
  $("signed-out").hidden = true;
  $("signed-in").hidden = false;
  signedInName = name ?? "";
  signedInEmail = session.user.email ?? "";
  showAccount();
  showWelcomeIfNeeded(assignments.find((a) => a.district_id)?.district_id, () => openPage("help"));
  cacheKey = `supabase:${session.user.id}`;
  const cached = await cachedZones(cacheKey);
  if (cached?.zones) {
    remoteDistricts = cached.remote?.list ?? [];
    rebuild(cached);
    render();
  }
  await refresh();
}

/// Coming back to the tab updates the data and roles (at most once a minute).
let lastRefresh = 0;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !supabaseMode || !isSignedIn || Date.now() - lastRefresh < 60000) return;
  refreshSupabase();
});

async function refreshSupabase() {
  lastRefresh = Date.now();
  hideError();
  // A newer update (or signing out) takes over the bar from this one.
  const run = ++updateRun;
  isUpdating = true;
  showProgress(0, 0);
  // Roles first: one added or removed on People shows without signing out.
  roleAssignments = (await reloadRoles()) ?? roleAssignments;
  // No longer an admin here: viewing as someone ends.
  if (viewing) {
    const district = shownDistrict();
    if (!district || !roleAccess(roleAssignments, district.tea_number, district.esc_region).isAdmin) {
      showNote(`Stopped viewing as ${firstLast(viewing.name)}`);
      stopViewing();
    }
  }
  try {
    const cache = await loadRemoteCache(supabase, cacheKey, (done, total) => {
      if (run === updateRun && isUpdating) showProgress(done, total);
    }, (district) => roleAccess(roleAssignments, district.tea_number, district.esc_region).seesTotalsOnly,
    (district) => roleAccess(roleAssignments, district.tea_number, district.esc_region).isAdmin,
    accessKey(roleAssignments));
    remoteDistricts = cache.remote.list;
    rebuild(cache);
    if (await loadLeaderCounts()) rebuild(cache);
    if (!viewing) {
      loadInbox(() => renderSidebar());
      adoptGoal(() => render());
    }
    if (run === updateRun) {
      isUpdating = false;
      lastChecked = new Date();
      showUpdated();
    }
  } catch (error) {
    if (run === updateRun) {
      isUpdating = false;
      $("sync-status").replaceChildren();
      $("sync-status").title = "";
      lastChecked = null;
    }
    showError("Couldn't update the district's data", error);
  }
  render();
}

/// The latest update's number, whether it's still running, and when the last one finished.
let updateRun = 0;
let isUpdating = false;
let lastChecked = null;

/// "Updating…" with a bar that fills as each part of the data arrives (before the districts are
/// known, a moving stripe). The count is in the bar's tooltip and for screen readers.
function showProgress(done, total) {
  const status = $("sync-status");
  status.title = total ? `Updating ${done} of ${total}` : "";
  let bar = status.querySelector(".sync-progress");
  if (!bar) {
    bar = el("span", { className: "sync-progress", role: "progressbar", "aria-label": "Updating", "aria-valuemin": "0", "aria-valuemax": "100" },
      el("span", { className: "sync-progress-fill" }));
    status.replaceChildren(el("span", {}, "Updating…"), bar);
  }
  const fraction = total ? done / total : 0;
  bar.classList.toggle("indeterminate", !total);
  bar.setAttribute("aria-valuenow", String(Math.round(fraction * 100)));
  bar.setAttribute("aria-valuetext", total ? `${done} of ${total}` : "Starting");
  bar.firstChild.style.width = total ? `${Math.max(fraction, 0.04) * 100}%` : "";
}

/// "Updated 8:33 AM · Data last changed Dec 22, 2026": when this browser last checked, and when
/// the shown district's data last changed, so it's easy to notice when nothing new has come in.
function showUpdated() {
  if (!supabaseMode || isUpdating || !lastChecked) return;
  const checked = `Updated ${lastChecked.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  const tables = lastCache?.remote?.districts ?? {};
  const shown = shownDistrict();
  const changed = lastChanged(shown ? [tables[shown.id]] : Object.values(tables));
  const status = $("sync-status");
  status.textContent = changed ? `${checked} · Data last changed ${displayDate(changed)}` : checked;
  status.title = changed ? `The newest change to the data you can see was ${changed.toLocaleString()}.` : "";
}

/// The observer in the data who is the signed-in person (by name, or the observations they
/// entered), for My Profile; "" when there's none yet.
function myObserverName() {
  // The spelling of the observations they own (any spelling an export used).
  const owned = identity(state.data);
  if (owned.byPerson && owned.name) return owned.name;
  const names = [...new Set([...state.data.observations, ...state.data.ttess].map((o) => o.observer).filter(Boolean))];
  const wanted = displayName(myName()).trim().toLowerCase();
  const byName = wanted ? names.find((n) => displayName(n).trim().toLowerCase() === wanted) : null;
  if (byName) return byName;
  const entered = [...state.data.observations].find((o) => o.entry?.observerPersonID?.toLowerCase() === String(myID() ?? "").toLowerCase());
  return entered?.observer ?? "";
}

/// Every campus leader's counts for a board's dates (`leader_board_counts`), by district, grain, and dates.
const leaderCounts = new Map();
const leaderCountKey = (district, grain, period) => `${district.id}|${grain}|${period.start.getTime()}|${period.end.getTime()}`;
const dayText = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/// The Leader Board's ranks for the dates in the filters, kept for each choice of dates until the
/// data changes (the board and its At a Glance card follow the dates).
let makeRanking = null;
let rankings = new Map();
function setRanking(make) {
  makeRanking = make;
  rankings = new Map();
  rankForDates();
}
function rankForDates() {
  const key = JSON.stringify(filters.range);
  if (makeRanking && !rankings.has(key)) rankings.set(key, makeRanking(state.data));
  state.data.ranking = makeRanking ? rankings.get(key) : null;
}

/// Downloads the leader counts the shown district's boards need (campus users and coaches);
/// returns whether any arrived.
async function loadLeaderCounts() {
  const district = shownDistrict();
  if (viewing || !district || !state.data.boardAccess?.usesLeaderBoardCounts) return false;
  let loaded = false;
  for (const { grain, counted } of rankingPeriods(state.data)) {
    const { start, end } = counted;
    const last = new Date(end.getTime() - 1000);
    const { data, error } = await supabase.rpc("leader_board_counts", { p_district: district.id, p_from: dayText(start), p_to: dayText(last) });
    if (error) continue;
    leaderCounts.set(leaderCountKey(district, grain, counted), data ?? []);
    loaded = true;
  }
  return loaded;
}

/// The one district shown (entering observations and People need one), as the database names it.
function shownDistrict() {
  if (state.data.isAllDistricts) return null;
  const shown = state.data.districtChoice ? remoteDistricts.filter((d) => remoteDistrictKey(d) === state.data.districtChoice) : remoteDistricts;
  return shown.length === 1 ? shown[0] : null;
}

/// A district admin's own name and work email, for the Quick Start pages they hand to others.
function ownContact() {
  const id = shownDistrict()?.id;
  if (isSample || viewing || !id || !signedInEmail || !roleAssignments.some((a) => a.role === "district_admin" && a.district_id === id)) return null;
  return { name: signedInName || signedInEmail, email: signedInEmail };
}

/// The one district that's open, by name (null in All Districts).
function shownDistrictName() { return isSample ? "Sample District" : shownDistrict()?.name ?? null; }

/// What the person's roles open in the shown district (or any of them, for All Districts).
function currentAccess() {
  const access = (district) => (viewing ? viewedAccess(viewing) : roleAccess(roleAssignments, district.tea_number, district.esc_region));
  const shown = state.data.isAllDistricts || !state.data.districtChoice
    ? remoteDistricts : remoteDistricts.filter((d) => remoteDistrictKey(d) === state.data.districtChoice);
  // The district's setup (0050) goes along, so every page knows what's turned off.
  return { ...combinedAccess(shown.map(access)), byDistrict: new Map(shown.map((d) => [remoteDistrictKey(d), access(d)])), entersObservations: shown.some(entersObservations), usesCycles: !shown.length || shown.some(usesCycles),
    makesCycles: !shown.length || shown.some(makesCycles), viewOnly: viewing != null };
}

// MARK: Loading

async function refresh() {
  if (isSample) return render();
  return refreshSupabase();
}

// MARK: Pages

/// The sidebar's pages. More are added as the website grows (see README).
const pages = [
  // Observers' entered observations, and teachers' own (Observation Hub only, not the sample).
  // Teachers due a visit (visit targets), open follow-ups, drafts, and observations not released.
  { key: "thisWeek", title: "This Week", section: "Observe", usesFilters: false, hasData: () => true, shown: () => (supabaseMode || isSample) && !state.data.isAllDistricts,
    render: () => thisWeekPage({ data: state.data, rerender: render, openPage, sample: isSample, header: sampleBar() }) },
  { key: "inbox", title: "Inbox", section: "Observe", usesFilters: false, hasData: () => true, shown: () => (supabaseMode || isSample) && !state.data.isAllDistricts,
    render: () => inboxPage({ data: state.data, rerender: render, header: sampleBar(), openPage }) },
  { key: "myObservations", title: "Observations", section: "Observe", usesFilters: true, hasData: () => true, shown: () => (supabaseMode || isSample) && !state.data.isAllDistricts,
    render: () => { const page = observationsPage({ data: state.data, rerender: render }); const bar = sampleBar(); if (bar) page.prepend(bar); return page; } },
  { key: "evaluations", title: "Evaluations", section: "Observe", usesFilters: true, ttess: true, hasData: () => true,
    shown: () => (supabaseMode || isSample) && !state.data.isAllDistricts && state.data.ttess.length > 0,
    render: () => evaluationsPage({ data: state.data, rerender: render }) },
  { key: "glance", title: "At a Glance", section: "Overview", usesFilters: true, hasData: () => true, render: () => atAGlancePage({ data: state.data, view: state.view, setView, openPage, isShown: (key) => visiblePages().some((p) => p.key === key) }) },
  { key: "leaderBoard", title: "Leader Board", section: "Overview", usesFilters: true, datesOnly: true, hasData: () => true, needsObservations: true, shown: () => state.data.ranking != null, render: () => leaderBoardPage({ data: state.data, view: state.view, setView }) },
  { key: "campusProfile", title: "Campus Profile", section: "Profiles", usesFilters: true, datesOnly: true, render: () => campusProfilePage({ data: state.data, view: state.view, setView, openTeacher, access: isSample ? currentSampleAccess() : currentAccess() }) },
  // "My Profile" when locked to the person's own observer; "Observer Profile" with Can See Observer Profiles.
  { key: "observerProfile", get title() { return observerAccess(state.data)?.title ?? "Observer Profile"; }, section: "Profiles", usesFilters: true, datesOnly: true, hasData: () => true, shown: () => observerAccess(state.data) != null, render: () => observerProfilePage({ data: state.data, view: state.view, setView, openTeacher }) },
  { key: "teacherProfile", title: "Teacher Profile", section: "Profiles", usesFilters: true, datesOnly: true, hasData: () => true, render: () => teacherProfilePage({ data: state.data, view: state.view, setView, access: isSample ? currentSampleAccess() : currentAccess() }) },
  { key: "trends", title: "Trends", section: "Observation Data", usesFilters: true, render: () => trendsPage({ data: state.data, view: state.view, setView }) },
  { key: "lookFors", title: "Look-Fors", section: "Observation Data", usesFilters: true, render: () => lookForsPage({ data: state.data, view: state.view, setView }) },
  { key: "dataTable", title: "Data Table", section: "Observation Data", usesFilters: true, render: () => dataTablePage({ data: state.data, view: state.view, setView, rerender: render }) },
  { key: "documentStatus", title: "Document Status", section: "Observation Data", usesFilters: true, shown: () => state.data.observations.some((o) => o.documentStatus), render: () => documentStatusPage({ data: state.data, view: state.view, setView }) },
  { key: "actionSteps", title: "Action Steps", section: "Observation Data", usesFilters: true, render: () => actionStepsPage({ data: state.data, view: state.view, setView }) },
  { key: "feedbackCycles", title: "Feedback Cycles", section: "Observation Data", usesFilters: true, filterDimensions: ["district", "campus", "grade", "weekday"], ownFilters: () => cycleFilterBar({ data: state.data, view: state.view, setView }), hasData: () => true, shown: () => state.data.cycles.length > 0, render: () => cyclesPage({ data: state.data, view: state.view, setView, changed: () => (isSample ? refreshSample() : refreshSupabase()),
      openTeacher: allowedByShares("teacherProfile") ? openTeacher : null, makesCycles: isSample ? makesCycles(sampleDistrict) : currentAccess().makesCycles }) },
  { key: "coverage", title: "Coverage", section: "Teachers & Observers", usesFilters: true, hasData: () => true, render: () => coveragePage({ data: state.data, view: state.view, setView, access: isSample ? currentSampleAccess() : currentAccess() }) },
  { key: "teacherGrowth", title: "Teacher Growth", section: "Teachers & Observers", usesFilters: true, hasData: () => state.data.observations.length > 0,
    shown: () => !state.data.isAllDistricts,
    render: () => teacherGrowthPage({ data: state.data, view: state.view, setView, openTeacher, canOpenTeacher: allowedByShares("teacherProfile") }) },
  { key: "observerCalibration", title: "Observer Calibration", section: "Teachers & Observers", usesFilters: true,
    hasData: () => state.data.observations.length > 0 || state.data.ttess.length > 0, shown: () => !state.data.isAllDistricts,
    render: () => observerCalibrationPage({ data: state.data, view: state.view, setView }) },
  { key: "ttessTrends", title: "T-TESS Trends", section: "T-TESS Data", usesFilters: true, ttess: true, shown: () => state.data.ttess.length > 0, render: () => ttessTrendsPage({ data: state.data, view: state.view, setView }) },
  { key: "ttessDimensions", title: "T-TESS Dimensions", section: "T-TESS Data", usesFilters: true, ttess: true, shown: () => state.data.ttess.length > 0, render: () => ttessDimensionsPage({ data: state.data, view: state.view, setView }) },
  { key: "ttessDataTable", title: "T-TESS Data Table", section: "T-TESS Data", usesFilters: true, ttess: true, shown: () => state.data.ttess.length > 0, render: () => dataTablePage({ data: state.data, view: state.view, setView, rerender: render, ttess: true }) },
  { key: "ttessDocumentStatus", title: "T-TESS Document Status", section: "T-TESS Data", usesFilters: true, ttess: true, shown: () => state.data.ttess.some((t) => t.documentStatus), render: () => documentStatusPage({ data: state.data, view: state.view, setView, ttess: true }) },
  // District admins and super admins: the district's people and roles (the app's Manage › People).
  // In the sample: its made-up people, with View As.
  { key: "people", title: "People", section: "Manage", usesFilters: false, hasData: () => true, shown: () => (supabaseMode || isSample) && !state.data.isAllDistricts,
    render: () => isSample ? samplePeoplePage({ people: state.data.samplePeopleList ?? [], viewing: samplePreview, viewAs: viewSampleAs }) : peoplePage({ supabase, district: shownDistrict(), access: currentAccess(), settings: state.data.settings, data: state.data,
      isSuperAdmin: roleAssignments.some((a) => a.role === "super_admin"), personID, personName, viewAs: startViewing, rerender: render, rolesChanged: () => refreshSupabase() }) },
  // District admins and super admins: the app's Data Imports (teacher files so far).
  { key: "dataImports", title: "Data Imports", section: "Manage", usesFilters: false, hasData: () => true,
    shown: () => (supabaseMode || isSample) && !state.data.isAllDistricts,
    render: () => dataImportsPage(isSample
      ? { supabase: sampleClient, district: sampleDistrict, data: state.data, changed: () => refreshSample(), sample: true }
      : { supabase, district: shownDistrict(), data: state.data, changed: () => refreshSupabase() }) },
  // District admins and super admins: the app's Data Quality checks and fixing tools.
  { key: "dataQuality", title: "Data Quality", section: "Manage", usesFilters: false, hasData: () => true,
    shown: () => (supabaseMode || isSample) && !state.data.isAllDistricts,
    render: () => dataQualityPage(isSample
      ? { supabase: sampleClient, district: sampleDistrict, data: state.data, changed: () => refreshSample(), sample: true }
      : { supabase, district: shownDistrict(), data: state.data, changed: () => refreshSupabase() }) },
  // District admins and super admins: the app's District Settings.
  { key: "districtSettings", title: "District Settings", section: "Manage", usesFilters: false, hasData: () => true,
    // The sample has it too, with changes kept in this browser.
    shown: () => (supabaseMode || isSample) && !state.data.isAllDistricts,
    render: () => districtSettingsPage(isSample
      ? { supabase: sampleClient, district: sampleDistrict, data: state.data, changed: () => refreshSample(), sample: true, changeSetup: changeSampleSetup }
      : { supabase, district: shownDistrict(), data: state.data, changed: () => refreshSupabase(),
        reviewAccess: () => { requestAccessReview(); openPage("people"); } }) },
  // Observation Hub Admin (super admins): the same whichever district is open.
  { key: "districts", title: "Districts", section: "Observation Hub Admin", usesFilters: false, hasData: () => true,
    shown: isHubAdmin, render: () => districtsPage({ supabase, changed: () => refreshSupabase() }) },
  { key: "regionalUsers", title: "Regional Users", section: "Observation Hub Admin", usesFilters: false, hasData: () => true,
    shown: isHubAdmin, render: () => regionalUsersPage({ supabase, rolesChanged: () => refreshSupabase() }) },
  { key: "superAdmins", title: "Super Admins", section: "Observation Hub Admin", usesFilters: false, hasData: () => true,
    shown: isHubAdmin, render: () => superAdminsPage({ supabase }) },
  { key: "settings", title: "Settings", section: "Account", usesFilters: false, render: () => settingsPage({ data: state.data, districtName: shownDistrictName(), rerender: render, roles: supabaseMode ? roleAssignments : null, profileReports: profileReportsCard(profileReportKinds(), chooseProfileReport), inbox: inboxSettingsCard(shownDistrictName()), saveGoal, districtID: isSample ? null : shownDistrict()?.id }) },
  { key: "help", title: "Help", section: "Account", usesFilters: false, render: () => helpPage({ view: state.view, setView, access: isSample ? currentSampleAccess() : currentAccess(), hasEvaluations: state.data.ttess.length > 0,
    districtID: isSample ? null : shownDistrict()?.id, ownContact: ownContact() }) },
];

/// Pages this person can open: the Leader Board only when it was shared with them.
/// Super admins, signed in (not in the public sample).
function isHubAdmin() { return supabaseMode && !viewing && roleAssignments.some((a) => a.role === "super_admin"); }

function visiblePages() {
  return pages.filter((p) => (!p.shown || p.shown()) && allowedByShares(p.key));
}

/// Pages this person's roles open in the shown district (the app's RoleAccess); everything in
/// the sample. All Districts has no one person or campus to profile, and the Leader Board is
/// per district.
function allowedByShares(key) {
  if (state.data.isAllDistricts && ["campusProfile", "observerProfile", "teacherProfile", "leaderBoard"].includes(key)) return false;
  if (isSample) return samplePreview ? pageAllowed(key, currentSampleAccess()) : key !== "feedbackCycles" || usesCycles(sampleDistrict);
  return pageAllowed(key, currentAccess());
}

/// Dashboards with something to export; not Settings, Help, People, or lists.
const isExportable = (page) => (page.usesFilters || ["leaderBoard", "thisWeek"].includes(page.key)) && !["myObservations", "evaluations"].includes(page.key);

/// The sample's banner: made-up data, or who it's being viewed as (one banner, not two).
function showSampleBanner() {
  if (!isSample) return;
  $("stop-sample-view").hidden = !samplePreview;
  $("sample-banner-text").replaceChildren(...(samplePreview ? [previewText(samplePreview)] : [
    "Sample District: made-up data, not a real district. ", el("a", { href: "/" }, "Sign in"), " to see your district's data."]));
}

/// The foot of each printed page where the browser has no margin boxes.
function setPrintNote() {
  const confidential = document.body.classList.contains("confidential");
  document.querySelector(".print-confidential").textContent = [isSample && "Sample Data", confidential && "Confidential"].filter(Boolean).join(" · ");
}

function render() {
  // Dates chosen in the filters switch Showing to All Dates, and the Leader Board to those dates.
  if (followDates(state.view, state.data.settings)) {
    storage.setItem(viewKey, JSON.stringify(state.view));
    rankForDates();
    // Campus users' and coaches' boards rank every campus from the database's counts for the dates.
    if (supabaseMode && isSignedIn) {
      loadLeaderCounts().then((loaded) => { if (loaded) { setRanking(makeRanking); render(); } });
    }
  }
  showSampleBanner();
  // Where the last page isn't open to this person (At a Glance, the first time), a teacher starts on their own profile, like the app.
  if (!visiblePages().some((p) => p.key === state.page)) {
    state.page = (visiblePages().find((p) => p.key === "teacherProfile" && (isSample ? currentSampleAccess() : currentAccess()).isTeacherOnly) ?? visiblePages()[0]).key;
  }
  const page = pages.find((p) => p.key === state.page);
  renderSidebar();
  // District Settings carries the open district's name.
  $("page-title").textContent = page.key === "districtSettings" && shownDistrictName() ? `${shownDistrictName()} Settings` : page.title;
  // Every dashboard prints (or saves as a PDF), like the app's Export PDF; not Settings, Help, People, or lists.
  // A teacher nothing has been released to has nothing to filter, print, or save.
  const isEmptyProfile = page.key === "teacherProfile" && nothingReleased(state.data, isSample ? currentSampleAccess() : currentAccess());
  $("print-button").hidden = isEmptyProfile || !isExportable(page);
  if (isEmptyProfile) $("saved-views").replaceChildren(); else showSavedViews(page);
  $("filter-bar").hidden = isEmptyProfile || !page.usesFilters;
  if (page.usesFilters && !isEmptyProfile) renderFilterBar(page.datesOnly); else $("filter-summary").textContent = "";
  clearCharts();
  // Profiles print with "Confidential" in each page's footer, like the app's profile PDFs.
  document.body.classList.toggle("confidential", profileKinds.some((k) => k.key === page.key));
  document.body.classList.toggle("page-margin-footer", printsMarginFooter);
  setPrintNote();
  const hasData = page.hasData ? page.hasData() : page.ttess ? state.data.ttess.length : state.data.observations.length;
  const content = viewing && ["inbox", "settings"].includes(page.key) ? viewAsClosedPage(page.key)
    : isEmptyProfile ? nothingReleasedCard({ status: !supabaseMode || lastChecked ? null : isUpdating ? "downloading" : "unfinished",
      openQuickStart: () => openQuickStart(() => openPage("help")) })
    : hasData || !page.usesFilters ? page.render() : emptyState();
  $("page").replaceChildren(...(viewing ? [viewAsBanner(viewing, () => stopViewing())] : []), content);
  // Export CSV and Copy as Image on each dashboard card.
  if (isExportable(page) && !isEmptyProfile) addCardActions($("page"), page.title);
}

// MARK: Saved Views

/// The Saved Views button beside the page title, on dashboard pages with filters.
function showSavedViews(page) {
  const place = $("saved-views");
  const store = isSample ? { supabase: sampleClient, personID: "sample", districtID: sampleDistrict.id, sample: true }
    : { supabase, personID, districtID: shownDistrict()?.id ?? null };
  if (viewing || !page.usesFilters || !isExportable(page) || !(isSample || (supabaseMode && isSignedIn && personID))) return place.replaceChildren();
  place.replaceChildren(savedViewsButton({
    store, scope: `${store.personID}:${store.districtID ?? "all"}`,
    current: () => ({ page: page.key, pageTitle: page.title,
      filters: { selections: structuredClone(filters.selections), range: { ...filters.range } }, view: { ...state.view } }),
    pageTitle: (key) => visiblePages().find((p) => p.key === key)?.title ?? null,
    apply: openSavedView,
  }));
}

/// Opens a saved view: its page, filters, dates, period, and grouping.
function openSavedView(saved) {
  filters.selections = structuredClone(saved.filters?.selections ?? {});
  filters.range = { ...(saved.filters?.range ?? { kind: "all" }) };
  save();
  state.openFilter = null;
  // One saved before Showing had All Dates covers the latest period, or the dates it chose.
  for (const key of ["allDates", "datesChoseAll", "datesSeen"]) delete state.view[key];
  Object.assign(state.view, saved.view ?? {});
  storage.setItem(viewKey, JSON.stringify(state.view));
  openPage(saved.page);
}

// MARK: Printing (Export PDF)

/// Before printing: a header with the district and date, every collapsed table opened (exports
/// include every row, like the app), and charts redrawn at the printed width. Put back afterward.
$("print-button").append(icon("file-down", 18));
$("print-button").addEventListener("click", () => window.print());
window.addEventListener("beforeprint", () => {
  const district = $("district-select").hidden ? $("district-name").textContent : $("district-select").selectedOptions[0]?.textContent;
  const printed = displayDate(new Date());
  $("print-header").textContent = [district, `Printed ${printed}`].filter(Boolean).join(" · ");
  // The Data Tables are wide: landscape pages (browsers that let a page choose).
  const landscape = ["dataTable", "ttessDataTable"].includes(state.page) && !document.querySelector(".print-batch");
  document.getElementById("print-orientation")?.remove();
  if (landscape) document.head.append(el("style", { id: "print-orientation" }, "@page { size: landscape; }"));
  prepareForPrint($("page"), { landscape });
});
window.addEventListener("afterprint", () => {
  document.getElementById("print-orientation")?.remove();
  restoreAfterPrint();
});

// MARK: Profile Reports (Settings)

/// Chromium browsers (131 and later) print text in the page's bottom margin (an @page margin
/// box), so Confidential sits under the content; other browsers get a line fixed at the foot of
/// each page instead.
const printsMarginFooter = (navigator.userAgentData?.brands ?? []).some((b) => /Chromium|Google Chrome|Microsoft Edge/.test(b.brand) && Number(b.version) >= 131);

/// The profile kinds this person can open here (none in All Districts).
function profileReportKinds() {
  const shown = new Set(visiblePages().map((p) => p.key));
  return profileKinds.filter((k) => shown.has(k.key));
}

function chooseProfileReport(kind) {
  openProfileReportsDialog({ kind, data: state.data, view: state.view, onMake: (choice) => printProfiles(kind, choice) });
}

/// Lays out every chosen profile, one per printed page, then opens the print window (Save as
/// PDF makes one combined PDF). Each profile is its page drawn with the export's dates and
/// period; the person's own dates and view are put back as soon as they're drawn. Done (or
/// opening any page) returns to Settings.
async function printProfiles(kind, { range, grain, campus }) {
  const page = pages.find((p) => p.key === kind.key);
  const savedRange = filters.range;
  const savedView = { ...state.view };
  // The next frame (charts draw then), or a moment when frames are paused (a background tab).
  const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(() => resolve()); setTimeout(resolve, 200); });
  clearCharts();
  const status = el("p", { className: "muted", role: "status" });
  const printButton = el("button", { type: "button", hidden: true, onClick: () => window.print() }, "Export PDF…");
  const done = el("button", { type: "button", className: "secondary", onClick: () => render() }, "Done");
  const list = el("div", { className: "print-batch" });
  $("page-title").textContent = kind.title;
  $("print-button").hidden = true;
  $("saved-views").replaceChildren();
  $("filter-bar").hidden = true;
  $("page").replaceChildren(el("div", { className: "batch-toolbar" }, status, printButton, done), list);
  document.body.classList.add("confidential");
  setPrintNote();
  let subjects = [];
  /// The export's dates and period, with the Leader Board's ranks for them.
  const useChoice = () => {
    filters.range = range;
    state.view.grain = grain;
    followDates(state.view, state.data.settings);
    rankForDates();
  };
  const putBack = () => {
    filters.range = savedRange;
    for (const key of Object.keys(state.view)) if (!(key in savedView)) delete state.view[key];
    Object.assign(state.view, savedView);
    rankForDates();
  };
  try {
    useChoice();
    if (kind.key === "campusProfile" && supabaseMode) {
      const counts = loadLeaderCounts();
      putBack();
      if (await counts) setRanking(makeRanking);
      useChoice();
    }
    subjects = profileSubjects(kind.key, state.data, campus);
    const shownName = kind.key === "campusProfile" ? (name) => name : firstLast;
    for (const [index, subject] of subjects.entries()) {
      // Opening another page (or a sync redrawing this one) stops the export.
      if (!list.isConnected) return;
      status.textContent = `Preparing ${(index + 1).toLocaleString()} of ${subjects.length.toLocaleString()}…`;
      useChoice();
      state.view[kind.viewKey] = subject.id;
      list.append(printableProfile(kind, subject, page.render(), shownName));
      // Restored between profiles so a redraw meanwhile shows the person's own page.
      putBack();
      // Charts draw on the next frame, once their box is on the page.
      await nextFrame();
    }
  } finally {
    putBack();
  }
  if (!list.isConnected) return;
  const rangeName = dateChoices(state.data.settings, [...state.data.observations, ...state.data.ttess]).find((c) => c.key === range.kind)?.title
    ?? (range.start && range.end ? `${range.start} to ${range.end}` : "All Dates");
  $("filter-summary").textContent = [campus, rangeName, `Charts By: ${grain === "pmRoutine" ? "PM Routine" : grain[0].toUpperCase() + grain.slice(1)}`].filter(Boolean).join(" · ");
  status.textContent = `${countText(kind, subjects.length)}, one per page. Choose Save as PDF in the print window.`;
  printButton.hidden = false;
  await nextFrame();
  window.print();
}

/// Opens a teacher's profile (from a profile's Teachers table).
function openTeacher(employeeID) {
  state.view.profileTeacher = employeeID;
  storage.setItem(viewKey, JSON.stringify(state.view));
  openPage("teacherProfile");
}

// MARK: Sidebar icons and collapsing

/// Each page's icon (Lucide, chosen to match the app's SF Symbols).
const pageIcons = {
  thisWeek: "list-todo", inbox: "inbox", myObservations: "square-pen", evaluations: "clipboard-pen-line", glance: "binoculars", leaderBoard: "trophy",
  campusProfile: "school", observerProfile: "clipboard-pen-line", teacherProfile: "id-card", trends: "chart-spline",
  lookFors: "chart-column", dataTable: "table", documentStatus: "file-search", actionSteps: "footprints",
  feedbackCycles: "feedback-cycle", coverage: "user-search", teacherGrowth: "trending-up", observerCalibration: "scale", ttessTrends: "chart-spline", ttessDimensions: "chart-column",
  ttessDataTable: "table", ttessDocumentStatus: "file-search", people: "users", dataImports: "upload", dataQuality: "list-checks", districts: "building-2", regionalUsers: "map", superAdmins: "key-round", districtSettings: "sliders-horizontal", settings: "settings", help: "circle-help",
};

/// The sidebar shrinks to its icons on wide screens (remembered in this browser); phones keep the drawer.
const collapsedKey = "observationHubSidebarCollapsed";
const sidebarIsCollapsed = () => $("signed-in").classList.contains("sidebar-collapsed");

function setSidebarCollapsed(collapsed, redraw = true) {
  $("signed-in").classList.toggle("sidebar-collapsed", collapsed);
  storage.setItem(collapsedKey, collapsed ? "true" : "false");
  const toggle = $("sidebar-toggle");
  const title = collapsed ? "Expand Sidebar" : "Collapse Sidebar";
  toggle.replaceChildren(icon(collapsed ? "panel-left-open" : "panel-left-close", 20));
  toggle.setAttribute("aria-label", title);
  toggle.setAttribute("aria-expanded", String(!collapsed));
  toggle.title = title;
  if (!collapsed) setAccountMenuOpen(false);
  if (redraw) renderSidebar();
}
$("sidebar-toggle").addEventListener("click", () => setSidebarCollapsed(!sidebarIsCollapsed()));
$("district-icon").addEventListener("click", () => {
  // Choosing a district needs the full sidebar's menu.
  setSidebarCollapsed(false);
  if (!$("district-select").hidden) $("district-select").focus();
});
$("district-icon").append(icon("building-2", 20));
setSidebarCollapsed(storage.getItem(collapsedKey) === "true", false);

function setMenuOpen(open) {
  $("signed-in").classList.toggle("menu-open", open);
  $("menu-button").setAttribute("aria-expanded", String(open));
}
$("menu-button").addEventListener("click", () => setMenuOpen(true));
$("sidebar-close").addEventListener("click", () => setMenuOpen(false));
$("sidebar-backdrop").addEventListener("click", () => setMenuOpen(false));
document.addEventListener("keydown", (event) => { if (event.key === "Escape") setMenuOpen(false); });

function openPage(key) {
  setMenuOpen(false);
  window.scrollTo(0, 0);
  state.page = key;
  storage.setItem("observationHubPage", key);
  // A page opened from elsewhere (a card, a link) shows where it is in the sidebar.
  const section = pages.find((p) => p.key === key)?.section;
  if (closedSections().has(section)) toggleSection(section, true);
  render();
}

/// The sidebar's folded sections, kept in this browser. Only Manage starts folded; Observe (it shows
/// the Inbox's unread count) and Account (Settings and Help) never fold. The app's SidebarFolds.
const closedSectionsKey = "observationHubClosedSections";
const alwaysOpen = new Set(["Observe", "Account"]);
function closedSections() {
  try { return new Set(JSON.parse(storage.getItem(closedSectionsKey) ?? '["Manage"]')); } catch { return new Set(["Manage"]); }
}
function toggleSection(name, open = closedSections().has(name)) {
  const closed = closedSections();
  if (open) closed.delete(name); else closed.add(name);
  storage.setItem(closedSectionsKey, JSON.stringify([...closed]));
  renderSidebar();
}

function renderSidebar() {
  // With campuses from two or more districts: each district alone, or All Districts.
  // The district is always named; with one district there's nothing to choose.
  const picker = $("district-picker");
  const { districts, districtChoice } = state.data;
  const select = $("district-select");
  // One district (the data then lists none to choose from): its name from Observation Hub, or
  // from its settings (the sample).
  const onlyName = districts.length === 1 ? districts[0].name
    : districts.length === 0 ? (remoteDistricts.length === 1 ? remoteDistricts[0].name : state.data.settings?.districtName) ?? (isSample ? "Sample District" : "") : "";
  picker.hidden = districts.length < 2 && !onlyName;
  select.hidden = districts.length < 2;
  $("district-name").hidden = districts.length >= 2;
  $("district-name").textContent = onlyName;
  const districtTitle = districts.length >= 2 ? "Choose a District" : `District: ${onlyName}`;
  $("district-icon").title = districtTitle;
  $("district-icon").setAttribute("aria-label", districtTitle);
  if (districts.length >= 2) {
    select.replaceChildren(
      el("option", { value: "all", selected: districtChoice === "all" }, "All Districts"),
      ...districts.map((d) => el("option", { value: d.id, selected: districtChoice === d.id }, d.name)));
    select.onchange = () => chooseDistrict(select.value);
  }
  const list = $("page-list");
  list.replaceChildren();
  const collapsed = sidebarIsCollapsed();
  const closed = closedSections();
  let section = "";
  for (const page of visiblePages()) {
    if (page.section !== section) {
      section = page.section;
      // Collapsed, a heading is just its divider line (its name stays for screen readers).
      const name = section;
      list.append(el("li", { className: "section" }, collapsed || alwaysOpen.has(name) ? el("span", { className: "section-name" }, name)
        : el("button", { type: "button", className: "section-toggle", "aria-expanded": closed.has(name) ? "false" : "true",
          onClick: () => {
            toggleSection(name);
            [...document.querySelectorAll("#page-list .section-toggle")].find((b) => b.dataset.section === name)?.focus();
          }, "data-section": name }, el("span", { className: "section-name" }, name))));
    }
    // The icon-only sidebar has no headings to open, so it shows every page.
    if (!collapsed && closed.has(page.section)) continue;
    const unread = page.key === "inbox" && !viewing ? unreadCount() : 0;
    list.append(el("li", {}, el("button", {
      type: "button",
      "aria-current": page.key === state.page ? "page" : "false",
      title: collapsed ? (unread ? `${page.title} (${unread} unread)` : page.title) : null,
      onClick: () => openPage(page.key),
    }, icon(pageIcons[page.key] ?? "circle-help"), el("span", { className: "label" }, page.title),
      unread ? el("span", { className: "badge", "aria-label": `${unread} unread` }, unread > 99 ? "99+" : String(unread)) : null)));
  }
}

function emptyState() {
  return el("section", { className: "card" },
    el("h3", {}, "Nothing to Show Yet"),
    el("p", {}, "Your district hasn't imported data you can see yet, or it's still downloading."));
}

// MARK: Filter bar

function renderFilterBar(datesOnly = pages.find((p) => p.key === state.page)?.datesOnly ?? false) {
  const page = pages.find((p) => p.key === state.page);
  // T-TESS pages list T-TESS values, and Hide Unscored there means no ratings.
  const observations = page?.ttess ? state.data.ttess : state.data.observations;
  const extra = page?.ttess ? { rated: isRated } : {};
  const { settings } = state.data;
  const bar = $("filter-bar");
  bar.replaceChildren();
  // Profiles use only the dates (and Hide Unscored), so their bar has no other filters.
  const shownDimensions = (page?.filterDimensions ? dimensions.filter((d) => page.filterDimensions.includes(d.key)) : dimensions)
    .filter((d) => !d.shown || d.shown(state.data));
  // Like the app: Campus, Observer, and Teacher (and District in All Districts) always show, plus
  // any filter in use or open; the rest are under More Filters, so the page starts higher.
  const primary = ["district", "campus", "observer", "teacher"];
  let asChips = shownDimensions.filter((d) => primary.includes(d.key) || filters.selections[d.key] || state.openFilter === d.key);
  let more = shownDimensions.filter((d) => !asChips.includes(d));
  // Feedback Cycles has filters of its own, in the same row and the same More Filters menu.
  const own = page?.ownFilters?.();
  // A menu of one is just a chip.
  if (more.length === 1 && !own?.more.length) { asChips = shownDimensions; more = []; }
  for (const dimension of datesOnly ? [] : asChips) {
    const selected = filters.selections[dimension.key];
    const label = selected ? (selected.length === 1 ? selected[0] : `${dimension.title} (${selected.length})`) : dimension.title;
    const wrap = el("div", { className: "chip-wrap" },
      el("button", {
        type: "button",
        className: `chip menu${selected ? " active" : ""}`,
        "aria-expanded": state.openFilter === dimension.key ? "true" : "false",
        onClick: () => {
          state.openFilter = state.openFilter === dimension.key ? null : dimension.key;
          renderFilterBar();
        },
      }, label));
    if (state.openFilter === dimension.key) wrap.append(filterPopover(dimension, options(dimension, observations, settings, extra)));
    bar.append(wrap);
  }
  if (own) bar.append(...own.chips);
  if (!datesOnly && (more.length || own?.more.length)) {
    // Choosing one opens its checklist as a chip; once set, it stays a chip until cleared.
    bar.append(el("select", {
      className: "chip more-filters", "aria-label": "More Filters",
      onChange: (event) => {
        if (!event.target.value) return;
        if (own?.more.some((f) => f.key === event.target.value)) own.add(event.target.value);
        else state.openFilter = event.target.value;
        renderFilterBar();
      },
    }, el("option", { value: "" }, "More Filters"), [...more, ...(own?.more ?? [])].map((d) => el("option", { value: d.key }, d.title))));
  }
  bar.append(dateFilter(settings, observations));
  if (activeCount() > 0 || own?.isActive) {
    bar.append(el("button", { type: "button", className: "link", onClick: () => {
      clearFilters();
      state.openFilter = null;
      if (own) own.clear(); else render();
    } }, "Clear Filters"));
  }
  // Someone with only a caseload sees whose numbers these are.
  const caseload = caseloadText(isSample ? currentSampleAccess() : currentAccess());
  const text = [caseload, summary(settings), own?.summary].filter(Boolean).join(" · ");
  // Like the app: what the Display settings leave out, with a way there, under the filters, which scroll on a phone.
  // Paper has no button, so it says what's hidden.
  const hidden = hiddenSummary();
  $("filter-summary").replaceChildren(text, ...(hidden ? [
    el("button", { type: "button", className: "link hidden-data", title: `${hidden}. Change in Settings.`, onClick: () => openPage("settings") }, "Some Data Hidden"),
    el("span", { className: "print-only" }, hidden)] : []));
}

/// The checklist for one filter: search (for long lists), Select All / None, and Done.
function filterPopover(dimension, values) {
  const kept = new Set(filters.selections[dimension.key] ?? values);
  const list = el("div", { className: "options" });
  const search = el("input", { type: "search", placeholder: `Search ${dimension.title}…`, "aria-label": `Search ${dimension.title}` });

  function fill() {
    const query = search.value.trim().toLowerCase();
    list.replaceChildren(...values.filter((v) => !query || v.toLowerCase().includes(query)).map((value) =>
      el("label", {},
        el("input", { type: "checkbox", checked: kept.has(value), onChange: (event) => {
          if (event.target.checked) kept.add(value); else kept.delete(value);
        } }),
        value)));
  }
  search.addEventListener("input", fill);
  fill();

  return el("div", { className: "popover" },
    values.length > 8 ? search : null,
    list,
    el("div", { className: "actions" },
      el("button", { type: "button", className: "link", onClick: () => { values.forEach((v) => kept.add(v)); fill(); } }, "Select All"),
      el("button", { type: "button", className: "link", onClick: () => { kept.clear(); fill(); } }, "Select None"),
      el("button", { type: "button", onClick: () => {
        setSelection(dimension.key, values.filter((v) => kept.has(v)), values);
        state.openFilter = null;
        render();
      } }, "Done")));
}

function dateFilter(settings, items) {
  const select = el("select", { className: `chip${filters.range.kind === dateChoices(settings, items)[0]?.key ? "" : " active"}`, "aria-label": "Dates", onChange: (event) => {
    filters.range = { ...filters.range, kind: event.target.value };
    save();
    render();
  } }, dateChoices(settings, items).map((choice) => el("option", { value: choice.key, selected: filters.range.kind === choice.key }, choice.title)));
  if (filters.range.kind !== "custom") return select;
  const dateInput = (key) => el("input", {
    type: "date", value: filters.range[key] ?? "", "aria-label": key === "start" ? "From" : "Through",
    onChange: (event) => {
      filters.range[key] = event.target.value;
      save();
      render();
    },
  });
  return el("span", { className: "check" }, select, dateInput("start"), "–", dateInput("end"));
}

// Closes an open filter list when clicking elsewhere.
document.addEventListener("click", (event) => {
  if (state.openFilter && !event.target.closest(".chip-wrap")) {
    state.openFilter = null;
    renderFilterBar();
  }
});

// MARK: Errors

function showError(message, error) {
  console.error(message, error);
  const detail = error?.reason || error?.serverErrorCode || error?.ckErrorCode || error?.message || "";
  $("error").textContent = detail ? `${message}: ${detail}` : message;
  $("error").hidden = false;
}

function hideError() {
  $("error").hidden = true;
}

// Light and dark mode change the chart colors, like the app's.
if (typeof matchMedia === "function") {
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    applyTheme();
    if (isSignedIn) render();
  });
}

/// The sample: everything open, as one of its observers.
const sampleAccess = { isAdmin: true, seesWholeDistrict: true, seesCampuses: true, isObserver: true, seesObserverProfiles: true, hasRole: true, plansVisits: true,
  teacherEmployeeIDs: [], isTeacher: false, isTeacherOnly: false };

/// The sample's access, or the made-up person's it's viewed as, with the setup being tried.
function currentSampleAccess() {
  return { ...(samplePreview ? sampleRoleAccess(samplePreview) : sampleAccess), entersObservations: entersObservations(sampleDistrict),
    usesCycles: usesCycles(sampleDistrict), makesCycles: makesCycles(sampleDistrict) };
}

configureObservations({
  supabase: isSample ? sampleClient : supabase,
  personID: () => (isSample ? personOf(sampleMe()) : myID()),
  personName: () => (isSample ? sampleMe() : myName()),
  district: () => (isSample ? sampleDistrict : shownDistrict()),
  /// TEA numbers of the person's districts that don't make feedback cycles (earlier cycles' messages are hidden).
  withoutCycles: () => new Set(remoteDistricts.filter((d) => !makesCycles(d) && d.tea_number).map((d) => d.tea_number)),
  access: () => (isSample ? currentSampleAccess() : supabaseMode ? currentAccess() : {}),
  changed: () => (isSample ? refreshSample() : refreshSupabase()),
  data: () => state.data,
});

// Skip to Content moves keyboard focus to the page without adding "#main-content" to the address.
document.querySelector(".skip-link")?.addEventListener("click", (event) => {
  event.preventDefault();
  $("main-content").focus();
});

// Inside another site's frame, someone could trick clicks (clickjacking); GitHub Pages can't send the
// header that forbids framing, so the app doesn't start there and offers its own window instead.
if (window.top !== window.self) {
  document.body.replaceChildren(el("p", { className: "framed-note" }, "Observation Hub opens only in its own window. ",
    el("a", { href: location.href, target: "_top", rel: "noopener" }, "Open Observation Hub")));
} else if (isSample) startSample(); else startSupabase();
