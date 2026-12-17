// District colors and the chart palette, matching the app (ThemeColors, ChartPalette). The
// first chart series follows the district's accent color; the rest are a fixed order checked
// for color-vision deficiency, with separate light and dark steps. Like the app, the district's
// district's colors (set by its admins) apply everywhere; without them, each browser chooses.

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

/// The palette after the district's accent: [light, dark] for each.
const others = [
  [0xeb6834, 0xd95926], // orange
  [0x1baf7a, 0x199e70], // aqua
  [0xeda100, 0xc98500], // yellow
  [0xe87ba4, 0xd55181], // magenta
  [0x008300, 0x008300], // green
  [0x6250d6, 0x9085e9], // violet
  [0xe34948, 0xe66767], // red
];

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
/// at 4.5:1 on every background it sits on (the page, cards, and the light-blue highlighted areas).
export function readableText(rgb, dark = isDark(), extraBackgrounds = []) {
  const backgrounds = [...(dark ? [0x000000, 0x1c1c1e, 0x1d3550] : [0xffffff, 0xf2f2f7, 0xdbe8f6]), ...extraBackgrounds];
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

/// The color seen when `rgb` is laid over `background` (default: white, or black in dark mode) at `alpha`.
export function tint(rgb, alpha, background = isDark() ? 0x000000 : 0xffffff) {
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
const ratingSteps = [[0xe34948, 0xe66767], [0xeda100, 0xc98500], [0x7fb3e0, 0x5e9bd0], [0x1071b6, 0x4a9ad8], [0x163e73, 0x8cb8e8]];
export const ratingColors = [];

/// The district's accent and primary (navy) colors for the current mode.
export const themeColors = { accent: "#2a6fcb", primary: "#243b5a", success: "#2e7d46" };

export function applyTheme() {
  const preset = currentPreset();
  const dark = isDark();
  themeColors.accent = hex(dark ? lighten(preset.accent, 0.25) : preset.accent);
  themeColors.primary = hex(dark ? lighten(preset.primary, 0.55) : preset.primary);
  themeColors.success = hex(dark ? lighten(preset.success, 0.4) : preset.success);
  palette.splice(0, palette.length, themeColors.accent, ...others.map(([light, darkColor]) => hex(dark ? darkColor : light)));
  ratingColors.splice(0, ratingColors.length, ...ratingSteps.map(([light, darkColor]) => hex(dark ? darkColor : light)));
  if (typeof document !== "undefined" && document.documentElement?.style) {
    document.documentElement.style.setProperty("--blue", themeColors.accent);
    // Text in the district's color, dark enough (or light enough) to read on every background.
    document.documentElement.style.setProperty("--blue-text", hex(readableText(parseInt(themeColors.accent.slice(1), 16), dark)));
    document.documentElement.style.setProperty("--navy", themeColors.primary);
    document.documentElement.style.setProperty("--green", themeColors.success);
  }
}

/// The color for the series at a position; past the eighth, gray (ChartPalette.color(at:)).
export function seriesColor(index) {
  return index < palette.length ? palette[index] : "#8e8e93";
}

applyTheme();
