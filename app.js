// Observation Insights on the web: view-only pages for people the district shared data with.
// Sign in with an Apple Account, accept invitations, and see the shared data with the same
// filters as the app. Nothing is ever written to iCloud.

import { config } from "./config.js";
import { cachedZones, refreshZones, buildData, clearCache } from "./data.js";
import { filters, dimensions, rangeChoices, applyFilters, options, setSelection, clearFilters, activeCount, summary, save } from "./filters.js";

const $ = (id) => document.getElementById(id);

/// Builds an element: el("p", { className: "muted" }, "Text", child…). Text is always set as
/// text, never as HTML, since names and campuses come from the data.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// MARK: iCloud

// "?env=dev" opens the development data for testing once the site uses production.
const environment = new URLSearchParams(location.search).get("env") === "dev" ? "development" : config.environment;

CloudKit.configure({
  containers: [{
    containerIdentifier: config.containerIdentifier,
    apiTokenAuth: {
      apiToken: config.apiToken,
      persist: true,
      signInButton: { id: "apple-sign-in-button", theme: "black" },
      signOutButton: { id: "apple-sign-out-button", theme: "white-with-outline" },
    },
    environment,
  }],
});

const container = CloudKit.getDefaultContainer();
const database = container.sharedCloudDatabase;

const state = {
  data: buildData(null),
  page: localStorage.getItem("observationInsightsPage") || "overview",
  openFilter: null,
};
let cacheKey = "";
let isSignedIn = false;
let chart;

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
  $("signed-in").hidden = true;
  $("signed-out").hidden = false;
  container.whenUserSignsIn().then(signedIn).catch((error) => {
    showSignInError(error);
    signedOut();
  });
}

// The sign-in window doesn't always report back, so check again when the person returns.
window.addEventListener("focus", async () => {
  if (isSignedIn) return;
  try {
    const user = await container.setUpAuth();
    if (user) signedIn(user);
  } catch { /* still signed out */ }
});

async function signedIn(user) {
  if (isSignedIn) return;
  isSignedIn = true;
  $("sign-in-error").hidden = true;
  $("signed-out").hidden = true;
  $("signed-in").hidden = false;
  const name = [user.nameParts?.givenName, user.nameParts?.familyName].filter(Boolean).join(" ");
  $("user-name").textContent = name ? ` · ${name}` : "";
  container.whenUserSignsOut().then(async () => {
    // A shared computer shouldn't keep the last person's data.
    await clearCache();
    state.data = buildData(null);
    signedOut();
  });
  cacheKey = `${environment}:${user.userRecordName}`;
  const cached = await cachedZones(cacheKey);
  if (cached) {
    state.data = buildData(cached);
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

// MARK: Loading

async function refresh() {
  hideError();
  $("sync-status").textContent = "Updating…";
  try {
    const cache = await refreshZones(database, cacheKey, (done, total) => {
      $("sync-status").textContent = `Updating ${done} of ${total}…`;
    });
    state.data = buildData(cache);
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
  { key: "overview", title: "Overview", section: "Overview", usesFilters: true, render: overviewPage },
  { key: "shared", title: "Shared With You", section: "Account", usesFilters: false, render: sharedPage },
];

function render() {
  if (!pages.some((p) => p.key === state.page)) state.page = "overview";
  const page = pages.find((p) => p.key === state.page);
  renderSidebar();
  $("page-title").textContent = page.title;
  $("filter-bar").hidden = !page.usesFilters;
  if (page.usesFilters) renderFilterBar(); else $("filter-summary").textContent = "";
  chart?.destroy();
  chart = null;
  $("page").replaceChildren(page.render());
}

function openPage(key) {
  state.page = key;
  localStorage.setItem("observationInsightsPage", key);
  render();
}

function renderSidebar() {
  const list = $("page-list");
  list.replaceChildren();
  let section = "";
  for (const page of pages) {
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

function overviewPage() {
  const { observations, settings } = state.data;
  if (observations.length === 0) return emptyState();
  const filtered = applyFilters(observations, settings);
  const teachers = new Set(filtered.map((o) => o.employeeID || o.teacher)).size;
  const campuses = new Set(filtered.map((o) => o.school)).size;
  const canvas = el("canvas", { "aria-label": "Observations per week" });
  requestAnimationFrame(() => drawWeeklyChart(canvas, filtered));
  return el("div", {},
    el("div", { className: "tiles" },
      tile("Observations", filtered.length.toLocaleString(), `of ${observations.length.toLocaleString()} shared`),
      tile("Teachers Observed", teachers.toLocaleString()),
      tile("Campuses", campuses.toLocaleString())),
    el("section", { className: "card" },
      el("h3", {}, "Observations per Week"),
      el("p", { className: "muted small" }, "Monday to Sunday weeks, like the app."),
      el("div", { className: "chart-box" }, canvas)));
}

function tile(title, value, caption) {
  return el("div", { className: "tile" },
    el("div", { className: "title" }, title),
    el("div", { className: "value" }, value),
    caption ? el("div", { className: "muted small" }, caption) : null);
}

function emptyState() {
  return el("section", { className: "card" },
    el("h3", {}, "Nothing Shared Yet"),
    el("p", {}, "When your district shares observations with you, paste the invitation on the Shared With You page."),
    el("button", { type: "button", onClick: () => openPage("shared") }, "Go to Shared With You"));
}

function sharedPage() {
  const textarea = el("textarea", { rows: 4, placeholder: "Paste the invitation here…", "aria-label": "Invitation" });
  const status = el("span", { className: "muted", role: "status" });
  const accept = el("button", { type: "button", onClick: () => acceptInvitation(textarea, status, accept) }, "Accept Invitation");

  const zones = state.data.zones;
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

  return el("div", {},
    el("section", { className: "card" },
      el("h3", {}, "Accept an Invitation"),
      el("p", {}, "Paste the invitation message you were sent (it has one or more iCloud links)."),
      textarea,
      el("div", { className: "row" }, accept, status)),
    el("section", { className: "card" },
      el("div", { className: "row", style: "margin-top:0;justify-content:space-between" },
        el("h3", { style: "margin:0" }, "Shared With You"),
        el("button", { type: "button", className: "secondary", onClick: refresh }, "Refresh")),
      zones.length ? table : el("p", { className: "muted" }, "Nothing has been shared with this Apple Account yet.")),
    el("p", { className: "muted small" }, "View only. Notes are never shared."));
}

// MARK: Accepting invitations

/// The iCloud share IDs in a pasted invitation: the app's link
/// ("observationinsights://accept?share=…") or the iCloud links listed in the message.
function shareIDs(text) {
  let decoded = text;
  try { decoded = decodeURIComponent(text); } catch { /* keep the text as pasted */ }
  return [...new Set([...decoded.matchAll(/icloud\.com\/share\/([A-Za-z0-9_-]+)/g)].map((match) => match[1]))];
}

async function acceptInvitation(textarea, status, button) {
  const ids = shareIDs(textarea.value);
  if (ids.length === 0) {
    status.textContent = "No invitation links were found.";
    return;
  }
  button.disabled = true;
  status.textContent = `Accepting ${ids.length}…`;
  try {
    const response = await container.acceptShares(ids);
    const failed = response?.hasErrors ? response.errors.length : 0;
    if (failed) console.warn("acceptShares errors", response.errors);
    status.textContent = failed ? `${ids.length - failed} accepted, ${failed} couldn't be.` : `Accepted ${ids.length}.`;
    await refresh();
  } catch (error) {
    status.textContent = "";
    showError("Couldn't accept the invitation", error);
  } finally {
    button.disabled = false;
  }
}

// MARK: Filter bar

function renderFilterBar() {
  const { observations, settings } = state.data;
  const bar = $("filter-bar");
  bar.replaceChildren();
  for (const dimension of dimensions) {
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
    if (state.openFilter === dimension.key) wrap.append(filterPopover(dimension, options(dimension, observations, settings)));
    bar.append(wrap);
  }
  bar.append(dateFilter(), el("label", { className: "check" },
    el("input", { type: "checkbox", checked: filters.hideUnscored, onChange: (event) => {
      filters.hideUnscored = event.target.checked;
      save();
      render();
    } }), "Hide Unscored"));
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

function dateFilter() {
  const select = el("select", { "aria-label": "Dates", onChange: (event) => {
    filters.range = { ...filters.range, kind: event.target.value };
    save();
    render();
  } }, rangeChoices.map((choice) => el("option", { value: choice.key, selected: filters.range.kind === choice.key }, choice.title)));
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

// MARK: Charts

/// The Monday that starts the week a date falls in.
function weekStart(date) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

function drawWeeklyChart(canvas, observations) {
  const counts = new Map();
  for (const observation of observations) {
    if (!observation.date) continue;
    const key = weekStart(observation.date).getTime();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const observed = [...counts.keys()].sort((a, b) => a - b);
  if (observed.length === 0) return;
  // Every week from the first to the last, so a week without observations shows as 0.
  const weeks = [];
  for (let week = new Date(observed[0]); week.getTime() <= observed.at(-1); week.setDate(week.getDate() + 7)) {
    weeks.push(weekStart(week).getTime());
  }
  chart?.destroy();
  chart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: weeks.map((time) => new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" })),
      datasets: [{ label: "Observations", data: weeks.map((time) => counts.get(time) ?? 0), backgroundColor: "#1071b6", borderRadius: 4 }],
    },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
    },
  });
}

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

start();
