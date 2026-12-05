// Help for people using the website (the app's Help, for viewers), and the welcome shown the
// first time someone signs in (the app's viewer welcome).

import { el } from "./ui.js";
import { storage } from "./storage.js";
import { config } from "./config.js";

const articles = [
  {
    title: "Getting Around",
    body: [
      "The sidebar lists the pages shared with you. **At a Glance** shows one card per page with its headline number; click a card to open the page. On a phone, open the pages with **☰ Menu** beside the page title.",
      "If only certain teachers were shared with you (no campus), you see their **Teacher Profile**, plus the Leader Board if it was shared.",
      "A district's admin who signs in with the Apple Account they use in the app sees their own districts here too, view only, with every page the website has (Teacher Growth and Observer Calibration are in the app). Notes stay in the app.",
      "If campuses from more than one district are shared with you, a **District** menu appears in the sidebar. Choose a district to see it on its own, with its own calendar and PM Routines, or **All Districts** to see them together, grouped by District. Profiles and the Leader Board are in each district.",
      "The filters at the top of each page (Campus, Observer, Grade, and more) are shared by every page, so a filter you set stays on as you move around. **Clear Filters** removes them.",
      "When the district uploads them, **TIA Designation** (Acknowledged, Recognized, Exemplary, Master, or Non-TIA) and **DOI** (District of Innovation) appear in the filters, with their own charts on Trends and T-TESS Trends and columns in the By Teacher Group tables. **New vs. Experienced** shows everyone as Unknown until the district uploads its New Teacher list.",
      "Click a period on a chart (a week, month, or PM Routine) to filter to those dates; click it again to clear. Click a row in a Metrics by… table to filter to that campus, observer, or teacher.",
    ],
  },
  {
    title: "Periods and Dates",
    body: [
      "**Period** (Week, Month, PM Routine) decides how charts group dates. Tiles show the latest period with its change from the one before.",
      "The **date menu** in the filters narrows every page to a range: This School Year, This Month, Last 30 Days, a whole school year, a PM Routine, or your own dates.",
      "Weeks run Monday to Sunday. School days skip weekends and the district's holidays.",
    ],
  },
  {
    title: "Observations",
    body: [
      "Look-fors are scored 1 to 4; N/A and blanks are left out of averages. **High Quality** is an observation whose average is 3 or higher.",
      "- **Trends:** counts, averages, High Quality, and % With Action Step over time.",
      "- **Look-Fors:** each look-for and category over time, and the mix of 1s to 4s.",
      "- **Data Table:** every number by group and period. Choose columns, a heatmap, formatting rules, or Compare with Previous Period; Export CSV saves what's shown.",
      "- **Document Status:** whether observations reached teachers. **Action Steps** and **Feedback Cycles** follow coaching.",
    ],
  },
  {
    title: "T-TESS",
    body: [
      "T-TESS ratings run 1 (Improvement Needed) to 5 (Distinguished). **% Proficient or Above** is the share of evaluations averaging 3 or higher.",
      "T-TESS Trends, Dimensions, Data Table, and Document Status work like their observation pages.",
    ],
  },
  {
    title: "Profiles and Comparisons",
    body: [
      "Campus, Observer (or My Profile), and Teacher Profiles show one campus or person. Only the dates in the filters apply to them.",
      "A profile compares with everyone else only when there are at least 3 others with 10 observations between them, so small groups aren't singled out. The ▼ on a bar marks the comparison.",
    ],
  },
  {
    title: "Coverage and the Leader Board",
    body: [
      "**Coverage** shows which teachers haven't been observed (or evaluated) in a window, and how often each is visited.",
      "The **Leader Board** shows each campus's rank from the district. Your own campuses show their leaders' progress toward the weekly goal. With several campuses, At a Glance lists each one's rank, or with four or more, how many are in the top half.",
    ],
  },
  {
    title: "Settings",
    body: [
      "**Display:** Hide Unscored, Hide Unreleased, the campuses shown, and the district colors. When something is hidden, **Some Data Hidden** appears beside the filters.",
      "**Your Name and Goal:** choose yourself if you observe, to see your weekly goal on At a Glance.",
      "Settings and filters are kept in this browser only.",
    ],
  },
  {
    title: "What's Shared and Privacy",
    body: [
      "You see only what your district shared with your Apple Account, view only. Notes are never shared, and nothing you do changes the district's data.",
      "**Shared With You** lists everything shared with you and accepts new invitations: enter the invitation code (like K7Q4-MP2X) or paste the invitation message, and choose Accept Invitation. The link in the invitation fills in the code for you. Codes work for 30 days.",
      "The Apple Account you're signed in with shows above Sign Out and on Shared With You. Signing out removes the copy kept in this browser. On a shared computer, sign out when you're done.",
      "**Signed out after 30 minutes without use:** if the page isn't clicked, typed in, scrolled, or touched for 30 minutes, in any of its tabs, you're signed out and this browser's copy is removed. \"Still There?\" appears a minute before; choose Stay Signed In to keep going. A sign-in left open when the browser was closed is signed out the same way.",
    ],
  },
  {
    title: "Signing In",
    body: [
      "Use the Apple Account the district's invitation was sent to. You don't need an Apple device.",
      "If accepting says the invitation wasn't sent to your Apple Account, sign out and sign in with the account it was sent to, or ask for a new invitation.",
      "If your Apple Account uses Advanced Data Protection, you may see an error (such as \"Authentication Error\") when signing in and not be able to use this site. Use the app on an Apple device, or an Apple Account without Advanced Data Protection.",
    ],
  },
  {
    title: "No Apple Account?",
    body: [
      "You don't need an iPhone, iPad, or Mac. Anyone can make a free Apple Account in a web browser, on Windows too: go to account.apple.com and choose Create Your Apple Account.",
      "Use the work email address your invitation was sent to; the invitation opens only for that email. Confirm the email and phone number Apple asks for, then sign in here and enter your invitation code.",
      "Some district email systems hold Apple's confirmation email; check your junk or quarantine folder, or ask district IT to allow mail from Apple.",
    ],
  },
];

/// "**bold**" in help text, without using HTML.
function richText(text) {
  return text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((part) => (part.startsWith("**") ? el("strong", {}, part.slice(2, -2)) : part));
}

/// Only while plans are on (config.requiresLicense).
const planArticle = {
  title: "The District's Plan",
  body: [
    "The website comes with the district's **Complete** plan. If the district has another plan, or its license has ended, the website shows **District Plan** instead of the pages; what's shared with you is kept and comes back when the plan includes the website.",
    "You can still see what's shared with you in the Observation Insights app on an iPhone, iPad, or Mac, as the district's plan allows.",
    "Questions about the plan go to the person who shared with you. The plans are described at dashboard.r6tsl.org/plans.",
  ],
};

function paragraph(text) {
  return text.startsWith("- ") ? el("li", {}, richText(text.slice(2))) : el("p", {}, richText(text));
}

export function helpPage({ view, setView }) {
  const query = (view.helpSearch ?? "").trim().toLowerCase();
  const search = el("input", { type: "search", placeholder: "Search Help", "aria-label": "Search Help", value: view.helpSearch ?? "",
    onChange: (e) => setView({ helpSearch: e.target.value }) });
  const all = config.requiresLicense ? [...articles, planArticle] : articles;
  const shown = all.filter((a) => !query || a.title.toLowerCase().includes(query) || a.body.some((p) => p.toLowerCase().includes(query)));
  return el("div", { className: "help" },
    el("div", { className: "row", style: "margin-top:0;margin-bottom:12px" }, search),
    shown.length ? shown.map((article) => {
      const parts = [];
      let list = null;
      for (const text of article.body) {
        const node = paragraph(text);
        if (node.tagName === "LI") { list ??= el("ul"); list.append(node); if (!parts.includes(list)) parts.push(list); }
        else { list = null; parts.push(node); }
      }
      return el("section", { className: "card help-article" }, el("h3", {}, article.title), parts);
    }) : el("p", { className: "muted" }, "No help matches that search."));
}

const welcomeKey = "observationInsightsWelcomeShown";

/// The first time someone signs in: what they can do and what stays private.
export function showWelcomeIfNeeded(sharedBy) {
  if (storage.getItem(welcomeKey)) return;
  const close = () => { storage.setItem(welcomeKey, "1"); dialog.close(); dialog.remove(); };
  const row = (title, text) => el("div", { className: "welcome-row" }, el("strong", {}, title), el("p", { className: "muted" }, text));
  const dialog = el("dialog", { className: "welcome", "aria-labelledby": "welcome-title" },
    el("h2", { id: "welcome-title" }, "Welcome"),
    el("p", {}, sharedBy ? `${sharedBy} shared Observation Insights with you.` : "Your district shared Observation Insights with you."),
    row("View Only", "You can explore, filter, and export what's shared, but nothing you do changes the district's data."),
    row("Always Current", "New observations appear as the district imports them."),
    row("Private Details Stay Private", "You see only the campuses, teachers, or Leader Board chosen for you."),
    row("Help Is in the Sidebar", "Help explains each page. Shared With You lists what's shared with you."),
    el("button", { type: "button", onClick: close }, "Get Started"));
  dialog.addEventListener("cancel", close);
  document.body.append(dialog);
  dialog.showModal();
}
