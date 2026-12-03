// Plans and licenses, as in the app (App/Licensing): a district's license is signed text
// "OIL1.<details>.<signature>" that travels in its shared settings copies. The website comes
// with the Complete plan; it checks the signature with the public key, like the app.

import { config } from "./config.js";

export const plans = ["core", "plus", "complete"];
export const planTitles = { core: "Core", plus: "Plus", complete: "Complete" };
export const contactEmail = "hello@teks.page";
const graceDays = 30;

function bytes(base64) {
  const standard = base64.replace(/-/g, "+").replace(/_/g, "/");
  const padded = standard + "=".repeat((4 - (standard.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

let keyPromise = null;
function publicKey() {
  keyPromise ??= crypto.subtle.importKey("raw", bytes(config.licensePublicKey), { name: "Ed25519" }, false, ["verify"]);
  return keyPromise;
}

/// The license's details when its signature checks out, else null. Browsers without Ed25519 in
/// Web Crypto read the details unchecked (the website is view only, and the app checks them).
export async function verifyLicense(text) {
  const match = /OIL1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)/.exec(text ?? "");
  if (!match) return null;
  const payload = bytes(match[1]);
  try {
    const ok = await crypto.subtle.verify({ name: "Ed25519" }, await publicKey(), bytes(match[2]), payload);
    if (!ok) return null;
  } catch (error) {
    console.warn("This browser can't check license signatures; reading it unchecked.", error);
  }
  try {
    return JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return null;
  }
}

function day(string) {
  const [y, m, d] = (string ?? "").split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d) : null;
}

/// A district's status (the app's LicenseStatus): { state, plan, license, lastDay, graceEndsOn }.
/// state is "notRequired", "licensed", "grace", "expired", or "unlicensed".
export async function licenseStatus(text, districtID, now = new Date()) {
  if (!config.requiresLicense) return { state: "notRequired", plan: "complete" };
  const license = await verifyLicense(text);
  if (!license || license.districtID !== districtID) return { state: "unlicensed", plan: null };
  const lastDay = day(license.expires);
  if (!lastDay) return { state: "unlicensed", plan: null };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const graceEndsOn = new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() + graceDays);
  if (today <= lastDay) return { state: "licensed", plan: license.plan, license, lastDay };
  if (today <= graceEndsOn) return { state: "grace", plan: license.plan, license, lastDay, graceEndsOn };
  return { state: "expired", plan: null, license, lastDay };
}

/// All Districts gets what every included district has.
export function combinedStatus(statuses) {
  if (!statuses.length) return { state: "unlicensed", plan: null };
  return statuses.reduce((lowest, next) => {
    if (lowest.plan == null) return lowest;
    if (next.plan == null) return next;
    return plans.indexOf(next.plan) < plans.indexOf(lowest.plan) ? next : lowest;
  });
}

/// Whether the website's pages are open: the Complete plan, or no licensing.
export function allowsWebsite(status) {
  return !status || status.plan === "complete";
}
