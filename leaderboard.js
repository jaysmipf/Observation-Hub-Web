// Leader Board: every campus's rank for the dates Showing covers, and for campuses
// whose data this person has, their leaders' observations toward the goal. Campus users and
// coaches rank from the database's leader counts. Without Leader Board Numbers (roles.js), other
// campuses show only their rank.

import { el, info, headline } from "./ui.js";
import { fixed } from "./metrics.js";
import { filters } from "./filters.js";
import { showingBar, showingHelp, otherDatesPicker } from "./showing.js";
import { leaderBoardDates, otherBoardDates, shownBoard } from "./sample.js";
import { hasNoScores } from "./data.js";
import { displayName, firstLast, leaderMatcher } from "./names.js";
import { showsLeaderBoardNumbers } from "./roles.js";

const rankings = [
  { key: "perLeader", title: "Campuses by Per Leader" },
  { key: "campusTotal", title: "Campuses by Total" },
];

export function leaderBoardPage({ data, view, setView }) {
  const { ranking, settings, observations } = data;
  const rankBy = rankings.some((r) => r.key === view.boardRanking) ? view.boardRanking : "perLeader";
  // Observations rank and count toward the goal (T-TESS is shown beside it).
  const board = shownBoard(ranking, view, settings, rankBy);
  const other = otherBoardDates(view, settings);

  const page = el("div", {}, showingBar(view, setView, settings, { caption: board?.caption,
    other: other != null, onChoose: () => (other ? { leaderBoardDates: "showing" } : {}),
    extra: otherDatesPicker(leaderBoardDates, other?.key ?? null, settings, (key) => setView({ leaderBoardDates: key })),
    explanation: `The board covers ${other ? "the dates in Other Dates" : showingHelp(view)}, and the goal is scaled to the school days in it. Last Week and Last Month are the whole week (Monday–Sunday) and month before this one. They're only for this page and its At a Glance card, and aren't offered while the filters have dates.` }));

  if (!board) {
    if (filters.range.kind !== "all") {
      page.append(el("section", { className: "card" }, el("h3", {}, "No Ranking for These Dates"),
        el("p", { className: "muted" }, "No leader has a scored observation in the dates in the filters.")));
      return page;
    }
    page.append(el("section", { className: "card" }, el("h3", {}, "No Ranking Yet"),
      el("p", { className: "muted" }, "The district's Leader Board appears here once it's shared with you and synced.")));
    return page;
  }
  if (other && board.schoolDays === 0) {
    page.append(el("section", { className: "card" }, el("h3", {}, `No School Days ${other.title}`),
      el("p", { className: "muted" }, "Every weekday is a holiday or break on the School Calendar, so there's no goal to rank against. Choose other dates above.")));
    return page;
  }
  // Campuses whose observations are here (their leaders' cards), and whose numbers show.
  const myCampuses = new Set(observations.map((o) => o.school));
  const access = data.boardAccess;
  const own = new Set(access?.ownCampuses?.length ? access.ownCampuses : myCampuses);
  const numbersFor = (campus) => showsLeaderBoardNumbers(access, campus);
  const hidesSome = board.campuses.some((entry) => !numbersFor(entry.campus));
  const picker = el("select", { "aria-label": "Rank", onChange: (e) => setView({ boardRanking: e.target.value }) },
    rankings.map((r) => el("option", { value: r.key, selected: r.key === rankBy }, r.title)));

  // The number on its At a Glance card, for people who see leaders' numbers.
  const glance = leaderBoardGlance(board, access, board.name);
  if (glance.value.includes(" of ")) page.append(el("div", { className: "headline-row single" }, headline("Leaders at Their Goal", glance.value, { caption: glance.detail })));
  if (hidesSome) page.append(el("p", { className: "caption-line" }, "Other campuses show only their rank."));
  page.append(el("section", { className: "card" },
    el("div", { className: "card-title" }, el("h3", {}, "Rankings"), picker,
      info(`Campuses ranked by ${rankBy === "campusTotal" ? "their leaders' total observations" : "average observations per leader"} in ${board.label}. ${hidesSome ? "Other campuses show only their rank (their numbers are shown only to people with Leader Board Numbers turned on); your campuses show their leaders and counts." : "Campuses whose observations you see show their leaders."} The goal is ${settings.leaderWeeklyGoal ?? 8} per leader per week, scaled to the school days in the period (${settings.leaderWeeklyGoal ?? 8} × school days ÷ 5) and rounded up to a whole observation; a half-time leader's goal is half of that, rounded up.`)),
    el("div", { className: "board" }, board.campuses.map((entry) => {
      const mine = own.has(entry.campus);
      const shown = numbersFor(entry.campus);
      const numbers = shown ? entryNumbers(entry, rankBy) : null;
      const opens = shown && myCampuses.has(entry.campus);
      const details = el("details", { className: "board-row" },
        el("summary", {},
          el("span", { className: `rank rank-${Math.min(entry.rank, 4)}` }, el("span", { className: "visually-hidden" }, "Number "), String(entry.rank)),
          el("span", { className: "board-name" }, el("span", { className: mine ? "strong" : null }, entry.campus),
            numbers?.secondary ? el("span", { className: "muted small" }, numbers.secondary) : null),
          numbers?.primary ? el("span", { className: "board-value" }, numbers.primary) : null,
          mine ? el("span", { className: "muted small" }, "Your Campus") : null),
        opens ? leaders(entry.campus, board, settings, observations, data.ttess) : null);
      if (!opens) details.addEventListener("click", (e) => e.preventDefault());
      return details;
    }))));
  return page;
}

/// At a Glance's Leader Board card, by role (the app's LeadershipBoard.glance; keep the two in step):
/// everyone with every campus's numbers gets the district's leaders at their goal; campus users and
/// coaches get their own campuses' leaders and ranks; people with ranks only, how many are ranked.
export function leaderBoardGlance(board, access, periodName) {
  const { campuses, people } = board;
  const total = campuses.length.toLocaleString();
  // A campus with no observations isn't on top of anything.
  const top = campuses[0]?.total > 0 ? campuses[0] : null;
  const topName = top ? `Top campus: ${top.campus}` : null;
  const atGoal = (list) => `${list.filter((p) => p.met).length.toLocaleString()} of ${list.length.toLocaleString()}`;
  const mine = new Set(access?.ownCampuses ?? []);
  const everyCampus = !access || access.seesWholeDistrict || access.coversEveryCampus || !mine.size;

  if (everyCampus && access?.seesLeaderBoardNumbers !== false) {
    const best = top ? ` · ${topName} (${board.ranking === "campusTotal" ? `${top.total.toLocaleString()} observations` : `${fixed(top.average, 1)} per leader`})` : "";
    return { value: atGoal(people), caption: `Leaders at their goal ${periodName}`, detail: `${atGoal(campuses)} campuses at goal${best}` };
  }
  if (!mine.size) return { value: total, caption: `Campuses ranked ${periodName}`, detail: topName };

  // In ranking order, so the first is the highest and the last the lowest.
  const own = campuses.filter((c) => mine.has(c.campus));
  if (!own.length) return { value: "–", caption: "No leaders are set for your campuses", detail: topName };
  const names = new Set(own.map((c) => c.campus));
  const value = atGoal(people.filter((p) => p.campuses.some((campus) => names.has(campus))));
  const [highest, lowest] = [own[0], own.at(-1)];
  if (own.length === 1) {
    return { value, caption: `${highest.campus} leaders at their goal ${periodName}`,
      detail: `Ranked #${highest.rank} of ${total}${top && highest.rank > 1 ? ` · ${topName}` : ""}` };
  }
  return { value, caption: `Your campuses' leaders at their goal ${periodName}`,
    detail: own.length <= 3
      ? `${own.map((c) => `${c.campus} #${c.rank}`).join(", ")} of ${total} campuses`
      : `Highest: ${highest.campus} #${highest.rank} · Lowest: ${lowest.campus} #${lowest.rank} of ${total} campuses` };
}

/// The campus's numbers, when the district shared them: the ranked value, and the other detail.
function entryNumbers(entry, rankBy) {
  if (entry.total == null || entry.leaders == null || entry.average == null) return null;
  const perLeader = `${fixed(entry.average, 1)} per leader`;
  const observations = `${entry.total.toLocaleString()} observations`;
  const leaderCount = `${entry.leaders} ${entry.leaders === 1 ? "leader" : "leaders"}`;
  return rankBy === "campusTotal"
    ? { primary: observations, secondary: `${perLeader} · ${leaderCount}` }
    : { primary: perLeader, secondary: `${observations} · ${leaderCount}` };
}

/// This person's campus: each leader's scored observations at the campus in the board's dates,
/// toward the goal (Goal per Leader × school days ÷ 5 × their share), plus their T-TESS count.
function leaders(campus, board, settings, observations, ttess) {
  const list = settings.leaders.filter((l) => l.campus === campus);
  if (!list.length) return el("p", { className: "muted small board-leaders" }, "No leaders are set for this campus.");
  const { start, end } = board.counted;
  const key = (name) => displayName(name).trim().toLowerCase();
  const inRange = (date) => date && date >= start && date < end;
  const observerOf = leaderMatcher(settings.leaders);
  const counted = (name) => observations.filter((o) => o.school === campus && key(observerOf(o)) === key(name) && !hasNoScores(o) && inRange(o.date)).length;
  const ttessCount = (name) => ttess.filter((t) => t.school === campus && key(observerOf(t)) === key(name) && inRange(t.date)).length;
  const cards = list.map((leader) => {
    const share = leader.timeShare ?? 1;
    // Rounded up to whole observations, like the app (22.4 already needs 23 to meet).
    const goal = Math.ceil(board.goal * share - 0.000001);
    const done = counted(leader.name);
    const progress = goal > 0 ? Math.min(done / goal, 1) : 0;
    const t = ttessCount(leader.name);
    return { name: firstLast(leader.name), done, goal, progress, met: done >= goal, partTime: share < 1, ttess: t };
  }).sort((a, b) => b.done - a.done || a.name.localeCompare(b.name));
  return el("div", { className: "board-leaders" }, cards.map((c) =>
    el("div", { className: "leader-card" },
      el("div", { className: "ring", style: `--progress:${c.progress}`, role: "img", "aria-label": `${Math.round(c.progress * 100)}% of goal` },
        el("span", {}, c.met ? "✓" : `${Math.round(c.progress * 100)}%`)),
      el("div", {},
        el("div", { className: "strong" }, c.name),
        el("div", { className: "muted small" }, `${c.done} of ${c.goal}${c.ttess ? ` · + ${c.ttess} T-TESS` : ""}`),
        c.partTime ? el("div", { className: "muted small" }, "Half time") : null))));
}
