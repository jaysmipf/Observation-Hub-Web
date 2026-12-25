// TEA's campus directory (`campusdirectory.json`: each campus's grades, kind, and status), and a
// campus's Grade Band by its grades, for who a user list's campus groups cover.

import { gradeBand } from "./metrics.js";

let directory = null;

/// The directory, read once. Next to this script (with its version, so a new directory isn't read
/// from the browser's cache).
export async function campusDirectory() {
  if (directory) return directory;
  const response = await fetch(new URL(`./campusdirectory.json${new URL(import.meta.url).search}`, import.meta.url));
  if (!response.ok) throw new Error(`the campus directory (${response.status})`);
  directory = await response.json();
  return directory;
}

/// "EE-05" → [-2, 5]; null when it can't be read (the app's GradeSpan).
function gradeSpan(text) {
  const parts = String(text ?? "").split("-").map((part) => part.trim().split(" "));
  const grade = (value) => ({ EE: -2, PK: -1, KG: 0 }[value] ?? (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 12 ? Number(value) : null));
  const low = grade(parts[0]?.[0]), high = grade(parts.at(-1)?.at(-1));
  return low == null || high == null || low > high ? null : [low, high];
}

/// The band a campus's grades make, or null when they span levels.
function bandOfGrades(text) {
  const span = gradeSpan(text);
  if (!span) return null;
  const [low, high] = span;
  if (low >= 9) return "High School";
  if (low >= 5 && high <= 9 && high >= 7) return "Middle School";
  if (high <= 6) return low >= 3 ? "Intermediate School" : "Elementary School";
  return null;
}

/// A campus's Grade Band as the app has it (GradeBand and TexasCampus.gradeBand): the one chosen in
/// Data Quality, else the one its TEA grades make, else the one its name suggests.
export function campusBand(campus, settings, dir) {
  const chosen = settings?.gradeBands?.[campus.name.toLowerCase()];
  if (chosen) return chosen;
  const byName = gradeBand(campus.name, { gradeBands: {} });
  const band = bandOfGrades((dir?.campuses?.[campus.tea_number] ?? "").split("|")[0]);
  if (!band) return byName;
  if (band === "Middle School" && byName === "Junior High School") return byName;
  if (["Elementary School", "Intermediate School"].includes(band) && ["Elementary School", "Intermediate School"].includes(byName)) return byName;
  return band;
}
