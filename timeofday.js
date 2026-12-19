// When observations happen, from their begin times (the app's TimeOfDay and TimeOfDayGrid):
// counts by hour, and a Monday–Friday by hour grid shaded by how many began then, each cell with
// its count written in it. Observations without a begin time are left out.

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

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

/// Counts by weekday (Monday–Friday) and hour; weekends left out.
export function timeGrid(observations) {
  const cells = new Map();
  for (const o of observations) {
    const hour = startHour(o);
    if (hour == null || !o.date) continue;
    const day = (o.date.getDay() + 6) % 7;
    if (day > 4) continue;
    const key = `${day}|${hour}`;
    cells.set(key, (cells.get(key) ?? 0) + 1);
  }
  const used = [...cells.keys()].map((k) => Number(k.split("|")[1]));
  if (!used.length) return { hours: [], counts: [] };
  const hours = [];
  for (let h = Math.min(...used); h <= Math.max(...used); h += 1) hours.push(h);
  return { hours, counts: weekdays.map((_, day) => hours.map((h) => cells.get(`${day}|${h}`) ?? 0)) };
}

/// The grid as a table: weekdays down the side, hours across, darker for more.
export function timeOfDayGrid(observations, noun = "observations") {
  const grid = timeGrid(observations);
  if (!grid.hours.length) return el("p", { className: "muted" }, `No ${noun} with a begin time in these dates.`);
  const most = Math.max(1, ...grid.counts.flat());
  return el("div", { className: "table-wrap" }, el("table", { className: "time-grid", "aria-label": `${noun} by weekday and hour` },
    el("thead", {}, el("tr", {}, el("th", {}, ""), grid.hours.map((h) => el("th", { scope: "col" }, hourLabel(h))), el("th", { scope: "col" }, "Total"))),
    el("tbody", {}, weekdays.map((day, d) => el("tr", {},
      el("th", { scope: "row" }, day),
      grid.hours.map((h, i) => {
        const count = grid.counts[d][i];
        const share = count / most;
        return el("td", {
          className: count ? "filled" : "empty",
          // Up to 60% of the accent, so the normal text color reads at 4.5:1 on every cell, in
          // light and dark mode (white text on mid-blue cells didn't).
          style: count ? `--share:${(10 + 50 * share).toFixed(0)}%` : null,
          title: `${day} at ${hourLabel(h)}: ${count} ${noun}`,
        }, count ? count.toLocaleString() : "");
      }),
      el("td", { className: "total" }, grid.counts[d].reduce((a, b) => a + b, 0).toLocaleString()))))));
}
