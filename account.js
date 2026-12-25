// Signing in to Observation Hub (Supabase) with a code emailed to a work address on the user
// list; there are no passwords. Once signed in, app.js shows the pages for the person's roles.
//
// Only the project's publishable key is here: it's public by design, and the database's row
// level security decides what each signed-in person may read.

import { config } from "./config.js";
import { el } from "./ui.js";
import { watchIdle, hasBeenIdle, markActive, clearActivity } from "./idle.js";

const $ = (id) => document.getElementById(id);

// A sign-in that just arrived in the address (back from Google or Apple, or an emailed link), read
// before the Supabase library removes it: it's brand new, never one left unused.
const arrivedSignedIn = /(^|[#&?])(access_token|code)=/.test(`${location.hash}&${location.search}`);

// The Supabase library is served from this site (vendor/supabase-js-…umd.js, loaded by index.html
// before the modules), not a CDN.
const { createClient } = globalThis.supabase;

export const supabase = createClient(config.supabaseURL, config.supabasePublishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const roleTitles = {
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
/// app.js's handlers: called with { session, name, personID, assignments } once signed in, and at sign-out.
let handlers = {};

/// Shows the sign-in page or, with a saved session, hands over to the pages.
export async function startAccount({ onSignedIn, onSignedOut } = {}) {
  handlers = { onSignedIn, onSignedOut };
  wireSignIn();
  // A remembered sign-in left unused past the limit is signed out at this visit. One that just
  // arrived isn't checked: an old "last used" time from an earlier visit would sign it straight out.
  const { data } = await supabase.auth.getSession();
  if (data.session && arrivedSignedIn) markActive();
  // Nobody is signed in here, so a "last used" time left from an earlier sign-in means nothing.
  if (!data.session) clearActivity();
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
  else {
    showSignIn();
    const refused = returnedError();
    if (refused) showError(refused);
  }
}

function showSignIn(reason) {
  stopIdle?.();
  stopIdle = null;
  shownUser = null;
  $("signed-in").hidden = true;
  $("signed-out").hidden = false;
  $("signed-out-reason").textContent = reason ?? "";
  $("signed-out-reason").hidden = !reason;
  showStep(pendingEmail ? "code" : "email");
}

function showStep(step) {
  // While a code is being entered, only the code form shows.
  $("provider-sign-in").hidden = step !== "email";
  document.querySelector(".sign-in-or").hidden = step !== "email";
  $("email-form").hidden = step !== "email";
  $("code-form").hidden = step !== "code";
  (step === "email" ? $("sign-in-email") : $("sign-in-code"))?.focus();
}

function showError(message) {
  $("sign-in-error").textContent = message ?? "";
  $("sign-in-error").hidden = !message;
}

/// Where Google and Apple send people back to (this page).
const returnURL = () => `${location.origin}${location.pathname}`;

/// Continue with Google / Sign in with Apple: the provider's page, then back here signed in.
async function signInWith(provider) {
  showError(null);
  // The trip to Google or Apple and back counts as being here.
  markActive();
  const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: returnURL() } });
  if (error) showError(message(error));
}

/// Adds Google or Apple to the signed-in person, so it signs them in from now on.
export async function linkProvider(provider) {
  const { error } = await supabase.auth.linkIdentity({ provider, options: { redirectTo: returnURL() } });
  return error ? message(error) : null;
}

/// The ways the signed-in person can sign in (email, google, apple).
export async function signInMethods() {
  const { data } = await supabase.auth.getUserIdentities();
  return data?.identities ?? [];
}

/// The email the person's codes go to.
export async function signedInEmail() {
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.email ?? null;
}

export async function unlinkProvider(identity) {
  const { error } = await supabase.auth.unlinkIdentity(identity);
  return error ? message(error) : null;
}

/// A refusal coming back from Google or Apple (someone not on the user list) arrives in the address.
function returnedError() {
  const params = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
  const description = params.get("error_description");
  if (!description) return null;
  history.replaceState(null, "", returnURL());
  return message({ message: description.replaceAll("+", " ") });
}

function wireSignIn() {
  $("sign-in-google").addEventListener("click", () => signInWith("google"));
  $("sign-in-apple").hidden = !config.appleWebSignIn;
  $("sign-in-apple").addEventListener("click", () => signInWith("apple"));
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
  if (/user list/i.test(text)) return `${text} If you used Google or Apple with a personal email, sign in with your work email code instead, then add Google or Apple in Settings.`;
  if (/manual linking/i.test(text)) return "Adding sign-in methods isn't turned on for Observation Hub yet.";
  return text;
}

/// Signs out, clears this browser's copy of the data (app.js), and shows the sign-in page.
/// Delete Account (0047 `delete_my_account`): the person's roles and sign-in go; what they observed
/// or wrote stays with the district, and so does their name on its list. Then signs out here, which
/// clears this browser's copy. Returns an error message, or null.
export async function deleteAccount() {
  const { error } = await supabase.rpc("delete_my_account");
  if (error) return error.message;
  clearActivity();
  await supabase.auth.signOut({ scope: "local" });
  await handlers.onSignedOut?.();
  showSignIn("Your account is deleted. To use Observation Hub again, ask your district's administrator to give you a role.");
  return null;
}

export async function signOut(reason) {
  clearActivity();
  await supabase.auth.signOut();
  await handlers.onSignedOut?.();
  showSignIn(reason);
}

let shownUser = null;
async function showAccount(session) {
  $("signed-out").hidden = true;
  if (!stopIdle) {
    markActive();
    stopIdle = watchIdle({
      minutes: config.idleSignOutMinutes,
      onTimeout: () => signOut(`For privacy, you were signed out after ${config.idleSignOutMinutes} minutes without use. Sign in again to continue.`),
      onSignOut: () => signOut(),
    });
  }
  if (shownUser === session.user.id) return;
  shownUser = session.user.id;
  const { name, rawName, personID, assignments, error } = await loadRoles(session.user.id);
  if (error) {
    showSignIn(`Couldn't load your roles: ${error}`);
    return;
  }
  handlers.onSignedIn?.({ session, name, rawName, personID, assignments });
}

/// Reads the signed-in person's roles again (each update), so changes on People take effect
/// without signing out.
export async function reloadRoles() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  const { assignments, error } = await loadRoles(data.session.user.id);
  return error ? null : assignments;
}

/// The person's name and roles (the database returns only their own).
async function loadRoles(userID) {
  const { data: people, error } = await supabase.from("people").select("id, name").eq("user_id", userID).limit(1);
  if (error) return { error: error.message };
  const person = people?.[0];
  if (!person) return { name: "", personID: null, assignments: [] };
  const { data: assignments, error: rolesError } = await supabase.from("assignments")
    .select("id, role, district_id, campus_id, esc_region, employee_id, all_observer_profiles, leader_board_numbers, teacher_data, leader_board, teacher_growth, observer_calibration, districts(name, tea_number, esc_region), campuses(name)")
    .eq("person_id", person.id);
  if (rolesError) return { error: rolesError.message };
  return { name: displayName(person.name), rawName: person.name, personID: person.id, assignments: assignments ?? [] };
}

/// "Sample ISD · Sample High School", "Region 7", "All Regions", "Every District".
export function place(role) {
  if (role.role === "super_admin") return "Every District";
  if (role.esc_region) return `Region ${role.esc_region}`;
  if (role.role === "regional_user" && !role.district_id) return "All Regions";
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
