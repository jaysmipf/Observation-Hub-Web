// The browser storage every page uses for its choices. The public sample keeps its own copy
// (keys start with "sample:"), so trying the sample never changes a signed-in person's filters
// or settings in the same browser.

const sample = typeof location !== "undefined"
  && (new URLSearchParams(location.search).has("sample") || location.pathname.startsWith("/sample"));
const key = (name) => (sample ? `sample:${name}` : name);

/// While viewing as someone (viewas.js): their pages start without the person's own choices, and
/// what's chosen meanwhile stays in memory, so nothing carries over afterward.
let temporary = null;
const personal = new Set(["observationHubObservationsScope", "observationHubEvaluationsScope", "observationHubThisWeekCampus",
  "observationHubThisWeekOnSchedule", "observationHubYou"]);
export function setTemporaryStorage(on) { temporary = on ? new Map() : null; }

export const storage = {
  getItem: (name) => (temporary?.has(name) ? temporary.get(name) : temporary && personal.has(name) ? null : localStorage.getItem(key(name))),
  setItem: (name, value) => { if (temporary) temporary.set(name, String(value)); else localStorage.setItem(key(name), value); },
};
