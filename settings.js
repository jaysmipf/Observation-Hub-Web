// Settings (the app's Display and You panes, for viewers): Hide Unscored, Hide Unreleased,
// Shown Campuses, District Colors; Your Name and the weekly observation goal. Everything here
// is kept in this browser only, except the goal of someone signed in (also saved in Observation
// Hub, inbox.js saveGoal/adoptGoal). Also the weekly goal card for At a Glance (WeeklyGoalCard).

import { el, chartBox } from "./ui.js";
import { filters, save as saveFilters, documentStatusName, compareValues } from "./filters.js";
import { presets, currentPreset, setPreset, themeColors } from "./theme.js";
import { displayName, firstLast } from "./names.js";
import { hasNoScores } from "./data.js";
import { storage } from "./storage.js";
import { icon, providerLogo } from "./icons.js";
import { roleTitles, place } from "./account.js";

// MARK: You

const youKey = "observationHubYou";

/// Your Name (an observer, "Last, First"), whether the weekly goal shows, and the goal.
export function you() {
  try {
    return { name: "", showGoal: true, goal: 8, ...JSON.parse(storage.getItem(youKey)) };
  } catch {
    return { name: "", showGoal: true, goal: 8 };
  }
}

export function saveYou(changes) {
  storage.setItem(youKey, JSON.stringify({ ...you(), ...changes }));
}

const same = (a, b) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/// Who "you" are: signed in to a district from Observation Hub (`data.myPersonID`), your
/// observations are the ones you own, named by the spelling you use most (no setting needed);
/// otherwise (the sample) the observer chosen as Your Name. The app's MyObserver.
export function identity(data) {
  const me = you();
  if (data.myPersonID) {
    const person = String(data.myPersonID).toLowerCase();
    const isMine = (o) => !!o.ownerID && String(o.ownerID).toLowerCase() === person;
    const counts = new Map();
    for (const o of data.observations) if (isMine(o)) counts.set(o.observer, (counts.get(o.observer) ?? 0) + 1);
    const name = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
    return { byPerson: true, personID: person, name, isMine };
  }
  return { byPerson: false, personID: null, name: me.name, isMine: (o) => same(o.observer, me.name) };
}

/// A campus leader's goal follows the Leader Board: Goal per Leader × their share (half time
/// is half), rounded up. Anyone else uses the goal they set (WeeklyGoal.effectiveGoal).
export function effectiveGoal(data) {
  const { settings } = data;
  const me = you();
  const who = identity(data);
  const listings = settings.leaders.filter((l) => (who.byPerson && l.personID
    ? String(l.personID).toLowerCase() === who.personID
    : !!who.name && same(displayName(l.name), displayName(who.name))));
  if (!listings.length) return { goal: me.goal, followsLeaderGoal: false };
  const share = Math.min(listings.reduce((sum, l) => sum + (l.timeShare ?? 1), 0), 1);
  return { goal: Math.ceil((settings.leaderWeeklyGoal ?? 8) * share), followsLeaderGoal: true };
}

// MARK: Settings page

export function settingsPage({ data, districtName = null, rerender, roles = null, profileReports = null, inbox = null, saveGoal = null }) {
  const { settings } = data;
  const me = you();
  const update = () => { saveFilters(); rerender(); };
  const toggle = (label, checked, onChange, help) => el("div", { className: "setting" },
    el("label", { className: "check" }, el("input", { type: "checkbox", checked, onChange: (e) => onChange(e.target.checked) }), label),
    help ? el("p", { className: "muted small" }, help) : null);

  // Display
  const campuses = [...new Set([...data.observations, ...data.ttess].map((o) => o.school).filter(Boolean))].sort((a, b) => compareValues("campus", a, b));
  const hasStatuses = [...data.observations, ...data.ttess].some((o) => documentStatusName(o));
  const display = el("section", { className: "card" },
    el("h3", {}, "Display"),
    toggle("Hide Unscored", filters.hideUnscored, (v) => { filters.hideUnscored = v; update(); },
      "Leaves out observations where every look-for is blank or N/A, and T-TESS evaluations with no ratings."),
    hasStatuses ? toggle("Hide Unreleased", filters.hideUnreleased, (v) => { filters.hideUnreleased = v; update(); },
      "Leaves out observations and evaluations not yet released to the teacher. Document Status pages still count them.") : null,
    campuses.length > 1 ? el("div", { className: "setting" },
      el("strong", {}, "Shown Campuses"),
      el("p", { className: "muted small" }, "Campuses you turn off are left out of every page. Clear Filters doesn't change this."),
      el("div", { className: "campus-list" }, campuses.map((c) => el("label", { className: "check" },
        el("input", { type: "checkbox", checked: !filters.hiddenCampuses.includes(c), onChange: (e) => {
          filters.hiddenCampuses = e.target.checked ? filters.hiddenCampuses.filter((x) => x !== c) : [...filters.hiddenCampuses, c];
          update();
        } }), c)))) : null,
    currentPreset().fromDistrict
      ? el("div", { className: "setting" },
        el("p", {}, "District Colors: ", el("strong", {}, currentPreset().name)),
        el("p", { className: "muted small" }, "Chosen by the district's admins for everyone in it."))
      : el("div", { className: "setting" },
        el("label", { className: "check" }, "District Colors",
          el("select", { onChange: (e) => { setPreset(e.target.value); rerender(); } },
            presets.map((p) => el("option", { value: p.name, selected: p.name === currentPreset().name }, p.name)))),
        el("p", { className: "muted small" }, "The accent color for charts and buttons, like the app's District Colors.")),
    el("p", { className: "muted small" }, "These apply to this browser only."));

  // You
  const observers = [...new Set([...data.observations, ...data.ttess].map((o) => o.observer).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const goal = effectiveGoal(data);
  const who = identity(data);
  const youCard = el("section", { className: "card" },
    el("h3", {}, districtName ? `Your Name and Goal in ${districtName}` : "Your Name and Goal"),
    who.byPerson
      // Signed in: your observations are the ones linked to you, however an export spells your name.
      ? el("div", { className: "setting" },
        el("p", {}, el("strong", {}, "Your Name: "), who.name ? displayName(who.name) : "No Observations Yet"),
        el("p", { className: "muted small" }, "Your observations are the ones linked to you in Observation Hub, however an export spells your name."))
      : el("div", { className: "setting" },
        el("label", { className: "check" }, "Your Name",
          el("select", { onChange: (e) => { saveYou({ name: e.target.value }); rerender(); } },
            el("option", { value: "", selected: !me.name }, "Not Set"),
            observers.map((o) => el("option", { value: o, selected: same(o, me.name) }, o)))),
        el("p", { className: "muted small" }, "Choose yourself if you observe, to see your weekly goal on At a Glance.")),
    who.name ? toggle("Show Weekly Observation Goal", me.showGoal, (v) => { saveYou({ showGoal: v }); rerender(); }) : null,
    who.name && me.showGoal ? el("div", { className: "setting" },
      goal.followsLeaderGoal
        ? el("p", {}, `Goal: ${goal.goal} observations per week, the Leader Board's goal for your role.`)
        : el("label", { className: "check" }, "Observations per Week",
          el("input", { type: "number", min: 1, max: 50, value: me.goal, style: "width:5em",
            onChange: (e) => { const v = parseInt(e.target.value, 10); if (v > 0) { saveYou({ goal: v }); saveGoal?.(v); rerender(); } } }))) : null,
    who.byPerson ? el("p", { className: "muted small" }, "Your goal is saved in Observation Hub, so it's the same in the app, and the Weekly Goal reminder in your Inbox uses it.") : null);
  // Signed in to Observation Hub: the roles on the user list.
  const rolesCard = roles ? el("section", { className: "card" },
    el("h3", {}, "Your Roles"),
    roles.length
      ? el("ul", { className: "role-list" }, roles.map((role) => el("li", {}, el("strong", {}, roleTitles[role.role] ?? role.role), el("span", { className: "muted" }, place(role)))))
      : el("p", { className: "muted" }, "You don't have any roles yet. Ask your district's administrator."),
    el("p", { className: "muted small" }, "Roles come from your district's user list and decide which pages and data you see.")) : null;
  // Sign-in methods: email codes always; Google (and Apple, once set up) can be added.
  const methodsCard = roles ? el("section", { className: "card" }, el("h3", {}, "Sign-In Methods"), el("p", { className: "muted" }, "Loading…")) : null;
  if (methodsCard) fillSignInMethods(methodsCard, rerender);
  const deleteCard = roles ? el("section", { className: "card" },
    el("h3", {}, "Delete Account"),
    el("p", { className: "muted small" }, "Removes your roles and your sign-in. Observations and evaluations you did stay with your district, which owns them."),
    el("button", { type: "button", className: "secondary destructive", onClick: confirmDeleteAccount }, "Delete Account…")) : null;
  return el("div", { className: "settings" }, rolesCard, methodsCard, display, youCard, inbox, profileReports, deleteCard);
}

/// Delete Account: what goes, what stays, and typing DELETE to go ahead (the app's DeleteAccountSheet).
function confirmDeleteAccount() {
  const typed = el("input", { type: "text", autocomplete: "off", "aria-label": "Type DELETE to confirm" });
  const note = el("p", { className: "muted small", role: "status" });
  const dialog = el("dialog", { className: "observation-sheet grouped", "aria-label": "Delete Account" });
  const close = () => { dialog.close(); dialog.remove(); };
  const remove = el("button", { type: "button", className: "secondary destructive", disabled: true, onClick: async () => {
    remove.disabled = true;
    note.textContent = "Deleting…";
    const { deleteAccount } = await import("./account.js");
    const error = await deleteAccount();
    if (error) { note.textContent = error; remove.disabled = false; return; }
    close();
  } }, "Delete");
  typed.addEventListener("input", () => { remove.disabled = typed.value.trim().toUpperCase() !== "DELETE"; });
  const list = (items) => el("ul", {}, items.map((item) => el("li", {}, item)));
  dialog.append(
    el("header", { className: "sheet-header" }, el("button", { type: "button", className: "secondary", onClick: close }, "Cancel"), el("h3", {}, "Delete Account?"), remove),
    el("div", { className: "observation-body" },
      el("h4", {}, "What Goes"),
      list(["Your roles in every district", "Your sign-in, including Google and Sign in with Apple", "Your Inbox messages and settings, and your saved views", "Every district's data in this browser"]),
      el("h4", {}, "What Stays"),
      list(["Observations, evaluations, notes, and feedback cycles you did", "Your name and email on your district's list, so admins can see who did the work"]),
      el("p", { className: "muted small" }, "These belong to your district. To use Observation Hub again, ask your district's administrator to give you a role. This can't be undone."),
      el("h4", {}, "Type DELETE to Confirm"),
      el("div", { className: "group" }, el("div", { className: "group-row" }, typed)),
      note));
  dialog.addEventListener("cancel", close);
  document.body.append(dialog);
  dialog.showModal();
}

/// One row per way to sign in: its symbol, which account it uses, and Add or Remove. `note` says
/// how the last change went (the card is drawn again after it).
async function fillSignInMethods(card, rerender, note = "") {
  const { signInMethods, signedInEmail, linkProvider, unlinkProvider } = await import("./account.js");
  const { config } = await import("./config.js");
  const [identities, email] = await Promise.all([signInMethods(), signedInEmail()]);
  const status = el("p", { className: "muted small", role: "status" }, note);
  const row = (symbol, title, detail, control) => el("li", {},
    el("span", { className: "method-symbol" }, symbol),
    el("div", { className: "method-text" }, el("strong", {}, title), el("span", { className: "muted small" }, detail)),
    control);
  const providers = [["google", "Google"], ...(config.appleWebSignIn ? [["apple", "Apple"]] : [])];
  const missing = providers.filter(([provider]) => !identities.some((i) => i.provider === provider)).map(([, title]) => title).sort();
  const rows = providers.map(([provider, title]) => {
    const identity = identities.find((i) => i.provider === provider);
    if (!identity) {
      return row(providerLogo(provider), title, "Not added", el("button", { type: "button", className: "secondary", "aria-label": `Add ${title}`, onClick: async () => {
        status.textContent = (await linkProvider(provider)) ?? "";
      } }, "Add"));
    }
    return row(providerLogo(provider), title, identity.identity_data?.email ?? "Added",
      el("button", { type: "button", className: "secondary destructive", "aria-label": `Remove ${title}…`, onClick: async () => {
        if (!confirm(`Remove ${title}? You can still sign in with your work email code.`)) return;
        fillSignInMethods(card, rerender, (await unlinkProvider(identity)) ?? `${title} was removed.`);
      } }, "Remove…"));
  });
  card.replaceChildren(el("h3", {}, "Sign-In Methods"),
    el("ul", { className: "method-list" },
      row(icon("mail", 20), "Email Code", email ? `Codes go to ${email}` : "Codes go to your work email", el("span", { className: "muted small" }, "Always On")), ...rows),
    missing.length ? el("p", { className: "muted small" }, `Add ${missing.join(" or ")} to sign in without waiting for an email code.`) : "", status);
}

// MARK: Weekly goal card

const mondayOf = (date) => {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
};

/// Your scored observations this Monday–Sunday week against your goal, and the last 6 weeks.
/// The dashboard's filters don't apply (WeeklyGoalCard in the app).
export function weeklyGoalCard(data) {
  const me = you();
  const who = identity(data);
  if (!who.name || !me.showGoal) return null;
  const { goal } = effectiveGoal(data);
  const mine = data.observations.filter((o) => who.isMine(o) && o.date && !hasNoScores(o));
  const thisWeek = mondayOf(new Date());
  const weeks = Array.from({ length: 6 }, (_, i) => { const d = new Date(thisWeek); d.setDate(d.getDate() - 7 * (5 - i)); return d; });
  const counts = weeks.map((start) => {
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    return mine.filter((o) => o.date >= start && o.date < end).length;
  });
  const done = counts.at(-1);
  const progress = goal ? Math.min(done / goal, 1) : 0;
  const met = done >= goal;
  return el("section", { className: "card goal-card" },
    el("div", { className: "goal-summary" },
      el("div", { className: "ring big", style: `--progress:${progress};--ring:${themeColors.accent}`, role: "img", "aria-label": `${done} of ${goal}` },
        el("span", {}, met ? "✓" : `${Math.round(progress * 100)}%`)),
      el("div", {},
        el("h3", {}, "Weekly Observation Goal"),
        el("div", { className: "goal-count" }, `${done} of ${goal}`),
        met ? el("span", { className: "goal-met" }, "Goal met") : el("div", { className: "muted" }, `${goal - done} to go this week`),
        el("div", { className: "muted small" }, firstLast(who.name)))),
    el("div", { className: "goal-chart" },
      chartBox({
        label: "Last 6 weeks",
        numbers: { kind: "bars", always: true },
        chart: {
          data: {
            labels: weeks.map((w) => w.toLocaleDateString(undefined, { month: "short", day: "numeric" })),
            datasets: [
              { type: "bar", label: "Observations", data: counts, backgroundColor: counts.map((c) => (c >= goal ? themeColors.success : themeColors.chart)), borderRadius: 4 },
              { type: "line", label: "Goal", data: weeks.map(() => goal), borderColor: "#8e8e93", borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5 },
            ],
          },
          options: { maintainAspectRatio: false, layout: { padding: { top: 16 } }, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
        },
      }, 180),
      el("p", { className: "muted small" }, "Your scored observations each week; the dashed line is your goal. Filters don't apply.")));
}

