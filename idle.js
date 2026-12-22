// Signs a person out after a stretch with no clicks, typing, scrolling, or touches, so a shared
// or school computer left open doesn't keep showing the district's data. Activity in any of the
// site's tabs counts (the time is kept in localStorage); a "Still There?" warning comes a minute
// before. Sleeping computers and background tabs are caught up when the page is seen again.

import { el } from "./ui.js";

/// The signed-in clock; the public sample keeps its own (passed as `key`).
const signInKey = "observationHubLastActive";
const warningSeconds = 60;
const activityEvents = ["pointerdown", "keydown", "wheel", "touchstart", "scroll", "mousemove"];

/// When the site was last used, in any tab; null when nobody is signed in.
function lastActive(key = signInKey) {
  const value = Number(localStorage.getItem(key));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/// Whether a remembered sign-in has gone unused longer than the limit (the browser was closed
/// or the computer left on, and the session was never signed out).
export function hasBeenIdle(minutes, key = signInKey) {
  const last = lastActive(key);
  return last != null && Date.now() - last >= minutes * 60_000;
}

/// Starts the clock fresh, for a sign-in someone just made.
export function markActive(key = signInKey) {
  localStorage.setItem(key, String(Date.now()));
}

/// Forgets the clock at sign-out, so the next sign-in starts fresh.
export function clearActivity(key = signInKey) {
  localStorage.removeItem(key);
}

/// Watches for inactivity and calls `onTimeout` once the limit passes; the warning's Sign Out
/// button calls `onSignOut`. Returns a function that stops watching. The sample passes its own
/// `key`, button names, and warning text (`warning(countdown)` returns the text's parts).
export function watchIdle({
  minutes, onTimeout, onSignOut = onTimeout, key = signInKey,
  leaveLabel = "Sign Out", stayLabel = "Stay Signed In",
  warning = (countdown) => ["For privacy, you'll be signed out in ", countdown, ` because this page hasn't been used for ${minutes} minutes.`],
}) {
  const limit = minutes * 60_000;
  let lastWrite = 0;
  let dialog = null;
  let countdown = null;
  let stopped = false;

  const record = () => {
    const now = Date.now();
    // Writing on every mouse move would be wasteful; every few seconds is plenty.
    if (now - lastWrite < 5_000) return;
    lastWrite = now;
    localStorage.setItem(key, String(now));
  };

  const closeWarning = () => {
    if (!dialog) return;
    dialog.close();
    dialog.remove();
    dialog = null;
    countdown = null;
  };

  const showWarning = (secondsLeft) => {
    if (!dialog) {
      countdown = el("strong", {});
      const stay = () => { lastWrite = 0; record(); closeWarning(); };
      dialog = el("dialog", { className: "welcome", "aria-labelledby": "idle-title", "aria-describedby": "idle-text" },
        el("h2", { id: "idle-title" }, "Still There?"),
        el("p", { id: "idle-text" }, ...warning(countdown)),
        el("div", { className: "dialog-buttons" },
          el("button", { type: "button", className: "secondary", onClick: () => { stop(); onSignOut(); } }, leaveLabel),
          el("button", { type: "button", onClick: stay }, stayLabel)));
      // Escape keeps the person signed in (or the sample open), like the stay button.
      dialog.addEventListener("cancel", (event) => { event.preventDefault(); stay(); });
      document.body.append(dialog);
      dialog.showModal();
    }
    const left = Math.max(0, secondsLeft);
    countdown.textContent = `0:${String(left).padStart(2, "0")}`;
  };

  const check = () => {
    if (stopped) return;
    const last = lastActive(key) ?? Date.now();
    const idle = Date.now() - last;
    if (idle >= limit) {
      stop();
      onTimeout();
    } else if (idle >= limit - warningSeconds * 1000) {
      showWarning(Math.ceil((limit - idle) / 1000));
    } else {
      // Used again here or in another tab.
      closeWarning();
    }
  };

  const onVisible = () => { if (document.visibilityState === "visible") check(); };

  function stop() {
    stopped = true;
    clearInterval(timer);
    for (const name of activityEvents) window.removeEventListener(name, onActivity, { capture: true });
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("storage", onStorage);
    closeWarning();
  }

  // While the warning shows, only its buttons (or Escape) keep the person signed in, so a
  // nudged mouse doesn't quietly cancel it.
  function onActivity() { if (!dialog) record(); }
  function onStorage(event) { if (event.key === key) check(); }

  for (const name of activityEvents) window.addEventListener(name, onActivity, { capture: true, passive: true });
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("storage", onStorage);
  lastWrite = 0;
  record();
  const timer = setInterval(check, 1_000);
  return stop;
}
