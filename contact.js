// Who to ask for help (`district_contact`): the contact super admins entered (0066), else the district's
// longest-standing admin (0065), or hello@observationhub.app when there isn't one to ask (the app's DistrictContact).

import { el } from "./ui.js";
import { supabase } from "./account.js";
import { firstLast } from "./names.js";

const ours = "hello@observationhub.app";

/// The ones already asked for, so a page drawn again doesn't ask again.
const known = new Map();

/// Asks again next time: the contact was changed.
export const forgetContact = (districtID) => known.delete(districtID);

/// The district's contact { name, email, entered }, or null.
export async function districtContact(districtID) {
  if (!districtID) return null;
  if (known.has(districtID)) return known.get(districtID);
  try {
    const { data, error } = await supabase.rpc("district_contact", { p_district: districtID });
    if (!error) known.set(districtID, data?.[0] ?? null);
    return data?.[0] ?? null;
  } catch {
    return null;
  }
}

const link = (address) => el("a", { href: `mailto:${encodeURIComponent(address).replace("%40", "@")}?subject=Observation%20Hub` }, address);

/// "Pat Lee, pat@…": our own address until the district's contact arrives, and when there isn't one.
/// `own`: an admin's own, on pages they hand to others; shown unless a contact was entered.
export function contactLine(districtID, own = null) {
  const line = el("p", { className: "contact-line" });
  const show = (contact) => (contact
    ? line.replaceChildren(el("strong", {}, contact.entered ? contact.name : firstLast(contact.name)), ` (your district's ${contact.entered ? "contact" : "admin"}): `, link(contact.email),
      ". For a problem with Observation Hub itself: ", link(ours), ".")
    : line.replaceChildren("Write to us with any question: ", link(ours), "."));
  show(own);
  districtContact(districtID).then((contact) => { if (contact && (!own || contact.entered)) show(contact); });
  return line;
}

export const contactCard = (districtID) => el("section", { className: "card" }, el("h3", {}, "Who to Ask"), contactLine(districtID));

/// What's entered for a district, for its admins and super admins (`district_contact_setting`, 0066).
export async function contactSetting(supabase, districtID) {
  const { data, error } = await supabase.rpc("district_contact_setting", { p_district: districtID });
  if (error) throw error;
  return data?.[0] ?? {};
}

/// Who people are sent to now (the app's DistrictContactSetting.status, same words).
export function contactStatus(setting) {
  if (setting.email) {
    return `People see this contact wherever Help says who to ask.${setting.in_people ? ""
      : " Nobody on the district's People page has this email. That's fine for someone who doesn't use Observation Hub; otherwise, check that it's still right."}`;
  }
  return setting.automatic_email
    ? `Blank, so people see ${firstLast(setting.automatic_name)} (${setting.automatic_email}), the district's longest-standing admin.`
    : `Blank, and no district admin has an email yet, so people see ${ours}.`;
}
