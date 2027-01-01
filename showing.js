// Showing (the app's GlanceScope and PeriodBar): what a page's numbers, tables, and breakdowns
// cover: the latest week, month, or PM Routine with observations, or every date in the filters.
// The choice carries over from page to page, with the dates written beside it. Charts over time
// always show every date in the filters, and work still to do is always counted as of today.

import { el, info } from "./ui.js";
import { buckets, routinePeriods, periodDates, shortName, startOfDay, addDays } from "./metrics.js";
import { filters, dateBounds, rangeTitle } from "./filters.js";

const nouns = { week: "week", month: "month", pmRoutine: "PM Routine" };

/// The dates in the filters are the outer limit, so choosing some shows all of them, and clearing
/// them goes back to the period shown before, unless the person chose All Dates themselves.
/// Called before each page is drawn; returns whether the dates changed.
export function followDates(view, settings) {
  const active = filters.range.kind !== "all" && dateBounds(settings) != null;
  const dates = active ? JSON.stringify(filters.range) : "";
  if (view.datesSeen === dates) return false;
  view.datesSeen = dates;
  if (!active) {
    if (view.datesChoseAll) view.allDates = false;
    view.datesChoseAll = false;
  } else if (!view.allDates) {
    view.allDates = true;
    view.datesChoseAll = true;
  }
  return true;
}

/// "every date in the filters" or "the latest week with observations", for the ⓘ beside Showing.
export const showingHelp = (view, what = "observations") => (view.allDates ? "every date in the filters" : `the latest ${nouns[view.grain]} with ${what}`);

const short = (date) => date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/// What these records (observations, evaluations, or anything with a `date`) come down to for the
/// Showing choice: { observations, contains(date), start, end, period, previous, name, caption }.
/// `period` is null for All Dates. T-TESS evaluations have their own latest period, so pass theirs.
export function scopeOf(list, settings, view, what = "observations") {
  const filtered = filters.range.kind !== "all" && dateBounds(settings) != null;
  const grain = view.grain;
  if (view.allDates) {
    const dates = list.map((o) => o.date).filter(Boolean);
    const everything = { observations: list, contains: () => true, period: null, previous: null, filtered };
    if (filtered) {
      const { start, end } = dateBounds(settings);
      const title = filters.range.kind === "custom" ? periodDates({ start, end }) : rangeTitle(settings, list);
      return { ...everything, start, end, name: "in these dates", caption: list.length ? `${title} · the dates in the filters` : `No ${what} for these filters` };
    }
    if (!dates.length) return { ...everything, name: "across all dates", caption: `No ${what} for these filters` };
    const first = dates.reduce((a, b) => (b < a ? b : a)), last = dates.reduce((a, b) => (b > a ? b : a));
    const start = startOfDay(first), end = addDays(startOfDay(last), 1);
    return { ...everything, start, end, name: "across all dates", caption: `All Dates · ${short(first) === short(last) ? short(first) : periodDates({ start, end })}` };
  }
  const periods = buckets(list, grain, routinePeriods(settings));
  const latest = periods.at(-1);
  if (!latest) return { observations: [], contains: () => false, period: null, previous: null, filtered, name: "for these filters", caption: `No ${what} for these filters` };
  const { period } = latest;
  const previous = periods.length > 1 ? periods.at(-2) : null;
  const now = new Date();
  const current = period.start <= now && now < period.end;
  let caption;
  if (grain === "pmRoutine") caption = `${period.label} · ${periodDates(period)}`;
  else if (grain === "week") caption = `${current ? "This Week" : "Week"} · ${periodDates(period)}`;
  else caption = current ? `This Month · ${periodDates(period)}` : periodDates(period);
  if (previous) caption += `, compared with ${shortName(previous.period, grain)}`;
  const name = grain === "week" ? (current ? "this week" : "that week") : grain === "month" && current ? "this month" : `in ${period.label}`;
  return {
    observations: latest.observations, contains: (date) => date != null && date >= period.start && date < period.end,
    start: period.start, end: period.end, period, previous, filtered, name, caption,
  };
}

/// Week | Month | PM Routine | All Dates, and the dates they come to. `extra` goes after the choice.
/// Coverage's and the Leader Board's Other Dates replace the choice: `other` is true while they do, and `onChoose` leaves them.
export function showingBar(view, setView, settings, { caption = null, explanation, extra = null, other = false, onChoose = null }) {
  const choices = [["week", "Week"], ["month", "Month"]];
  if (routinePeriods(settings).length || view.grain === "pmRoutine") choices.push(["pmRoutine", "PM Routine"]);
  choices.push(["allDates", "All Dates"]);
  const chosen = other ? null : view.allDates ? "allDates" : view.grain;
  // Chosen by the person, so clearing the dates in the filters leaves it alone.
  const choose = (key) => setView({ ...(key === "allDates" ? {} : { grain: key }), allDates: key === "allDates", datesChoseAll: false, ...onChoose?.() });
  return el("div", { className: "period-bar" },
    el("span", { className: "muted" }, "Showing"),
    el("div", { className: "segmented", role: "radiogroup", "aria-label": "Showing" },
      choices.map(([key, title]) => el("button", {
        type: "button", role: "radio", "aria-checked": key === chosen ? "true" : "false",
        className: key === chosen ? "selected" : null, onClick: () => choose(key),
      }, title))),
    extra,
    explanation ? info(explanation) : null,
    caption ? el("span", { className: "caption" }, caption) : null);
}

/// Dates only one page has (Coverage, Leader Board), beside Showing. `chosen` is null while the page follows
/// Showing. They wait while the filters have dates.
export function otherDatesPicker(choices, chosen, settings, onChange) {
  const dated = filters.range.kind !== "all" && dateBounds(settings) != null;
  return el("select", {
    "aria-label": "Other Dates", disabled: dated, title: dated ? "Clear the dates in the filters to use these" : null,
    onChange: (e) => onChange(e.target.value),
  },
  chosen ? null : el("option", { value: "", selected: true, disabled: true }, "Other Dates"),
  choices.map((d) => el("option", { value: d.key, selected: d.key === chosen }, d.title)));
}

/// Says a card covers every date in the filters, whatever Showing is.
export const everyDateNote = (text = "Every date in the filters") => el("p", { className: "muted small" }, text);
export const asOfToday = "As of today · every date in the filters";
