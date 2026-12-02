// The browser storage every page uses for its choices. The public sample keeps its own copy
// (keys start with "sample:"), so trying the sample never changes a signed-in person's filters
// or settings in the same browser.

const sample = typeof location !== "undefined"
  && (new URLSearchParams(location.search).has("sample") || location.pathname.startsWith("/sample"));
const key = (name) => (sample ? `sample:${name}` : name);

export const storage = {
  getItem: (name) => localStorage.getItem(key(name)),
  setItem: (name, value) => localStorage.setItem(key(name), value),
};
