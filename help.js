// Help, whose articles are shared with the app (helptext.js, generated), and the welcome shown the
// first time someone signs in (the app's viewer welcome).

import { el } from "./ui.js";
import { storage } from "./storage.js";
import { helpTopics } from "./helptext.js";
import { contactCard, contactLine } from "./contact.js";

/// "**bold**" in help text, without using HTML.
function richText(text) {
  return text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((part) => (part.startsWith("**") ? el("strong", {}, part.slice(2, -2)) : part));
}

/// An article's headings, paragraphs, and bullets.
function articleBody(body) {
  const parts = [];
  for (const text of body) {
    if (text.startsWith("- ")) {
      if (parts.at(-1)?.tagName !== "UL") parts.push(el("ul"));
      parts.at(-1).append(el("li", {}, richText(text.slice(2))));
    } else parts.push(text.startsWith("### ") ? el("h4", {}, text.slice(4)) : el("p", {}, richText(text)));
  }
  return parts;
}

/// Who to ask, then each topic's articles, closed until clicked (a search opens what it finds).
/// Only admins see the admin articles.
export function helpPage({ view, setView, isAdmin = false, districtID = null }) {
  const query = (view.helpSearch ?? "").trim().toLowerCase();
  const search = el("input", { type: "search", placeholder: "Search Help", "aria-label": "Search Help", value: view.helpSearch ?? "",
    onChange: (e) => setView({ helpSearch: e.target.value }) });
  const matches = (a) => !query || a.title.toLowerCase().includes(query) || a.body.some((p) => p.replaceAll("**", "").toLowerCase().includes(query));
  const shown = helpTopics.map((topic) => ({ ...topic, articles: topic.articles.filter((a) => (isAdmin || !a.admin) && matches(a)) }))
    .filter((topic) => topic.articles.length);
  return el("div", { className: "help" },
    el("div", { className: "row", style: "margin-top:0;margin-bottom:12px" }, search),
    query ? null : contactCard(districtID),
    shown.length ? shown.map((topic) => el("section", { className: "card help-topic" }, el("h3", {}, topic.title),
      topic.articles.map((article) => el("details", { className: "help-article", open: !!query },
        el("summary", {}, article.title), articleBody(article.body)))))
      : el("p", { className: "muted" }, "No help matches that search."));
}

const welcomeKey = "observationHubWelcomeShown";

/// The first time someone signs in: what they can do, what stays private, and who to ask.
export function showWelcomeIfNeeded(districtID) {
  if (storage.getItem(welcomeKey)) return;
  const close = () => { storage.setItem(welcomeKey, "1"); dialog.close(); dialog.remove(); };
  const row = (title, text) => el("div", { className: "welcome-row" }, el("strong", {}, title), el("p", { className: "muted" }, text));
  const dialog = el("dialog", { className: "welcome", "aria-labelledby": "welcome-title" },
    el("h2", { id: "welcome-title" }, "Welcome"),
    el("p", {}, "Your district added you to Observation Hub."),
    row("Your Roles Decide What You See", "Each role in each district opens its pages: observers enter observations, district admins manage people, and so on. Settings lists your roles."),
    row("Always Current", "Observations, feedback cycles, and messages appear as they're entered or imported."),
    row("Private Details Stay Private", "Private notes stay with their writer and the district's admins, and teachers see only what's released to them."),
    row("Help Is in the Sidebar", "It explains each page, and Words to Know covers terms that are new to you."),
    el("div", { className: "welcome-row" }, el("strong", {}, "Who to Ask"), contactLine(districtID)),
    el("button", { type: "button", onClick: close }, "Get Started"));
  dialog.addEventListener("cancel", close);
  document.body.append(dialog);
  dialog.showModal();
}
