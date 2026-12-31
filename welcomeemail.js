// The message an admin sends someone who can sign in but hasn't yet, from their own email program
// (Observation Hub emails only sign-in codes). The app's WelcomeEmail; keep the two the same.
// It mentions only the website until the app is released.

import { firstLast, displayName } from "./names.js";

/// "Lane, Morgan" → "Morgan"; "Morgan Lane" → "Morgan"; "" for an employee ID standing in for a name.
function firstName(written) {
  if (!/\p{L}/u.test(written)) return "";
  const name = displayName(written);
  const comma = name.indexOf(",");
  return comma >= 0 ? name.slice(comma + 1).trim() : name.trim().split(" ")[0];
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
  const signature = firstLast(sender ?? "").trim();
  return [
    "Subject: You're set up in Observation Hub", "",
    first ? `Hi ${first},` : "Hi,", "",
    `You now have access to Observation Hub, ${purpose}`, "",
    "To sign in:",
    "1. Go to https://hub.r6tsl.org",
    `2. Enter this email address: ${email}`,
    "3. Type in the 6-digit code we email you. There's no password.", "",
    "The code comes from hello@teks.page and lasts 10 minutes. If you don't see it, check your junk folder.", "",
    `Try this first: ${start}`, "",
    "Can't get in? Reply to me.",
    ...(signature ? ["", signature] : []),
  ].join("\n");
}
