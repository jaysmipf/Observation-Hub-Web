// Getting things out of the website, like the app's export buttons: Export PDF (the browser's
// print window), CSV on table cards, and Copy as Image on table and chart cards. Everything is
// made in the browser and saved to this computer or its clipboard; nothing is sent anywhere.

import { el, drawWithNumbers } from "./ui.js";
import { icon } from "./icons.js";

// MARK: Files

/// A name that's safe for a file on Windows and Mac ("Look-Fors – Score Mix").
export function fileName(...parts) {
  const unique = [...new Set(parts.filter(Boolean).map((p) => String(p).trim()))];
  return unique.join(" – ").replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").slice(0, 120) || "Observation Hub";
}

function download(blob, name) {
  const link = el("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// MARK: CSV

/// Saves rows (each an array of text) as a CSV file. The byte order mark makes Excel read
/// accents and dashes ("2025–26", "José") correctly.
export function downloadCSV(name, rows) {
  // Text a spreadsheet would run as a formula (a name or note starting with =, +, -, or @) gets a
  // leading apostrophe so it opens as text; numbers such as -0.25 stay numbers.
  const quote = (value) => {
    let text = value == null ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text) && !/^[+-]?\d[\d,]*(\.\d+)?%?( pts)?$/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const csv = rows.map((row) => row.map(quote).join(",")).join("\r\n");
  download(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }), name.endsWith(".csv") ? name : `${name}.csv`);
}

/// A cell's text as it reads on screen: words only screen readers hear are left out, and the
/// "–" shown for no value is an empty cell.
export function cellText(cell) {
  if (cell == null || cell === false) return "";
  let text;
  if (cell instanceof Node) {
    const copy = cell.cloneNode(true);
    if (copy.querySelectorAll) for (const hidden of copy.querySelectorAll(".visually-hidden, .info, button.sort-indicator")) hidden.remove();
    text = copy.textContent;
  } else {
    text = String(cell);
  }
  text = text.replace(/\s+/g, " ").trim();
  return text === "–" ? "" : text;
}

/// A table's rows for CSV: every row, even those behind Show All, when the table says how
/// (`exportRows`, set by ui.table); otherwise the rows on the page.
export function tableRows(table) {
  if (typeof table.exportRows === "function") return table.exportRows();
  return [...table.querySelectorAll("tr")].map((row) => [...row.children].flatMap((cell) => {
    const text = cellText(cell);
    return [text, ...Array(Math.max((cell.colSpan || 1) - 1, 0)).fill("")];
  }));
}

// MARK: Copy as Image

const font = (size, weight = 400) => `${weight} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
const isClear = (color) => !color || color === "transparent" || /rgba\([^)]*,\s*0\)$/.test(color);
const isShown = (node) => node.getClientRects().length > 0;

/// Draws a card (its title, then its charts and tables, in order) as a PNG, like the app's Copy
/// as Image. Charts are copied from their canvas; tables are drawn cell by cell with the colors
/// they have on screen (stripes, heatmap tints, totals in bold).
export function cardImage(node, title) {
  const styles = getComputedStyle(document.documentElement);
  const color = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
  const background = color("--card", "#ffffff");
  const text = color("--text", "#1d1d1f");
  const muted = color("--muted", "#6e6e73");
  const line = color("--line", "#e5e5ea");
  const padding = 16;
  const scale = 2;

  const measure = document.createElement("canvas").getContext("2d");
  const parts = [...node.querySelectorAll("canvas, table")]
    .filter((part) => isShown(part) && !part.parentElement.closest("table"));
  const baseWidth = Math.min(Math.max(node.clientWidth || 640, 480), 1400);
  let width = baseWidth;

  // Tables: each cell's text and look, and each column's width.
  const layouts = parts.map((part) => {
    if (part.tagName === "CANVAS") return { part };
    // A long table (the Data Table) is cut to its first rows, with the total kept, so the
    // picture stays a size email and slides can take; Export CSV has every row.
    let trs = [...part.querySelectorAll("tr")].filter(isShown);
    const limit = 120;
    let leftOut = 0;
    if (trs.length > limit + 2) {
      const heads = trs.filter((tr) => tr.closest("thead"));
      const feet = trs.filter((tr) => tr.closest("tfoot") || tr.classList.contains("total"));
      const body = trs.filter((tr) => !heads.includes(tr) && !feet.includes(tr));
      leftOut = Math.max(body.length - limit, 0);
      trs = [...heads, ...body.slice(0, limit), ...feet];
    }
    const rows = trs.map((row) => {
      const rowStyle = getComputedStyle(row);
      return [...row.children].filter(isShown).map((cell) => {
        const style = getComputedStyle(cell);
        const heading = cell.tagName === "TH";
        const weight = Number(style.fontWeight) >= 600 || heading ? 600 : 400;
        return {
          text: cellText(cell) || (cell.textContent.trim() === "–" ? "–" : ""),
          span: cell.colSpan || 1,
          numeric: cell.classList.contains("number") || style.textAlign === "right",
          weight,
          head: !!cell.closest("thead"),
          color: cell.closest("thead") ? muted : style.color || text,
          fill: !isClear(style.backgroundColor) ? style.backgroundColor : !isClear(rowStyle.backgroundColor) ? rowStyle.backgroundColor : null,
        };
      });
    });
    const columns = [];
    for (const row of rows) {
      let index = 0;
      for (const cell of row) {
        measure.font = font(13, cell.weight);
        if (cell.span === 1) columns[index] = Math.max(columns[index] ?? 0, Math.ceil(measure.measureText(cell.text).width) + 20);
        index += cell.span;
      }
    }
    for (let i = 0; i < columns.length; i += 1) columns[i] = Math.min(columns[i] ?? 40, 360);
    const tableWidth = columns.reduce((a, b) => a + b, 0);
    width = Math.max(width, Math.min(tableWidth + padding * 2, 2400));
    return { part, rows, columns, tableWidth, leftOut };
  });

  const contentWidth = width - padding * 2;
  const rowHeight = 28;
  const titleHeight = title ? 32 : 0;
  const heights = layouts.map((layout) => {
    if (layout.part.tagName === "CANVAS") {
      const w = layout.part.clientWidth || layout.part.width, h = layout.part.clientHeight || layout.part.height;
      layout.drawWidth = Math.min(w, contentWidth);
      layout.drawHeight = h * (layout.drawWidth / w);
      return layout.drawHeight;
    }
    return layout.rows.length * rowHeight + (layout.leftOut ? 24 : 0);
  });
  const height = padding * 2 + titleHeight + heights.reduce((a, b) => a + b, 0) + Math.max(layouts.length - 1, 0) * 16;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "middle";

  let y = padding;
  if (title) {
    ctx.fillStyle = text;
    ctx.font = font(17, 600);
    ctx.fillText(title, padding, y + 11);
    y += titleHeight;
  }
  layouts.forEach((layout, index) => {
    if (index > 0) y += 16;
    if (layout.part.tagName === "CANVAS") {
      ctx.drawImage(layout.part, padding, y, layout.drawWidth, layout.drawHeight);
      y += layout.drawHeight;
      return;
    }
    // Columns share any room left over, so a narrow table fills the card like it does on screen.
    const extra = layout.tableWidth < contentWidth ? (contentWidth - layout.tableWidth) / Math.max(layout.columns.length, 1) : 0;
    const columns = layout.columns.map((w) => w + extra);
    for (const row of layout.rows) {
      let x = padding;
      let column = 0;
      for (const cell of row) {
        const cellWidth = columns.slice(column, column + cell.span).reduce((a, b) => a + b, 0);
        if (cell.fill) {
          ctx.fillStyle = cell.fill;
          ctx.fillRect(x, y, cellWidth, rowHeight);
        }
        ctx.fillStyle = cell.color;
        ctx.font = font(13, cell.weight);
        ctx.textAlign = cell.numeric ? "right" : "left";
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, cellWidth, rowHeight);
        ctx.clip();
        ctx.fillText(cell.text, cell.numeric ? x + cellWidth - 10 : x + 10, y + rowHeight / 2);
        ctx.restore();
        x += cellWidth;
        column += cell.span;
      }
      if (row[0]?.head) {
        ctx.fillStyle = line;
        ctx.fillRect(padding, y + rowHeight - 1, contentWidth, 1);
      }
      y += rowHeight;
    }
    ctx.textAlign = "left";
    if (layout.leftOut) {
      ctx.fillStyle = muted;
      ctx.font = font(12);
      ctx.fillText(`${layout.leftOut.toLocaleString()} more rows not shown. Export CSV has every row.`, padding, y + 12);
      y += 24;
    }
  });
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png"));
}

/// Copies the picture to the clipboard, or saves it as a PNG where the browser can't copy
/// images (older Firefox). Returns "copied" or "saved".
export async function copyImage(node, title, name) {
  // Made right away (not after an await) so Safari still counts the click as the reason to copy.
  // Its charts show their numbers, since a picture has no hovering.
  const image = drawWithNumbers(node, () => cardImage(node, title));
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("Can't copy images here");
    await navigator.clipboard.write([new ClipboardItem({ "image/png": image })]);
    return "copied";
  } catch {
    download(await image, `${name}.png`);
    return "saved";
  }
}

// MARK: Card buttons

/// A small icon button that briefly says what happened ("Copied") in its tooltip and aloud.
function actionButton(symbol, label, action) {
  const button = el("button", { type: "button", className: "icon-button", title: label, "aria-label": label });
  button.append(icon(symbol, 16));
  button.addEventListener("click", async () => {
    const result = await action();
    if (!result) return;
    button.title = result;
    button.setAttribute("aria-label", `${label}: ${result}`);
    button.classList.add("done");
    setTimeout(() => {
      button.title = label;
      button.setAttribute("aria-label", label);
      button.classList.remove("done");
    }, 2000);
  });
  return button;
}

/// The CSV and Copy as Image buttons for a card or table.
export function exportButtons(target, { title, pageTitle, csv = true, image = true }) {
  const name = () => fileName(pageTitle, title());
  const buttons = [];
  if (csv) {
    buttons.push(actionButton("download", "Export CSV", () => {
      const table = [...target.querySelectorAll("table:not([data-no-csv])")].find(isShown) ?? target.querySelector("table:not([data-no-csv])");
      if (!table) return null;
      downloadCSV(name(), tableRows(table));
      return "Saved";
    }));
  }
  if (image) {
    buttons.push(actionButton("copy", "Copy as Image", async () => {
      const result = await copyImage(target, title(), name());
      return result === "copied" ? "Copied" : "Saved as an image";
    }));
  }
  return el("span", { className: "card-actions" }, buttons);
}

/// Adds Export CSV (cards with a table) and Copy as Image (cards with a table or chart) to each
/// card on the page, beside its title, like the app's DashboardCard(table:).
export function addCardActions(root, pageTitle) {
  for (const card of root.querySelectorAll("section.card")) {
    if (card.dataset.actions || card.closest("dialog")) continue;
    const hasTable = !!card.querySelector("table:not([data-no-csv])");
    const hasChart = !!card.querySelector("canvas");
    if (!hasTable && !hasChart) continue;
    card.dataset.actions = "true";
    const heading = () => card.querySelector("h3")?.textContent.trim() || pageTitle;
    const buttons = exportButtons(card, { title: heading, pageTitle, csv: hasTable });
    const titleRow = card.querySelector(":scope > .card-title");
    const h3 = card.querySelector(":scope > h3");
    if (titleRow) {
      titleRow.append(buttons);
    } else if (h3) {
      const row = el("div", { className: "card-title" });
      h3.replaceWith(row);
      row.append(h3, buttons);
    } else {
      card.prepend(el("div", { className: "card-title" }, el("span", { className: "spacer" }), buttons));
    }
  }
}
