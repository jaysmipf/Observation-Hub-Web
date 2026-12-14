// Names as the app shows them (NameStyle in the app): names typed in all capitals or all
// lowercase are capitalized one part at a time ("THOMPSON, Harry" → "Thompson, Harry"), and the
// admin's Name Corrections win over that.

let corrections = {};

/// Name Corrections from the shared settings, keyed by the original "Last, First" in lowercase.
export function setNameCorrections(map) {
  corrections = map ?? {};
}

/// "Last, First" exactly as imported.
export function rawName(last, first) {
  if (last && first) return `${last}, ${first}`;
  return last || first || "Unknown";
}

export function displayName(name) {
  const trimmed = (name ?? "").trim();
  if (trimmed === "Unknown") return trimmed;
  const corrected = corrections[trimmed.toLowerCase()];
  if (corrected) return corrected;
  return trimmed.split(",").map((part) => {
    part = part.trim();
    const letters = part.replace(/[^\p{L}]/gu, "");
    const oneCase = letters.length > 0 && (letters === letters.toUpperCase() || letters === letters.toLowerCase());
    return oneCase ? capitalized(part) : part;
  }).join(", ");
}

/// Who an observation counts for on the Leader Board (the app's LeadershipBoard): a leader who
/// is a person (`personID`) gets every observation they own, however it's spelled, and never
/// one someone else owns under their name; other observations count by observer name.
export function leaderMatcher(leaders = []) {
  const key = (name) => displayName(name).trim().toLowerCase();
  const byPerson = new Map(leaders.filter((l) => l.personID).map((l) => [String(l.personID).toLowerCase(), l.name]));
  const personNames = new Set(leaders.filter((l) => l.personID).map((l) => key(l.name)));
  return (o) => {
    const owner = o.ownerID ? String(o.ownerID).toLowerCase() : null;
    if (!owner) return o.observer;
    if (byPerson.has(owner)) return byPerson.get(owner);
    return personNames.has(key(o.observer)) ? `\u0001${o.observer}` : o.observer;
  };
}

/// "Last, First" → "First Last", for cards.
export function firstLast(name) {
  const shown = displayName(name);
  const [last, first] = shown.split(/,(.*)/s).map((part) => part?.trim());
  return first ? `${first} ${last}` : shown;
}

const suffixes = { jr: "Jr.", "jr.": "Jr.", sr: "Sr.", "sr.": "Sr.", ii: "II", iii: "III", iv: "IV" };

function capitalized(name) {
  return name.split(" ").map((word) => {
    const comma = word.endsWith(",");
    const core = comma ? word.slice(0, -1) : word;
    const fixed = suffixes[core.toLowerCase()] ?? core.split("-").map(capitalizedPart).join("-");
    return fixed + (comma ? "," : "");
  }).join(" ");
}

function capitalizedPart(part) {
  const lower = part.toLowerCase();
  if (!lower) return part;
  let result = lower[0].toUpperCase() + lower.slice(1);
  if (lower.startsWith("mc") && lower.length > 2) result = "Mc" + lower[2].toUpperCase() + lower.slice(3);
  if (result.length > 2 && (result[1] === "'" || result[1] === "’")) {
    result = result.slice(0, 2) + result[2].toUpperCase() + result.slice(3);
  }
  return result;
}
