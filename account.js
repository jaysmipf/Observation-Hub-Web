// Signing in to Observation Hub (Supabase) with a code emailed to a work address on the user
// list; there are no passwords. Signed in, the page shows the person's roles. The district's
// pages move here from iCloud in a later step; until then the sample is a link away.
//
// Only the project's publishable key is here: it's public by design, and the database's row
// level security decides what each signed-in person may read.

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
import { config } from "./config.js";
import { el } from "./ui.js";
import { watchIdle, hasBeenIdle, markActive, clearActivity } from "./idle.js";

const $ = (id) => document.getElementById(id);

export const supabase = createClient(config.supabaseURL, config.supabasePublishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

const roleTitles = {
  super_admin: "Super Admin",
  regional_user: "Regional User",
  district_admin: "District Admin",
  district_user: "District User",
  campus_user: "Campus User",
  observer: "Observer",
  instructional_coach: "Instructional Coach",
  teacher: "Teacher",
};
const roleOrder = Object.keys(roleTitles);

let pendingEmail = "";
let stopIdle = null;

/// Shows the sign-in page or, with a saved session, the account page.
export async function startAccount() {
  wireSignIn();
  // A remembered sign-in left unused past the limit is signed out at this visit.
  const { data } = await supabase.auth.getSession();
  if (data.session && hasBeenIdle(config.idleSignOutMinutes)) {
    await signOut("You were signed out after " + config.idleSignOutMinutes + " minutes without activity.");
    return;
  }
  supabase.auth.onAuthStateChange((event, session) => {
    // Supabase's own calls must finish before more are made, so the work waits a moment.
    setTimeout(() => {
      if (session) showAccount(session);
      else if (event === "SIGNED_OUT") showSignIn();
    }, 0);
  });
  if (data.session) showAccount(data.session);
  else showSignIn();
}

function showSignIn(reason) {
  stopIdle?.();
  stopIdle = null;
  $("account-page").hidden = true;
  $("signed-out").hidden = false;
  $("signed-out-reason").textContent = reason ?? "";
  $("signed-out-reason").hidden = !reason;
  showStep(pendingEmail ? "code" : "email");
}

function showStep(step) {
  $("email-form").hidden = step !== "email";
  $("code-form").hidden = step !== "code";
  (step === "email" ? $("sign-in-email") : $("sign-in-code"))?.focus();
}

function showError(message) {
  $("sign-in-error").textContent = message ?? "";
  $("sign-in-error").hidden = !message;
}

function wireSignIn() {
  $("email-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    await sendCode($("sign-in-email").value);
  });
  $("code-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    await verify($("sign-in-code").value);
  });
  $("sign-in-code").addEventListener("input", (event) => {
    if (event.target.value.replace(/\D/g, "").length === 6) verify(event.target.value);
  });
  $("resend").addEventListener("click", () => sendCode(pendingEmail));
  $("change-email").addEventListener("click", () => {
    pendingEmail = "";
    showError(null);
    showStep("email");
  });
  $("account-sign-out").addEventListener("click", () => signOut());
}

async function sendCode(address) {
  const email = address.trim().toLowerCase();
  if (!email.includes("@")) return;
  setWorking(true, "Sending…");
  showError(null);
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, emailRedirectTo: location.origin + "/" },
  });
  setWorking(false);
  if (error) return showError(message(error));
  pendingEmail = email;
  $("code-sent").textContent = `We sent a 6-digit code to ${email}. It expires in 10 minutes. Check your spam folder if it hasn't arrived.`;
  $("sign-in-code").value = "";
  showStep("code");
}

let verifying = false;
async function verify(code) {
  const token = code.replace(/\D/g, "");
  if (token.length !== 6 || verifying) return;
  verifying = true;
  setWorking(true, "Signing in…");
  showError(null);
  const { error } = await supabase.auth.verifyOtp({ email: pendingEmail, token, type: "email" });
  setWorking(false);
  verifying = false;
  if (error) {
    $("sign-in-code").value = "";
    return showError(message(error));
  }
  pendingEmail = "";
  markActive();
}

function setWorking(working, text = "") {
  $("sign-in-status").textContent = working ? text : "";
  for (const button of document.querySelectorAll("#signed-out button")) button.disabled = working;
}

/// A sign-in error in plain words (the user-list refusal comes from the database as written).
function message(error) {
  const text = error?.message ?? String(error);
  if (/expired|invalid/i.test(text)) return "That code didn't work. Check it, or send a new one.";
  if (/rate|seconds/i.test(text)) return "Codes can be sent once every 30 seconds. Wait a moment and try again.";
  if (/fetch|network/i.test(text)) return "Couldn't reach Observation Hub. Check your internet connection and try again.";
  return text;
}

async function signOut(reason) {
  clearActivity();
  await supabase.auth.signOut();
  showSignIn(reason);
}

let shownUser = null;
async function showAccount(session) {
  $("signed-out").hidden = true;
  $("account-page").hidden = false;
  $("account-address").textContent = session.user.email ?? "";
  if (!stopIdle) {
    markActive();
    stopIdle = watchIdle({
      minutes: config.idleSignOutMinutes,
      onTimeout: () => signOut(`You were signed out after ${config.idleSignOutMinutes} minutes without activity.`),
      onSignOut: () => signOut(),
    });
  }
  if (shownUser === session.user.id) return;
  shownUser = session.user.id;
  await loadRoles(session.user.id);
}

/// The person's name and roles (the database returns only their own).
async function loadRoles(userID) {
  const list = $("account-roles");
  list.replaceChildren(el("li", { className: "muted" }, "Loading your roles…"));
  const { data: people, error } = await supabase.from("people").select("id, name").eq("user_id", userID).limit(1);
  if (error) return list.replaceChildren(el("li", { className: "error" }, error.message));
  const person = people?.[0];
  $("account-name").textContent = person ? displayName(person.name) : "";
  if (!person) return list.replaceChildren(el("li", { className: "muted" }, "You aren't on the user list."));
  const { data: roles, error: rolesError } = await supabase.from("assignments")
    .select("id, role, esc_region, employee_id, districts(name), campuses(name)")
    .eq("person_id", person.id);
  if (rolesError) return list.replaceChildren(el("li", { className: "error" }, rolesError.message));
  if (!roles?.length) return list.replaceChildren(el("li", { className: "muted" }, "You don't have any roles yet. Ask your district's administrator."));
  roles.sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role) || place(a).localeCompare(place(b)));
  list.replaceChildren(...roles.map((role) =>
    el("li", {}, el("strong", {}, roleTitles[role.role] ?? role.role), el("span", { className: "muted" }, place(role)))));
}

/// "Sample ISD · Sample High School", "Region 7", "Every District".
function place(role) {
  if (role.role === "super_admin") return "Every District";
  if (role.esc_region) return `Region ${role.esc_region}`;
  const parts = [role.districts?.name ?? "District"];
  if (role.campuses?.name) parts.push(role.campuses.name);
  if (role.employee_id && role.role !== "teacher") parts.push(`Teacher ${role.employee_id}`);
  return parts.join(" · ");
}

/// "Smith, Jay" → "Jay Smith".
function displayName(name) {
  const [last, first] = name.split(",").map((part) => part.trim());
  return first ? `${first} ${last}` : name;
}
