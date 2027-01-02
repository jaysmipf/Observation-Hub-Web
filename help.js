// Help, whose articles are shared with the app (helptext.js, generated), and the welcome shown the
// first time someone signs in (the app's viewer welcome).

import { el } from "./ui.js";
import { storage } from "./storage.js";
import { helpTopics } from "./helptext.js";
import { contactCard, contactLine } from "./contact.js";
import { pageAllowed } from "./roles.js";

/// "**bold**" in help text, without using HTML.
function richText(text) {
  return text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((part) => (part.startsWith("**") ? el("strong", {}, part.slice(2, -2)) : part));
}

/// An article's headings, paragraphs, bullets, and numbered steps.
function articleBody(body) {
  const parts = [];
  for (const text of body) {
    if (text.startsWith("- ") || text.startsWith("+ ")) {
      const list = text.startsWith("- ") ? "ul" : "ol";
      if (parts.at(-1)?.tagName.toLowerCase() !== list) parts.push(el(list));
      parts.at(-1).append(el("li", {}, richText(text.slice(2))));
    } else parts.push(text.startsWith("### ") ? el("h4", {}, text.slice(4)) : el("p", {}, richText(text)));
  }
  return parts;
}

// MARK: Quick Start (the app's QuickStart.swift, by the same rules)

/// What a Quick Start line ("@if entry !cycles: …") can depend on.
function quickFacts(access, hasEvaluations) {
  const cycles = pageAllowed("feedbackCycles", access);
  return { entry: access.entersObservations !== false, cycles, madeCycles: cycles && access.makesCycles !== false,
    thisWeek: pageAllowed("thisWeek", access), coverage: pageAllowed("coverage", access), teachers: !access.seesTotalsOnly,
    evaluations: hasEvaluations && pageAllowed("evaluations", access) };
}

/// Without the lines that don't apply.
function fitted(article, facts) {
  const body = article.body.flatMap((line) => {
    const match = line.match(/^@if ([^:]+): (.*)$/);
    if (!match) return [line];
    return match[1].split(" ").every((word) => (word.startsWith("!") ? !facts[word.slice(1)] : facts[word])) ? [match[2]] : [];
  });
  return { ...article, body };
}

/// The one-page guides for these roles: one for each, and all four for admins (to share), theirs first.
export function quickStarts(access, hasEvaluations) {
  if (!access?.hasRole) return [];
  const shown = { "quick-admin": access.isAdmin, "quick-observer": access.isAdmin || access.isObserver,
    "quick-leader": access.seesWholeDistrict || access.seesCampuses || access.seesTotalsOnly, "quick-teacher": access.isAdmin || access.isTeacher };
  const facts = quickFacts(access, hasEvaluations);
  return helpTopics.find((topic) => topic.title === quickTopic).articles.filter((a) => shown[a.id]).map((a) => fitted(a, facts));
}
const quickTopic = "Quick Start";

/// Articles the person has open, so a sync redrawing the page doesn't close them.
const opened = new Set();
/// Open Quick Start in the welcome: the person's own opens once their roles have loaded.
let opensQuickStart = false;

/// Prints one Quick Start page alone.
function printArticle(button) {
  const parts = [button.closest("section"), button.closest("details")];
  parts.forEach((part) => part.classList.add("print-this"));
  document.body.classList.add("printing-article");
  window.addEventListener("afterprint", () => {
    parts.forEach((part) => part.classList.remove("print-this"));
    document.body.classList.remove("printing-article");
  }, { once: true });
  window.print();
}

/// Quick Start for the person's roles, then who to ask, then each topic's articles, closed until clicked (a search opens what it finds).
/// Only admins see the admin articles.
export function helpPage({ view, setView, access = {}, hasEvaluations = false, districtID = null, ownContact = null }) {
  const isAdmin = access.isAdmin;
  const query = (view.helpSearch ?? "").trim().toLowerCase();
  const search = el("input", { type: "search", placeholder: "Search Help", "aria-label": "Search Help", value: view.helpSearch ?? "",
    onChange: (e) => setView({ helpSearch: e.target.value }) });
  const matches = (a) => !query || a.title.toLowerCase().includes(query) || a.body.some((p) => p.replaceAll("**", "").toLowerCase().includes(query));
  const quick = quickStarts(access, hasEvaluations);
  if (opensQuickStart && quick.length) {
    opensQuickStart = false;
    opened.add(quick[0].id);
  }
  const article = (a, ...more) => el("details", { className: "help-article", open: !!query || opened.has(a.id),
    onToggle: (e) => { if (!query) { if (e.target.open) opened.add(a.id); else opened.delete(a.id); } } },
    el("summary", {}, a.title), articleBody(a.body), more);
  const quickShown = quick.filter(matches);
  const shown = helpTopics.filter((topic) => topic.title !== quickTopic).map((topic) => ({ ...topic, articles: topic.articles.filter((a) => (isAdmin || !a.admin) && matches(a)) }))
    .filter((topic) => topic.articles.length);
  return el("div", { className: "help" },
    el("div", { className: "row", style: "margin-top:0;margin-bottom:12px" }, search),
    quickShown.length ? el("section", { className: "card help-topic" }, el("h3", {}, quickTopic),
      quickShown.map((a) => article(a, el("p", { className: "print-only" }, "Sign in at observationhub.app with your work email."), el("h4", {}, "Who to Ask"),
        // Until a contact is entered, an admin's own address on the pages they hand to others.
        contactLine(districtID, a.id === "quick-admin" ? null : ownContact),
        el("button", { type: "button", className: "secondary", onClick: (e) => printArticle(e.currentTarget) }, "Print…")))) : null,
    query ? null : contactCard(districtID),
    shown.length ? shown.map((topic) => el("section", { className: "card help-topic" }, el("h3", {}, topic.title),
      topic.articles.map((a) => article(a))))
      : quickShown.length ? null : el("p", { className: "muted" }, "No help matches that search."));
}

/// Opens Help with the person's own Quick Start open.
export function openQuickStart(openHelp) {
  opensQuickStart = true;
  openHelp();
}

const welcomeKey = "observationHubWelcomeShown";

/// The first time someone signs in: what they can do, what stays private, and who to ask.
export function showWelcomeIfNeeded(districtID, openHelp) {
  if (storage.getItem(welcomeKey)) return;
  const close = () => { storage.setItem(welcomeKey, "1"); dialog.close(); dialog.remove(); };
  const row = (title, text) => el("div", { className: "welcome-row" }, el("strong", {}, title), el("p", { className: "muted" }, text));
  const dialog = el("dialog", { className: "welcome", "aria-labelledby": "welcome-title" },
    el("h2", { id: "welcome-title" }, "Welcome"),
    el("p", {}, "Your district added you to Observation Hub."),
    row("Your Roles Decide What You See", "Each role in each district opens its pages: observers enter observations, district admins manage people, and so on. Settings lists your roles."),
    row("Always Current", "Observations, feedback cycles, and messages appear as they're entered or imported."),
    row("Private Details Stay Private", "Private notes stay with their writer and the district's admins, and teachers see only what's released to them."),
    row("Help Is in the Sidebar", "Quick Start has your first steps on one page, and Words to Know covers terms that are new to you."),
    el("div", { className: "welcome-row" }, el("strong", {}, "Who to Ask"), contactLine(districtID)),
    el("div", { className: "row" },
      el("button", { type: "button", onClick: () => { close(); openQuickStart(openHelp); } }, "Open Quick Start"),
      el("button", { type: "button", className: "secondary", onClick: close }, "Not Now")));
  dialog.addEventListener("cancel", close);
  document.body.append(dialog);
  dialog.showModal();
}
