// District colors and the chart palette, matching the app (ThemeColors, ChartPalette). The
// first chart series follows the district's accent color (or the standard blue when the accent is
// red, orange, or gold, the colors that mean down, late, or below 3); the rest are a fixed order
// kept clear of the status colors and checked for color-vision deficiency, with separate light
// and dark steps. Like the app, the district's colors (set by its admins) apply everywhere;
// without them, each browser chooses.

import { storage } from "./storage.js";

export const presets = [
  { name: "Standard Blue", primary: 0x243b5a, accent: 0x2a6fcb, success: 0x2e7d46 },
  { name: "Navy and Dark Green", primary: 0x063d63, accent: 0x1071b6, success: 0x163e21 },
  { name: "Navy and Red", primary: 0x001957, accent: 0xc8102e, success: 0x2e7d46 },
  { name: "Navy and Royal Blue", primary: 0x001957, accent: 0x0071ce, success: 0x2e7d46 },
  { name: "Maroon and Gold", primary: 0x500000, accent: 0x8a6d00, success: 0x2e7d46 },
  { name: "Black and Gold", primary: 0x1a1a1a, accent: 0x8a6d00, success: 0x2e7d46 },
  { name: "Charcoal and Tan", primary: 0x414042, accent: 0x7a6a3a, success: 0x2e7d46 },
  { name: "Slate and Blue", primary: 0x222a38, accent: 0x00529f, success: 0x2e7d46 },
  { name: "Teal and Blue", primary: 0x004b74, accent: 0x007a74, success: 0x2e7d46 },
  { name: "Forest Green", primary: 0x1e3d2b, accent: 0x2f7d4f, success: 0x2e7d46 },
  { name: "Purple", primary: 0x3b2462, accent: 0x6a45b0, success: 0x2e7d46 },
  { name: "Burnt Orange", primary: 0x4a2a12, accent: 0xbf5700, success: 0x2e7d46 },
  { name: "Black and Red", primary: 0x1f1f1f, accent: 0xc0262d, success: 0x2e7d46 },
];

/// The palette after the district's accent: [light, dark] for each. Bright like the score mix
/// charts. Every pair stays at least 15 apart (CIE ΔE) with protanopia, deuteranopia, and
/// tritanopia simulated, purple stays clear of the below-everyone violet, and each has 3:1
/// contrast with its card (the app's ChartPalette.others).
const others = [
  [0x0b8e76, 0x68eeda], // teal
  [0xe0306f, 0xee548c], // raspberry
  [0x991de7, 0xb93eee], // purple
  [0x179ce7, 0x91ceee], // sky
  [0x5e9a0c, 0xb0dc81], // lime (no brown: it read as dark and negative)
];

/// True when the accent's hue is red, orange, or gold (not a gray or tan): its charts use the
/// standard blue instead (the app's ThemeColors.accentLooksLikeStatus).
export function accentLooksLikeStatus(rgb) {
  const r = ((rgb >> 16) & 0xff) / 255, g = ((rgb >> 8) & 0xff) / 255, b = (rgb & 0xff) / 255;
  const high = Math.max(r, g, b), low = Math.min(r, g, b);
  if (high === 0 || (high - low) / high <= 0.3) return false;
  let hue;
  if (high === r) hue = 60 * ((g - b) / (high - low));
  else if (high === g) hue = 60 * ((b - r) / (high - low) + 2);
  else hue = 60 * ((r - g) / (high - low) + 4);
  if (hue < 0) hue += 360;
  return hue < 60 || hue >= 330;
}

const storageKey = "observationHubDistrictColors";

/// The district's own colors (`colors` in its settings, chosen by its admins in the app or on
/// District Settings), which win over this browser's choice, as in the app. Null when not set.
let districtColors = null;

export function currentPreset() {
  if (districtColors) {
    const match = presets.find((p) => p.primary === districtColors.primary && p.accent === districtColors.accent && p.success === districtColors.success);
    return { name: match?.name ?? "Custom", ...districtColors, fromDistrict: true };
  }
  const name = storage.getItem(storageKey);
  return presets.find((p) => p.name === name) ?? presets[0];
}

/// Follows the shown district's colors (null: this browser's choice). Redraws only on a change.
export function setDistrictColors(colors) {
  const next = colors && Number.isFinite(colors.primary) && Number.isFinite(colors.accent) && Number.isFinite(colors.success)
    ? { primary: colors.primary, accent: colors.accent, success: colors.success } : null;
  if (JSON.stringify(next) === JSON.stringify(districtColors)) return false;
  districtColors = next;
  applyTheme();
  return true;
}

export function setPreset(name) {
  storage.setItem(storageKey, name);
  applyTheme();
}

const hex = (rgb) => `#${rgb.toString(16).padStart(6, "0")}`;

/// Moves each channel toward white by `amount` (the app's dark-mode lightening).
function lighten(rgb, amount) {
  let result = 0;
  for (const shift of [16, 8, 0]) {
    const value = (rgb >> shift) & 0xff;
    result |= Math.round(value + (255 - value) * amount) << shift;
  }
  return result;
}

/// WCAG contrast between two colors (0xRRGGBB).
function contrast(a, b) {
  const luminance = (rgb) => {
    const [r, g, bl] = [16, 8, 0].map((shift) => {
      const c = ((rgb >> shift) & 0xff) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/// A color for text: the district's color, darkened (or, in dark mode, lightened) just enough to read
/// at 4.5:1 on every background it sits on (the page, cards, windows, and the
/// highlighted areas: the values in styles.css).
export function readableText(rgb, dark = isDark(), extraBackgrounds = []) {
  const backgrounds = [...(dark ? [0x131416, 0x1e1f22, 0x292b2f, 0x33353a, tint(lighten(currentPreset().accent, 0.25), 0.26, 0x1e1f22)] : [0xffffff, 0xf2f2f7, 0xdbe8f6]), ...extraBackgrounds];
  let color = rgb;
  for (let step = 0; step < 40 && backgrounds.some((bg) => contrast(color, bg) < 4.5); step += 1) {
    color = dark ? lighten(color, 0.08) : darken(color, 0.08);
  }
  return color;
}

/// Moves each channel toward black by `amount`.
function darken(rgb, amount) {
  let result = 0;
  for (const shift of [16, 8, 0]) result |= Math.round(((rgb >> shift) & 0xff) * (1 - amount)) << shift;
  return result;
}

export const readableHex = (rgb, extraBackgrounds = []) => hex(readableText(rgb, isDark(), extraBackgrounds));

/// The color seen when `rgb` is laid over `background` (default: white, or the dark page) at `alpha`.
export function tint(rgb, alpha, background = isDark() ? 0x131416 : 0xffffff) {
  let result = 0;
  for (const shift of [16, 8, 0]) {
    const base = (background >> shift) & 0xff;
    result |= Math.round(base + (((rgb >> shift) & 0xff) - base) * alpha) << shift;
  }
  return result;
}

const isDark = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;

/// The chart series colors in order; refilled when the colors or light/dark mode change, so
/// charts drawn after that use them.
export const palette = [];

/// Rating colors for score and rating mixes and bars, 1 to 5 (red, orange, light blue, blue,
/// navy), with the app's dark-mode steps; the same for every district.
const ratingSteps = [[0xe34948, 0xe66767], [0xeda100, 0xc98500], [0x5a9bd8, 0x6aa6dc], [0x1071b6, 0x4a9ad8], [0x163e73, 0x8cb8e8]];
export const ratingColors = [];

/// The district's accent and primary (navy) colors for the current mode.
export const themeColors = { accent: "#2a6fcb", primary: "#243b5a", success: "#2e7d46", chart: "#2a6fcb" };

export function applyTheme() {
  const preset = currentPreset();
  const dark = isDark();
  themeColors.accent = hex(dark ? lighten(preset.accent, 0.25) : preset.accent);
  themeColors.primary = hex(dark ? lighten(preset.primary, 0.55) : preset.primary);
  themeColors.success = hex(dark ? lighten(preset.success, 0.4) : preset.success);
  const chartAccent = accentLooksLikeStatus(preset.accent) ? presets[0].accent : preset.accent;
  themeColors.chart = hex(dark ? lighten(chartAccent, 0.25) : chartAccent);
  palette.splice(0, palette.length, themeColors.chart, ...others.map(([light, darkColor]) => hex(dark ? darkColor : light)));
  ratingColors.splice(0, ratingColors.length, ...ratingSteps.map(([light, darkColor]) => hex(dark ? darkColor : light)));
  if (typeof document !== "undefined" && document.documentElement?.style) {
    document.documentElement.style.setProperty("--blue", themeColors.accent);
    // Text in the district's color, dark enough (or light enough) to read on every background.
    document.documentElement.style.setProperty("--blue-text", hex(readableText(parseInt(themeColors.accent.slice(1), 16), dark)));
    document.documentElement.style.setProperty("--navy", themeColors.primary);
    document.documentElement.style.setProperty("--green", themeColors.success);
    document.documentElement.style.setProperty("--chart", themeColors.chart);
    // Filled buttons carry white text, so they use the district's own accent in both modes,
    // darkened if needed to 4.5:1 (the lighter dark-mode accent read at only about 3:1).
    let fill = preset.accent;
    for (let step = 0; step < 40 && contrast(fill, 0xffffff) < 4.5; step += 1) fill = darken(fill, 0.06);
    document.documentElement.style.setProperty("--button", hex(fill));
  }
}

/// The color for the series at a position; past the sixth, gray (ChartPalette.color(at:)).
export function seriesColor(index) {
  return index < palette.length ? palette[index] : "#8e8e93";
}

/// The light mode color for a dark mode chart color, for paper (which is always white); any other
/// color as it is.
export function paperColor(color) {
  if (Array.isArray(color)) return color.map(paperColor);
  const step = [...others, ...ratingSteps].find(([, dark]) => hex(dark) === color);
  if (step) return hex(step[0]);
  const preset = currentPreset();
  if (color === themeColors.chart) return hex(accentLooksLikeStatus(preset.accent) ? presets[0].accent : preset.accent);
  if (color === themeColors.success) return hex(preset.success);
  return color;
}

/// Observation categories and T-TESS domains keep one color on every chart, whatever order or
/// company they're in (ChartPalette.color(for:at:)); Not Set is gray; other names go by position.
/// Action step phases use `seriesColor`: the "Instructional Delivery" phase has a category's name.
export function colorFor(name, index) {
  if (name === "Not Set") return "#8e8e93";
  if (name === "Learning Environment") return palette[0];
  if (name === "Instructional Delivery" || name === "Instruction") return palette[1];
  if (/^Monitoring (&|and) Responding/.test(name) || name === "Planning") return palette[2];
  if (name === "All Dimensions") return palette[3];
  return seriesColor(index);
}

applyTheme();
