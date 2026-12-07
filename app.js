// Observation Hub on the web: view-only pages for people the district shared data with.
// Sign in with an Apple Account, accept invitations, and see the shared data with the same
// filters as the app. Nothing is ever written to iCloud.

import { config } from "./config.js";
import { cachedZones, refreshZones, buildData, clearCache, isOwnDataZone, combineCaches, accountEmail } from "./data.js";
import { filters, dimensions, dateChoices, options, setSelection, clearFilters, activeCount, summary, save } from "./filters.js";
import { el, clearCharts } from "./ui.js";
import { trendsPage } from "./trends.js";
import { lookForsPage } from "./lookfors.js";
import { dataTablePage } from "./datatable.js";
import { leaderBoardPage } from "./leaderboard.js";
import { campusProfilePage } from "./campusprofile.js";
import { ttessTrendsPage, ttessDimensionsPage, isRated } from "./ttess.js";
import { documentStatusPage } from "./docstatus.js";
import { cyclesPage } from "./cycles.js";
import { atAGlancePage } from "./glance.js";
import { teacherProfilePage } from "./teacherprofile.js";
import { observerProfilePage, observerAccess } from "./observerprofile.js";
import { coveragePage } from "./coverage.js";
import { actionStepsPage } from "./actionsteps.js";
import { settingsPage } from "./settings.js";
import { helpPage, showWelcomeIfNeeded } from "./help.js";
import { applyTheme } from "./theme.js";
import { storage } from "./storage.js";
import { watchIdle, hasBeenIdle, markActive, clearActivity } from "./idle.js";
import { isSample, loadSample, sampleRanking } from "./sample.js";
import { allowsWebsite, combinedStatus, contactEmail, licenseStatus, planTitles } from "./licensing.js";
import { startAccount, signOut as accountSignOut } from "./account.js";
import { loadRemoteCache, districtKey as remoteDistrictKey } from "./remote.js";
import { roleAccess, combinedAccess, pageAllowed } from "./roles.js";
import { supabase } from "./account.js";

const $ = (id) => document.getElementById(id);

// MARK: iCloud

// "?env=dev" opens the development data for testing once the site uses production.
const environment = new URLSearchParams(location.search).get("env") === "dev" ? "development" : config.environment;
// "?code=K7Q4MP2X" (from an invitation) opens Shared With You with the code filled in.
let linkCode = normalizedCode(new URLSearchParams(location.search).get("code") ?? "");
const apiToken = config.apiTokens[environment];

// The iCloud pages below are switched off (no container); signing in is through Supabase
// (account.js) until the district's pages move there too.
const signInAvailable = Boolean(config.containerIdentifier);

// The public sample never signs in or talks to iCloud.
if (!isSample && signInAvailable) CloudKit.configure({
  containers: [{
    containerIdentifier: config.containerIdentifier,
    apiTokenAuth: {
      apiToken,
      persist: true,
      signInButton: { id: "apple-sign-in-button", theme: "black" },
      signOutButton: { id: "apple-sign-out-button", theme: "white-with-outline" },
    },
    environment,
  }],
});

const container = isSample || !signInAvailable ? null : CloudKit.getDefaultContainer();
const database = container?.sharedCloudDatabase;
/// The signed-in person's own data, for a district admin viewing their districts (read only).
const privateDatabase = container?.privateCloudDatabase;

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
/// The shared zones as last loaded, so choosing another district rebuilds without fetching.
let lastCache = null;
const districtKey = "observationHubDistrict";

/// Builds the pages' data for the chosen district (or All Districts). All Districts groups by
/// District and has no PM Routines; one district groups by Campus.
function rebuild(cache) {
  lastCache = cache;
  if (!signedInEmail && !isSample) {
    signedInEmail = accountEmail(cache) ?? "";
    if (signedInEmail) showAccount();
  }
  state.data = buildData(cache, storage.getItem(districtKey) ?? "all");
  // Observation Hub: Observer Profiles follow the person's roles (every observer, or none yet).
  if (supabaseMode) state.data.myAccess = currentAccess().seesObserverProfiles ? { canSeeObserverProfiles: true } : null;
  // The admin's own district has no shared Leader Board copy; its ranks are worked out here.
  if (state.data.ownsDistrict && !state.data.ranking) {
    state.data.ranking = sampleRanking(state.data);
    state.data.hasRankingNumbers = state.data.ranking != null;
  }
  checkLicense(state.data);
  if (state.data.isAllDistricts) {
    if (state.view.grouping === "campus") state.view.grouping = "district";
    if (state.view.grain === "pmRoutine") state.view.grain = "week";
  } else if (state.view.grouping === "district") {
    state.view.grouping = "campus";
  }
}

/// The shown district's plan (All Districts: what every district has). Checked in the
/// background; until it's known, pages show as usual.
let licenseCheck = 0;
function checkLicense(data) {
  state.license = null;
  if (!config.requiresLicense || isSample) return;
  const check = ++licenseCheck;
  Promise.all((data.licenses ?? []).map((d) => licenseStatus(d.text, d.id).then((status) => ({ ...status, districtName: d.name }))))
    .then((statuses) => {
      if (check !== licenseCheck) return;
      state.license = statuses.length === 1 ? statuses[0] : combinedStatus(statuses);
      render();
    });
}

/// Whether the district's plan leaves the website out (it comes with Complete).
function isPlanLocked() {
  return config.requiresLicense && !isSample && state.license != null && state.data.zones.length > 0 && !allowsWebsite(state.license);
}

function lockedPage() {
  const status = state.license ?? {};
  const name = status.districtName || (state.data.isAllDistricts ? "One of the districts" : "The district");
  const day = (date) => date?.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) ?? "";
  const message = status.state === "expired"
    ? `${name}'s license ended on ${day(status.lastDay)}. Everything shared with you is kept and comes back here when it's renewed.`
    : status.plan
      ? `The website comes with the Complete plan, and ${name} has ${planTitles[status.plan] ?? status.plan}. You can still see what's shared with you in the Observation Hub app on an iPhone, iPad, or Mac.`
      : `${name} hasn't entered a license for Observation Hub yet. Everything shared with you is kept.`;
  return el("section", { className: "card" },
    el("h3", {}, status.state === "expired" ? "License Expired" : "Not Included in the District's Plan"),
    el("p", {}, message),
    state.data.districts.length >= 2 ? el("p", { className: "muted" }, "Other districts shared with you may still be available: choose one in the District menu.") : null,
    el("p", { className: "muted" }, "Questions about the district's plan go to the person who shared this with you, or to ", el("a", { href: `mailto:${contactEmail}` }, contactEmail), "."));
}

function chooseDistrict(choice) {
  storage.setItem(districtKey, choice);
  filters.selections = {};
  save();
  rebuild(lastCache);
  render();
}

function setView(changes) {
  Object.assign(state.view, changes);
  storage.setItem(viewKey, JSON.stringify(state.view));
  render();
}

// MARK: Signing in

async function start() {
  try {
    const user = await container.setUpAuth();
    if (user) signedIn(user); else signedOut();
  } catch (error) {
    showSignInError(error);
    signedOut();
  }
}

function signedOut() {
  isSignedIn = false;
  const note = $("sign-in-code");
  note.hidden = !linkCode;
  if (linkCode) note.textContent = `Sign in to accept invitation code ${formattedCode(linkCode)}.`;
  $("signed-in").hidden = true;
  $("signed-out").hidden = false;
  container.whenUserSignsIn().then(signedIn).catch((error) => {
    showSignInError(error);
    signedOut();
  });
}

/// Presses CloudKit's own (hidden) sign-in or sign-out button, which opens Apple's window.
/// CloudKit draws its button with fixed sizes that clip in this page's layout, so the page
/// shows its own button instead.
function pressAppleButton(id) {
  const button = document.querySelector(`#${id} > .apple-auth-button`);
  if (button) button.click();
  else showSignInError({ message: "Apple's sign-in isn't ready yet. Reload the page and try again." });
}

$("sign-in")?.addEventListener("click", () => {
  // A sign-in someone is making now starts the inactivity clock fresh.
  markActive();
  pressAppleButton("apple-sign-in-button");
});
$("sign-out").addEventListener("click", () => (supabaseMode ? accountSignOut() : pressAppleButton("apple-sign-out-button")));

// MARK: Signing out after inactivity

/// Stops the inactivity clock; set while someone is signed in.
let stopIdleWatch = null;

/// Signs out after the page went unused (or a remembered sign-in was left unused), with a note
/// on the sign-in page saying why. Signing out clears this browser's copy of the data.
function signOutForInactivity() {
  stopIdleWatch?.();
  stopIdleWatch = null;
  const minutes = config.idleSignOutMinutes;
  const reason = $("signed-out-reason");
  reason.textContent = `For privacy, you were signed out after ${minutes} minutes without use. Sign in again to continue.`;
  reason.hidden = false;
  if (document.querySelector("#apple-sign-out-button > .apple-auth-button")) {
    pressAppleButton("apple-sign-out-button");
  } else {
    // Apple's button isn't there to sign out with: at least clear the data and hide the pages.
    clearCache().then(() => { rebuild(null); isSignedIn = false; signedOut(); });
  }
}

// The sign-in window doesn't always report back, so check again when the person returns.
window.addEventListener("focus", async () => {
  if (isSignedIn) return;
  try {
    const user = await container.setUpAuth();
    if (user) signedIn(user);
  } catch { /* still signed out */ }
});

/// The signed-in person's name, for messages about the wrong Apple Account.
let signedInName = "";
/// The Apple Account's email address, when CloudKit shares it: from sign-in, the account's
/// identity, or the email a share was sent to. Shown above Sign Out and on Shared With You.
let signedInEmail = "";

function showAccount() {
  const label = $("account-email");
  const text = signedInEmail || signedInName;
  label.textContent = text ? `Signed in as ${text}` : "";
  label.title = text;
  label.hidden = !text || isSample;
}

async function lookUpEmail() {
  try {
    const identity = await container.fetchCurrentUserIdentity?.();
    const email = identity?.lookupInfo?.emailAddress;
    if (email && !signedInEmail) {
      signedInEmail = email;
      showAccount();
      if (state.page === "shared") render();
    }
  } catch (error) {
    console.warn("Couldn't look up the signed-in account", error);
  }
}

async function signedIn(user) {
  if (isSignedIn) return;
  // A remembered sign-in left unused past the limit (the browser was closed without signing
  // out) is signed out before anything shows.
  if (config.idleSignOutMinutes && hasBeenIdle(config.idleSignOutMinutes)) {
    clearActivity();
    container.whenUserSignsOut().then(async () => { await clearCache(); signedOut(); });
    signOutForInactivity();
    return;
  }
  isSignedIn = true;
  $("sign-in-error").hidden = true;
  $("signed-out-reason").hidden = true;
  if (config.idleSignOutMinutes) {
    stopIdleWatch?.();
    stopIdleWatch = watchIdle({
      minutes: config.idleSignOutMinutes,
      onTimeout: signOutForInactivity,
      onSignOut: () => pressAppleButton("apple-sign-out-button"),
    });
  }
  $("signed-out").hidden = true;
  $("signed-in").hidden = false;
  const name = [user.nameParts?.givenName, user.nameParts?.familyName].filter(Boolean).join(" ");
  signedInName = name;
  $("user-name").textContent = name ? ` · ${name}` : "";
  signedInEmail = user.lookupInfo?.emailAddress ?? "";
  showAccount();
  if (!signedInEmail) lookUpEmail();
  container.whenUserSignsOut().then(async () => {
    stopIdleWatch?.();
    stopIdleWatch = null;
    clearActivity();
    signedInEmail = "";
    signedInName = "";
    // A shared computer shouldn't keep the last person's data.
    await clearCache();
    rebuild(null);
    signedOut();
  });
  showWelcomeIfNeeded();
  if (linkCode) state.page = "shared";
  cacheKey = `${environment}:${user.userRecordName}`;
  const cached = combineCaches(await cachedZones(cacheKey), await cachedZones(`${cacheKey}:own`));
  if (cached) {
    rebuild(cached);
    render();
  }
  await refresh();
}

function showSignInError(error) {
  console.error("Sign in", error);
  const detail = error?.reason || error?.ckErrorCode || error?.message || "";
  $("sign-in-error").textContent = `Sign in didn't finish${detail ? `: ${detail}` : ""}. Close the Apple window and try again.`;
  $("sign-in-error").hidden = false;
}

// MARK: The public sample

/// hub.r6tsl.org/sample: the fictional Sample District, as a district leader shared every
/// campus would see it, with no sign-in.
async function startSample() {
  isSignedIn = true;
  $("signed-out").hidden = true;
  $("signed-in").hidden = false;
  $("sample-banner").hidden = false;
  $("sign-out").hidden = true;
  $("user-name").textContent = " · Sample District";
  // "/sample" redirects to "/?sample"; show the short address again.
  if (location.pathname !== "/sample/") history.replaceState(null, "", "/sample/");
  $("sync-status").textContent = "Loading the sample…";
  try {
    rebuild(await loadSample());
    state.data.ranking = sampleRanking(state.data);
    state.data.hasRankingNumbers = state.data.ranking != null;
    $("sync-status").textContent = "Sample data";
  } catch (error) {
    $("sync-status").textContent = "";
    showError("Couldn't load the sample", error);
  }
  render();
}

// MARK: Observation Hub (Supabase)

/// Signed in through Supabase (not the copied iCloud pages).
let supabaseMode = false;
/// The person's roles in every district, and the districts they can see.
let roleAssignments = [];
let remoteDistricts = [];

function startSupabase() {
  supabaseMode = true;
  startAccount({
    onSignedIn: supabaseSignedIn,
    onSignedOut: async () => {
      isSignedIn = false;
      signedInEmail = "";
      roleAssignments = [];
      // A shared computer shouldn't keep the last person's data.
      await clearCache();
      rebuild(null);
    },
  });
}

async function supabaseSignedIn({ session, name, assignments }) {
  isSignedIn = true;
  roleAssignments = assignments;
  $("signed-out").hidden = true;
  $("signed-in").hidden = false;
  $("user-name").textContent = name ? ` · ${name}` : "";
  signedInEmail = session.user.email ?? "";
  showAccount();
  showWelcomeIfNeeded();
  cacheKey = `supabase:${session.user.id}`;
  const cached = await cachedZones(cacheKey);
  if (cached?.zones) {
    remoteDistricts = cached.remote?.list ?? [];
    rebuild(cached);
    render();
  }
  await refresh();
}

async function refreshSupabase() {
  hideError();
  $("sync-status").textContent = "Updating…";
  try {
    const cache = await loadRemoteCache(supabase, cacheKey, (done, total) => {
      $("sync-status").textContent = total > 1 ? `Updating district ${done} of ${total}…` : "Updating…";
    });
    remoteDistricts = cache.remote.list;
    rebuild(cache);
    $("sync-status").textContent = `Updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  } catch (error) {
    $("sync-status").textContent = "";
    showError("Couldn't update the district's data", error);
  }
  render();
}

/// What the person's roles open in the shown district (or any of them, for All Districts).
function currentAccess() {
  const access = (district) => roleAccess(roleAssignments, district.tea_number, district.esc_region);
  const shown = state.data.isAllDistricts || !state.data.districtChoice
    ? remoteDistricts : remoteDistricts.filter((d) => remoteDistrictKey(d) === state.data.districtChoice);
  return combinedAccess(shown.map(access));
}

// MARK: Loading

async function refresh() {
  if (supabaseMode) return refreshSupabase();
  if (isSample) return render();
  hideError();
  $("sync-status").textContent = "Updating…";
  try {
    const progress = (done, total) => { $("sync-status").textContent = `Updating ${done} of ${total}…`; };
    const shared = await refreshZones(database, cacheKey, progress);
    // A district admin's own districts, from their private iCloud data (read only).
    let own = null;
    try {
      own = await refreshZones(privateDatabase, `${cacheKey}:own`, progress, { filter: isOwnDataZone, own: true });
    } catch (error) {
      console.warn("Couldn't read this account's own data", error);
    }
    rebuild(combineCaches(shared, own));
    $("sync-status").textContent = `Updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  } catch (error) {
    $("sync-status").textContent = "";
    showError("Couldn't update the shared data", error);
  }
  render();
}

// MARK: Pages

/// The sidebar's pages. More are added as the website grows (see README).
const pages = [
  { key: "plan", title: "District Plan", section: "Overview", usesFilters: false, shown: () => isPlanLocked(), render: lockedPage },
  { key: "glance", title: "At a Glance", section: "Overview", usesFilters: true, hasData: () => true, render: () => atAGlancePage({ data: state.data, view: state.view, setView, openPage, isShown: (key) => visiblePages().some((p) => p.key === key) }) },
  { key: "leaderBoard", title: "Leader Board", section: "Overview", usesFilters: false, needsObservations: true, shown: () => state.data.ranking != null, render: () => leaderBoardPage({ data: state.data, view: state.view, setView }) },
  { key: "campusProfile", title: "Campus Profile", section: "Profiles", usesFilters: true, datesOnly: true, render: () => campusProfilePage({ data: state.data, view: state.view, setView, openTeacher }) },
  // "My Profile" when locked to the person's own observer; "Observer Profile" with Can See Observer Profiles.
  { key: "observerProfile", get title() { return observerAccess(state.data)?.title ?? "Observer Profile"; }, section: "Profiles", usesFilters: true, datesOnly: true, hasData: () => true, shown: () => observerAccess(state.data) != null, render: () => observerProfilePage({ data: state.data, view: state.view, setView, openTeacher }) },
  { key: "teacherProfile", title: "Teacher Profile", section: "Profiles", usesFilters: true, datesOnly: true, hasData: () => true, render: () => teacherProfilePage({ data: state.data, view: state.view, setView }) },
  { key: "trends", title: "Trends", section: "Observations", usesFilters: true, render: () => trendsPage({ data: state.data, view: state.view, setView }) },
  { key: "lookFors", title: "Look-Fors", section: "Observations", usesFilters: true, render: () => lookForsPage({ data: state.data, view: state.view, setView }) },
  { key: "dataTable", title: "Data Table", section: "Observations", usesFilters: true, render: () => dataTablePage({ data: state.data, view: state.view, setView, rerender: render }) },
  { key: "documentStatus", title: "Document Status", section: "Observations", usesFilters: true, shown: () => state.data.observations.some((o) => o.documentStatus), render: () => documentStatusPage({ data: state.data, view: state.view, setView }) },
  { key: "actionSteps", title: "Action Steps", section: "Observations", usesFilters: true, render: () => actionStepsPage({ data: state.data, view: state.view, setView }) },
  { key: "feedbackCycles", title: "Feedback Cycles", section: "Observations", usesFilters: true, filterDimensions: ["district", "campus", "grade"], hasData: () => true, shown: () => state.data.cycles.length > 0, render: () => cyclesPage({ data: state.data, view: state.view, setView }) },
  { key: "coverage", title: "Coverage", section: "Teachers & Observers", usesFilters: true, hasData: () => true, render: () => coveragePage({ data: state.data, view: state.view, setView }) },
  { key: "ttessTrends", title: "T-TESS Trends", section: "T-TESS", usesFilters: true, ttess: true, shown: () => state.data.ttess.length > 0, render: () => ttessTrendsPage({ data: state.data, view: state.view, setView }) },
  { key: "ttessDimensions", title: "T-TESS Dimensions", section: "T-TESS", usesFilters: true, ttess: true, shown: () => state.data.ttess.length > 0, render: () => ttessDimensionsPage({ data: state.data, view: state.view, setView }) },
  { key: "ttessDataTable", title: "T-TESS Data Table", section: "T-TESS", usesFilters: true, ttess: true, shown: () => state.data.ttess.length > 0, render: () => dataTablePage({ data: state.data, view: state.view, setView, rerender: render, ttess: true }) },
  { key: "ttessDocumentStatus", title: "T-TESS Document Status", section: "T-TESS", usesFilters: true, ttess: true, shown: () => state.data.ttess.some((t) => t.documentStatus), render: () => documentStatusPage({ data: state.data, view: state.view, setView, ttess: true }) },
  { key: "shared", title: "Shared With You", section: "Account", usesFilters: false, render: sharedPage },
  { key: "settings", title: "Settings", section: "Account", usesFilters: false, render: () => settingsPage({ data: state.data, rerender: render, roles: supabaseMode ? roleAssignments : null }) },
  { key: "help", title: "Help", section: "Account", usesFilters: false, render: () => helpPage({ view: state.view, setView }) },
];

/// Pages this person can open: the Leader Board only when it was shared with them.
function visiblePages() {
  // Without the Complete plan, only the plan's explanation and the account pages.
  if (isPlanLocked()) return pages.filter((p) => ["plan", "shared", "settings", "help"].includes(p.key));
  return pages.filter((p) => (!p.shown || p.shown()) && allowedByShares(p.key));
}

/// The app's rule (ContentView.isAvailable): campus pages need a campus share; Teacher Profile
/// needs a teacher or campus share; with nothing shared yet, every page shows its empty state.
function allowedByShares(key) {
  if (supabaseMode) {
    // All Districts has no one person or campus to profile, and the Leader Board is per district.
    if (state.data.isAllDistricts && ["campusProfile", "observerProfile", "teacherProfile", "leaderBoard"].includes(key)) return false;
    return pageAllowed(key, currentAccess());
  }
  const { zones, hasCampusShares, hasTeacherShares, isAllDistricts } = state.data;
  // All Districts has no one person or campus to profile, and the Leader Board is per district.
  if (isAllDistricts && ["campusProfile", "observerProfile", "teacherProfile", "leaderBoard"].includes(key)) return false;
  if (!zones.length || ["shared", "settings", "help", "leaderBoard"].includes(key)) return true;
  if (key === "teacherProfile") return hasCampusShares || hasTeacherShares;
  return hasCampusShares;
}

function render() {
  if (!visiblePages().some((p) => p.key === state.page)) state.page = visiblePages()[0].key;
  const page = pages.find((p) => p.key === state.page);
  renderSidebar();
  $("page-title").textContent = page.title;
  $("filter-bar").hidden = !page.usesFilters;
  if (page.usesFilters) renderFilterBar(page.datesOnly); else $("filter-summary").textContent = "";
  clearCharts();
  const hasData = page.hasData ? page.hasData() : page.ttess ? state.data.ttess.length : state.data.observations.length;
  $("page").replaceChildren(hasData || !page.usesFilters ? page.render() : emptyState());
}

/// Opens a teacher's profile (from a profile's Teachers table).
function openTeacher(employeeID) {
  state.view.profileTeacher = employeeID;
  storage.setItem(viewKey, JSON.stringify(state.view));
  openPage("teacherProfile");
}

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
  render();
}

function renderSidebar() {
  // With campuses from two or more districts: each district alone, or All Districts.
  const picker = $("district-picker");
  const { districts, districtChoice } = state.data;
  picker.hidden = districts.length < 2;
  if (districts.length >= 2) {
    const select = $("district-select");
    select.replaceChildren(
      el("option", { value: "all", selected: districtChoice === "all" }, "All Districts"),
      ...districts.map((d) => el("option", { value: d.id, selected: districtChoice === d.id }, d.name)));
    select.onchange = () => chooseDistrict(select.value);
  }
  const list = $("page-list");
  list.replaceChildren();
  let section = "";
  for (const page of visiblePages()) {
    if (page.section !== section) {
      section = page.section;
      list.append(el("li", { className: "section" }, section));
    }
    list.append(el("li", {}, el("button", {
      type: "button",
      "aria-current": page.key === state.page ? "page" : "false",
      onClick: () => openPage(page.key),
    }, page.title)));
  }
}

function emptyState() {
  return el("section", { className: "card" },
    el("h3", {}, "Nothing Shared Yet"),
    el("p", {}, "When your district shares observations with you, paste the invitation on the Shared With You page."),
    el("button", { type: "button", onClick: () => openPage("shared") }, "Go to Shared With You"));
}

function sharedPage() {
  const textarea = el("textarea", { rows: 4, placeholder: "Enter the invitation code (like K7Q4-MP2X) or paste the invitation…", "aria-label": "Invitation code or message" });
  if (linkCode) textarea.value = formattedCode(linkCode);
  const status = el("span", { className: "muted", role: "status" });
  const accept = el("button", { type: "button", onClick: () => acceptInvitation(textarea, status, accept) }, "Accept Invitation");

  const zones = state.data.zones.filter((zone) => !zone.own);
  const ownCount = state.data.zones.filter((zone) => zone.own).length;
  const table = el("table", {},
    el("thead", {}, el("tr", {},
      el("th", {}, "Shared Data"), el("th", {}, "Kind"),
      el("th", { className: "number" }, "Observations"), el("th", { className: "number" }, "T-TESS"),
      el("th", { className: "number" }, "Feedback Cycles"))),
    el("tbody", {}, zones.map((zone) => el("tr", {},
      el("td", {}, zone.label), el("td", {}, zone.kind),
      el("td", { className: "number" }, zone.counts.observations.toLocaleString()),
      el("td", { className: "number" }, zone.counts.ttess.toLocaleString()),
      el("td", { className: "number" }, zone.counts.cycles.toLocaleString())))));

  const acceptCard = isSample
    ? el("section", { className: "card" },
      el("h3", {}, "Sample Data"),
      el("p", {}, "This is a made-up district for trying Observation Hub. To see your district's data, sign in with the Apple Account your invitation was sent to and accept it there."),
      el("a", { href: "/", className: "button-link" }, "Sign In"))
    : null;
  return el("div", {}, acceptCard ?? el("section", { className: "card" },
      el("h3", {}, "Accept an Invitation"),
      el("p", {}, linkCode
        ? "Your invitation code is filled in. Choose Accept Invitation."
        : "Enter the invitation code you were sent, or paste the whole invitation message."),
      textarea,
      el("div", { className: "row" }, accept, status)),
    el("section", { className: "card" },
      el("div", { className: "row", style: "margin-top:0;justify-content:space-between" },
        el("h3", { style: "margin:0" }, "Shared With You"),
        el("button", { type: "button", className: "secondary", onClick: refresh }, "Refresh")),
      isSample ? null : el("p", { className: "muted small account-line" }, (signedInEmail || signedInName)
        ? `Signed in as ${signedInEmail || signedInName}. Invitations must be sent to this Apple Account.`
        : "Invitations must be sent to the Apple Account you're signed in with."),
      zones.length ? table : el("p", { className: "muted" }, ownCount
        ? "Nothing has been shared with this Apple Account by someone else. Your own districts' data is shown from your iCloud, view only."
        : "Nothing has been shared with this Apple Account yet.")),
    el("p", { className: "muted small" }, "View only. Notes are never shared."));
}

// MARK: Accepting invitations

/// The iCloud share IDs in a pasted invitation: the app's link
/// ("observationhub://accept?share=…") or the iCloud links listed in the message.
function shareIDs(text) {
  let decoded = text;
  try { decoded = decodeURIComponent(text); } catch { /* keep the text as pasted */ }
  return [...new Set([...decoded.matchAll(/icloud\.com\/share\/([A-Za-z0-9_-]+)/g)].map((match) => match[1]))];
}

// Invitation codes (the app's InvitationCode): 8 characters with no 0/O or 1/I, shown as
// "K7Q4-MP2X". The code's record in the public database holds the invitation's iCloud links.
function normalizedCode(text) {
  // Written out here (not a constant) because the address's code is read before constants are set.
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const code = text.toUpperCase().replace(/[-\s]/g, "");
  return code.length === 8 && [...code].every((c) => alphabet.includes(c)) ? code : null;
}

function findCode(text) {
  const trimmed = text.trim();
  const param = /[?&]code=([A-Za-z0-9-]+)/.exec(trimmed);
  if (param && normalizedCode(param[1])) return normalizedCode(param[1]);
  const dashed = /\b[A-Za-z0-9]{4}-[A-Za-z0-9]{4}\b/.exec(trimmed);
  if (dashed && normalizedCode(dashed[0])) return normalizedCode(dashed[0]);
  return trimmed.length <= 10 ? normalizedCode(trimmed) : null;
}

function formattedCode(code) { return `${code.slice(0, 4)}-${code.slice(4)}`; }

/// The share IDs saved under a code; throws a readable message when it's wrong or expired.
async function codeShareIDs(code) {
  const response = await container.publicCloudDatabase.fetchRecords([`invite-${code}`]);
  const record = response.records?.[0];
  if (response.hasErrors || !record || record.serverErrorCode) {
    throw new Error("That invitation code wasn't found. Check the code, or ask for a new invitation.");
  }
  const expires = record.fields.expires?.value;
  if (expires && expires < Date.now()) throw new Error("That invitation code has expired. Ask for a new invitation.");
  return shareIDs((record.fields.links?.value ?? []).join("\n"));
}

/// Plain words for invitations that couldn't be accepted. CloudKit says "share not found"
/// when a share wasn't made for this Apple Account (or was removed), so say that.
function acceptProblemMessage(accepted, total) {
  const account = signedInName ? `the Apple Account you're signed in with (${signedInName})` : "the Apple Account you're signed in with";
  if (accepted === 0) {
    return `This invitation wasn't sent to ${account}, or it was taken back. Sign out and sign in with the Apple Account the invitation was sent to, or ask the person who shared it for a new invitation.`;
  }
  const missing = total - accepted;
  return `Accepted ${accepted} of ${total}. ${missing === 1 ? "1 item wasn't" : `${missing} items weren't`} shared with ${account}, or ${missing === 1 ? "was" : "were"} taken back; ask the person who shared them for a new invitation if something's missing.`;
}

async function acceptInvitation(textarea, status, button) {
  let ids = shareIDs(textarea.value);
  if (ids.length === 0) {
    const code = findCode(textarea.value);
    if (!code) {
      status.textContent = "No invitation code or links were found.";
      return;
    }
    status.textContent = `Looking up ${formattedCode(code)}…`;
    try {
      ids = await codeShareIDs(code);
    } catch (error) {
      status.textContent = error.message;
      return;
    }
    if (!ids.length) {
      status.textContent = "That invitation code has no links. Ask for a new invitation.";
      return;
    }
  }
  button.disabled = true;
  // A small batch at a time, so one bad link or a large invitation doesn't stop the rest.
  let accepted = 0;
  const problems = [];
  try {
    for (let start = 0; start < ids.length; start += 10) {
      status.textContent = `Accepting ${Math.min(start + 10, ids.length)} of ${ids.length}…`;
      const batch = ids.slice(start, start + 10);
      try {
        const response = await container.acceptShares(batch);
        const failed = response?.hasErrors ? response.errors : [];
        failed.forEach((e) => problems.push(e));
        accepted += batch.length - failed.length;
      } catch (error) {
        problems.push(error);
      }
    }
    if (problems.length) console.warn("acceptShares problems", problems);
    status.textContent = problems.length ? acceptProblemMessage(accepted, ids.length) : `Accepted ${ids.length}.`;
    if (accepted) {
      // The code has done its job; don't fill it in again on the next visit.
      if (linkCode) {
        linkCode = null;
        const url = new URL(location.href);
        url.searchParams.delete("code");
        history.replaceState(null, "", url);
      }
      await refresh();
    }
  } catch (error) {
    status.textContent = "";
    showError("Couldn't accept the invitation", error);
  } finally {
    button.disabled = false;
  }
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
  for (const dimension of datesOnly ? [] : shownDimensions) {
    const selected = filters.selections[dimension.key];
    const label = selected ? (selected.length === 1 ? selected[0] : `${dimension.title} (${selected.length})`) : dimension.title;
    const wrap = el("div", { className: "chip-wrap" },
      el("button", {
        type: "button",
        className: `chip${selected ? " active" : ""}`,
        "aria-expanded": state.openFilter === dimension.key ? "true" : "false",
        onClick: () => {
          state.openFilter = state.openFilter === dimension.key ? null : dimension.key;
          renderFilterBar();
        },
      }, `${label} ▾`));
    if (state.openFilter === dimension.key) wrap.append(filterPopover(dimension, options(dimension, observations, settings, extra)));
    bar.append(wrap);
  }
  bar.append(dateFilter(settings, observations));
  // Like the app's Some Data Hidden chip: what the Display settings leave out, with a way there.
  const hidden = [filters.hideUnscored && "Unscored", filters.hideUnreleased && "Unreleased",
    filters.hiddenCampuses.length && `${filters.hiddenCampuses.length} ${filters.hiddenCampuses.length === 1 ? "campus" : "campuses"}`].filter(Boolean);
  if (hidden.length) {
    bar.append(el("button", { type: "button", className: "chip", title: `Hidden: ${hidden.join(", ")}. Change in Settings.`,
      onClick: () => openPage("settings") }, "Some Data Hidden"));
  }
  if (activeCount() > 0) {
    bar.append(el("button", { type: "button", className: "link", onClick: () => {
      clearFilters();
      state.openFilter = null;
      render();
    } }, "Clear Filters"));
  }
  $("filter-summary").textContent = summary(settings);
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
  const select = el("select", { "aria-label": "Dates", onChange: (event) => {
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

if (isSample) startSample(); else if (signInAvailable) start(); else startSupabase();
