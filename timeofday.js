// When observations happen, from their begin times (the app's TimeOfDay and TimeOfDayGrid):
// counts by hour, and the Day and Time grid: each day of the week with anything on it by hour, shaded by how many
// began then with each count written in it, a No Time column for those without a begin time, and
// totals for each day and hour. Without any begin times it's one shaded column of days.

import { el } from "./ui.js";
import { clockMinutes } from "./datatable.js";

export const startHour = (o) => { const minutes = clockMinutes(o.beginTime); return minutes == null ? null : Math.floor(minutes / 60); };

export function hourLabel(hour) {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${hour < 12 ? "AM" : "PM"}`;
}

/// Observations with a begin time, by the hour it starts, earliest first.
export function byHour(observations) {
  const groups = new Map();
  for (const o of observations) {
    const hour = startHour(o);
    if (hour == null) continue;
    if (!groups.has(hour)) groups.set(hour, []);
    groups.get(hour).push(o);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([hour, list]) => ({ hour, observations: list }));
}

export const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/// Dated items for the grid ({ date, hour }), from observations or evaluations.
export const momentsOf = (observations) => observations.filter((o) => o.date).map((o) => ({ date: o.date, hour: startHour(o) }));

/// Counts by day (Monday 0 … Sunday 6) and hour, plus each day's items with no begin time.
export function timeGrid(moments) {
  const cells = new Map();
  const noTime = weekdays.map(() => 0);
  for (const m of moments) {
    if (!m.date) continue;
    const day = (m.date.getDay() + 6) % 7;
    if (m.hour == null) { noTime[day] += 1; continue; }
    const key = `${day}|${m.hour}`;
    cells.set(key, (cells.get(key) ?? 0) + 1);
  }
  const used = [...cells.keys()].map((k) => Number(k.split("|")[1]));
  const hours = [];
  if (used.length) for (let h = Math.min(...used); h <= Math.max(...used); h += 1) hours.push(h);
  const counts = weekdays.map((_, day) => hours.map((h) => cells.get(`${day}|${h}`) ?? 0));
  const dayTotals = weekdays.map((_, day) => counts[day].reduce((a, b) => a + b, 0) + noTime[day]);
  const hourTotals = hours.map((_, i) => counts.reduce((sum, row) => sum + row[i], 0));
  // The days the grid shows: only those with something on them.
  const days = weekdays.map((_, day) => day).filter((day) => dayTotals[day] > 0);
  return { hours, days, counts, noTime, dayTotals, hourTotals, total: dayTotals.reduce((a, b) => a + b, 0) };
}

/// The card's info text, the same on every page (the app's TimeOfDayGrid.explanation).
export const dayTimeExplanation = (noun, began = "began", scope = "in these dates") =>
  `How many ${noun} ${began} in each hour of each day of the week ${scope}, darker for more, with totals for each day and hour. Days with none are left out. No Time counts those without a begin time. Without any begin times, it shows each day's count.`;

/// The grid as a table: days down the side, hours across, darker for more. `onSelectDay` makes
/// each day's name a button (Day of Week filter).
export function dayTimeGrid(moments, noun = "observations", onSelectDay = null) {
  const grid = timeGrid(moments);
  if (!grid.total) return el("p", { className: "muted" }, `No ${noun} in these dates.`);
  const hasTimes = grid.hours.length > 0;
  const showsNoTime = hasTimes && grid.noTime.some((n) => n > 0);
  const most = Math.max(1, ...grid.counts.flat(), ...(hasTimes ? grid.noTime : grid.dayTotals));
  const cell = (count, title) => el("td", {
    className: count ? "filled" : "empty",
    // Up to 60% of the accent, so the normal text color reads at 4.5:1 on every cell, in
    // light and dark mode (white text on mid-blue cells didn't).
    style: count ? `--share:${(10 + 50 * count / most).toFixed(0)}%` : null,
    title: `${title}: ${count} ${noun}`,
  }, count ? count.toLocaleString() : "");
  const total = (count) => el("td", { className: "total" }, count.toLocaleString());
  const head = [el("th", {}, ""), ...grid.hours.map((h) => el("th", { scope: "col" }, hourLabel(h)))];
  if (hasTimes) { if (showsNoTime) head.push(el("th", { scope: "col" }, "No Time")); head.push(el("th", { scope: "col" }, "Total")); }
  else head.push(el("th", { scope: "col" }, noun[0].toUpperCase() + noun.slice(1)));
  const rows = grid.days.map((d) => {
    const day = weekdays[d];
    const label = onSelectDay
      ? el("button", { type: "button", className: "link", title: `Filter to ${day}`, onclick: () => onSelectDay(day) }, day)
      : day;
    const cells = [el("th", { scope: "row" }, label), ...grid.hours.map((h, i) => cell(grid.counts[d][i], `${day} at ${hourLabel(h)}`))];
    if (hasTimes) { if (showsNoTime) cells.push(cell(grid.noTime[d], `${day}, no begin time`)); cells.push(total(grid.dayTotals[d])); }
    else cells.push(cell(grid.dayTotals[d], day));
    return el("tr", {}, cells);
  });
  if (hasTimes) {
    const foot = [el("th", { scope: "row" }, "Total"), ...grid.hourTotals.map(total)];
    if (showsNoTime) foot.push(total(grid.noTime.reduce((a, b) => a + b, 0)));
    foot.push(total(grid.total));
    rows.push(el("tr", { className: "grid-total" }, foot));
  }
  return el("div", { className: "table-wrap" }, el("table", { className: "time-grid", "aria-label": `${noun} by day and time` },
    el("thead", {}, el("tr", {}, head)), el("tbody", {}, rows)));
}

/// Observations (or evaluations) in the grid.
export const timeOfDayGrid = (observations, noun = "observations", onSelectDay = null) => dayTimeGrid(momentsOf(observations), noun, onSelectDay);
