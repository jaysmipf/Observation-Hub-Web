// Messages an admin copies and sends from their own email program (Observation Hub emails only
// sign-in codes): a welcome for someone who hasn't signed in, the steps for an observer's first
// observation, and a note for the district's IT staff. The app's WelcomeEmail; keep the two the same
// (the app's WebsiteEmailTests). They mention only the website until the app is released.

import { firstLast, displayName } from "./names.js";

/// "Lane, Morgan" → "Morgan"; "Morgan Lane" → "Morgan"; "" for an employee ID standing in for a name.
function firstName(written) {
  if (!/\p{L}/u.test(written)) return "";
  const name = displayName(written);
  const comma = name.indexOf(",");
  return comma >= 0 ? name.slice(comma + 1).trim() : name.trim().split(" ")[0];
}

/// A blank line and the sender's name, when it's known.
function signature(sender) {
  const name = firstLast(sender ?? "").trim();
  return name ? ["", name] : [];
}

/// `roles`: the person's roles here ("observer", …); `sender`: the signed-in admin's name;
/// `enters`: observations are entered here, not only uploaded; `cycles`: the district uses feedback cycles.
export function welcomeEmail({ name, email, roles, sender, enters = true, cycles = true }) {
  const first = firstName(name);
  const only = (role) => roles.length > 0 && roles.every((r) => r === role);
  const purpose = only("teacher")
    ? "where you'll find your classroom observations once they're released."
    : enters
      ? (cycles ? "where we record classroom observations and follow up with teachers." : "where we record classroom observations.")
      : (cycles ? "where you can see our classroom observations and how we follow up with teachers." : "where you can see our classroom observations.");
  const start = only("teacher") ? "open Observations. Yours are listed there after they're released."
    : only("observer") ? `open Observations. The ones you do are listed there${enters ? "" : " after they're uploaded"}.`
    : only("regional_user") ? "open At a Glance to see how observations are going."
    : "open Observations and find a teacher you know.";
  return [
    "Subject: You're set up in Observation Hub", "",
    first ? `Hi ${first},` : "Hi,", "",
    `You now have access to Observation Hub, ${purpose}`, "",
    "To sign in:",
    "1. Go to https://observationhub.app",
    `2. Enter this email address: ${email}`,
    "3. Type in the 6-digit code we email you. There's no password.", "",
    "The code comes from hello@observationhub.app and lasts 10 minutes. If you don't see it, check your junk folder.", "",
    `Try this first: ${start}`, "",
    "Can't get in? Reply to me.",
    ...signature(sender),
  ].join("\n");
}

/// For an observer who has signed in but hasn't submitted an observation, where they're entered here.
/// `makesCycles`: feedback cycles are made from observations.
export function firstObservationEmail({ name, sender, makesCycles = true }) {
  const first = firstName(name);
  return [
    "Subject: Your first observation in Observation Hub", "",
    first ? `Hi ${first},` : "Hi,", "",
    "You're ready to enter your first observation. Here's how:", "",
    "1. Go to https://observationhub.app and open Observations.",
    "2. Choose New Observation, then pick the teacher.",
    "3. Answer every look-for: 1 to 4, or N/A. It saves as you go, so you can stop and come back.",
    "4. Choose a next action step if there is one, and write the praise and area of growth.",
    "5. Choose Submit. The observation counts now, but the teacher can't see it yet.",
    "6. Choose Release to Teacher when it's ready to share. After that, it can't be changed.", "",
    "You're offered Release to Teacher right after you submit. To do it later, open the observation again: the button is at the top.", "",
    "Good to know:",
    "- Teachers never see your Observation Notes.",
    "- Leave students' names out of everything you write.",
    ...(makesCycles ? ["- If you give an action step, Feedback Cycles keeps track of your feedback and next visit."] : []),
    "", "Stuck? Reply to me.",
    ...signature(sender),
  ].join("\n");
}

/// Asks the district's IT staff to let sign-in codes through, and the addresses the website needs.
export const noteForIT = ({ sender }) => [
  "Subject: Please allow email from hello@observationhub.app", "",
  "Hi,", "",
  "We use Observation Hub for classroom observations. To sign in, each person gets a 6-digit code by email. Codes last 10 minutes, so these emails need to arrive right away.", "",
  "Please:",
  "1. Allow email from hello@observationhub.app, so it isn't held, delayed, or sent to junk.",
  "2. If our network blocks them, allow these two sites: observationhub.app (the website) and isjohcfvjgxvcacdvswk.supabase.co (where its data is kept).", "",
  "The emails are sent through Google Workspace, and observationhub.app has SPF and DKIM records. Sign-in codes are the only email Observation Hub sends.", "",
  "For technical questions, write to hello@observationhub.app.",
  ...signature(sender),
].join("\n");
