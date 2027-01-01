// Who to ask for help: one of the district's admins (`district_contact`, 0065), or hello@teks.page when
// there isn't one to ask (the app's DistrictContact).

import { el } from "./ui.js";
import { supabase } from "./account.js";
import { firstLast } from "./names.js";

const ours = "hello@teks.page";

/// The ones already asked for, so a page drawn again doesn't ask again.
const known = new Map();

/// The district's contact { name, email }, or null.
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
/// `own`: the contact to show instead of asking for the district's.
export function contactLine(districtID, own = null) {
  const line = el("p", { className: "contact-line" });
  const show = (contact) => (contact
    ? line.replaceChildren(el("strong", {}, firstLast(contact.name)), " (your district's admin): ", link(contact.email),
      ". For a problem with Observation Hub itself: ", link(ours), ".")
    : line.replaceChildren("Write to us with any question: ", link(ours), "."));
  show(own);
  if (own) return line;
  districtContact(districtID).then((contact) => { if (contact) show(contact); });
  return line;
}

export const contactCard = (districtID) => el("section", { className: "card" }, el("h3", {}, "Who to Ask"), contactLine(districtID));
