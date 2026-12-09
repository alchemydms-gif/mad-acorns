// Text drawn on a picture by the app. Positions are fractions of the picture,
// so a later version of a different size keeps the same spot.
// This file does not read fonts and does not call a model.

import { identityAdjustments, parsePhotoAdjustments, type PhotoAdjustments } from "@/lib/photo-adjust";

export const TEXT_LAYER_MAX = 5;
export const TEXT_CHAR_MAX = 80;
export const TEXT_FONT_MIN = 0.035;
export const TEXT_FONT_MAX = 0.16;
export const TEXT_WIDTH_MIN = 0.22;
export const TEXT_WIDTH_MAX = 0.92;
export const NO_LETTERING_PHRASE = "no words or lettering on the image";

export const ADD_TEXT = "Add text";
export const EDIT_TEXT = "Edit text";
export const SAVE_TEXT = "Save text";
export const CANCEL_TEXT = "Cancel";
export const ADD_ANOTHER_LINE = "Add another line";
export const REMOVE_LINE = "Remove this line";
export const TEXT_HINT = "Drag the words to move them. Drag a corner to resize. Saving does not use a model.";
export const TEXT_PLACE_FAILED = "The text could not be drawn. Try again.";
export const TEXT_PLACE_INVALID = "That text could not be saved. Check the words and try again.";

export const TEXT_FONTS = [
  { id: "atkinson", label: "Atkinson" },
  { id: "baskerville", label: "Baskerville" },
  { id: "oswald", label: "Oswald" },
  { id: "handlee", label: "Handlee" },
  { id: "playfair", label: "Playfair" },
] as const;

export const TEXT_COLORS = [
  { id: "white", label: "White", value: "#ffffff" },
  { id: "black", label: "Black", value: "#1a1a1a" },
  { id: "cream", label: "Cream", value: "#f6e7c1" },
  { id: "acorn", label: "Acorn", value: "#9a5217" },
  { id: "green", label: "Green", value: "#2d6a3e" },
  { id: "red", label: "Red", value: "#b3261e" },
  { id: "navy", label: "Navy", value: "#1e3a5f" },
] as const;

export type TextFontId = (typeof TEXT_FONTS)[number]["id"];

export type TextLayer = {
  id: string;
  text: string;
  fontId: TextFontId;
  color: string;
  outline: boolean;
  x: number;
  y: number;
  width: number;
  fontSize: number;
};

export type TextBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
};

export type TextResizeHandle = "nw" | "ne" | "sw" | "se";

export type TextPointer =
  | { kind: "move"; pointerType: string; dx: number; dy: number }
  | { kind: "resize"; handle: TextResizeHandle; pointerType: string; dx: number; dy: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FONT_IDS = new Set<string>(TEXT_FONTS.map((font) => font.id));
const COLOR_VALUES = new Set<string>(TEXT_COLORS.map((color) => color.value));

export function roundFraction(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function isTextFont(value: string): value is TextFontId {
  return FONT_IDS.has(value);
}

export function hasAppDrawnText(layers: readonly { text?: string }[] | null | undefined): boolean {
  if (!layers) return false;
  return layers.some((layer) => (layer.text ?? "").trim().length > 0);
}

// Inserts the no-lettering line only when this post has app-drawn text.
// A post without that text gets the same prompt string back.
export function withNoLettering(prompt: string, hasAppText: boolean): string {
  if (!hasAppText) return prompt;
  if (prompt.toLowerCase().includes(NO_LETTERING_PHRASE)) return prompt;
  const line = `The picture must have ${NO_LETTERING_PHRASE}.`;
  const mark = "Aspect ratio: ";
  const at = prompt.lastIndexOf(mark);
  if (at >= 0) {
    const body = prompt.slice(0, at).trim();
    const tail = prompt.slice(at);
    return body ? `${body} ${line} ${tail}` : `${line} ${tail}`;
  }
  const trimmed = prompt.trim();
  return trimmed ? `${trimmed} ${line}` : line;
}

export function newTextLayer(id: string, index = 0): TextLayer {
  const y = Math.min(0.72, 0.36 + index * 0.12);
  return {
    id,
    text: "Your text",
    fontId: "atkinson",
    color: "#ffffff",
    outline: true,
    x: 0.08,
    y: roundFraction(y),
    width: 0.84,
    fontSize: 0.072,
  };
}

function cleanWords(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function clampTextBox(box: TextBox): TextBox | null {
  if (![box.x, box.y, box.width, box.height, box.fontSize].every((value) => Number.isFinite(value))) return null;
  let fontSize = Math.min(TEXT_FONT_MAX, Math.max(TEXT_FONT_MIN, box.fontSize));
  let width = Math.min(TEXT_WIDTH_MAX, Math.max(TEXT_WIDTH_MIN, box.width));
  let height = box.height;
  if (!(height > 0)) return null;
  if (height > 0.96) {
    const scale = 0.96 / height;
    height = 0.96;
    fontSize = Math.max(TEXT_FONT_MIN, fontSize * scale);
    width = Math.min(TEXT_WIDTH_MAX, Math.max(TEXT_WIDTH_MIN, width * scale));
  }
  if (width > 1) width = 1;
  const x = Math.min(Math.max(box.x, 0), Math.max(0, 1 - width));
  const y = Math.min(Math.max(box.y, 0), Math.max(0, 1 - height));
  const placed = {
    x: roundFraction(x),
    y: roundFraction(y),
    width: roundFraction(width),
    height: roundFraction(height),
    fontSize: roundFraction(fontSize),
  };
  if (placed.x + placed.width > 1) placed.x = roundFraction(Math.max(0, 1 - placed.width));
  if (placed.y + placed.height > 1) placed.y = roundFraction(Math.max(0, 1 - placed.height));
  if (placed.x < 0) placed.x = 0;
  if (placed.y < 0) placed.y = 0;
  return placed;
}

export function applyTextPointer(start: TextBox, drag: TextPointer): TextBox | null {
  if (drag.kind === "move") {
    return clampTextBox({ ...start, x: start.x + drag.dx, y: start.y + drag.dy });
  }
  const growX = drag.handle === "ne" || drag.handle === "se" ? drag.dx : -drag.dx;
  const growY = drag.handle === "sw" || drag.handle === "se" ? drag.dy : -drag.dy;
  const widthFromY = start.height > 0 ? growY * (start.width / start.height) : 0;
  const widthDelta = Math.abs(growX) >= Math.abs(widthFromY) ? growX : widthFromY;
  if (!(start.width > 0) || !(start.fontSize > 0) || !(start.height > 0)) return null;
  const factor = (start.width + widthDelta) / start.width;
  const width = start.width * factor;
  const height = start.height * factor;
  const fontSize = start.fontSize * factor;
  const anchorEast = drag.handle === "nw" || drag.handle === "sw";
  const anchorSouth = drag.handle === "nw" || drag.handle === "ne";
  const right = start.x + start.width;
  const bottom = start.y + start.height;
  return clampTextBox({
    fontSize,
    width,
    height,
    x: anchorEast ? right - width : start.x,
    y: anchorSouth ? bottom - height : start.y,
  });
}

export function nudgeTextBox(box: TextBox, direction: "left" | "right" | "up" | "down", step = 0.01): TextBox | null {
  const dx = direction === "left" ? -step : direction === "right" ? step : 0;
  const dy = direction === "up" ? -step : direction === "down" ? step : 0;
  return clampTextBox({ ...box, x: box.x + dx, y: box.y + dy });
}

function layerFrom(row: Record<string, unknown>): TextLayer | null {
  const id = typeof row.id === "string" ? row.id : "";
  if (!UUID.test(id)) return null;
  const text = cleanWords(typeof row.text === "string" ? row.text : "");
  if (!text || Array.from(text).length > TEXT_CHAR_MAX) return null;
  const fontId = typeof row.fontId === "string" ? row.fontId : "";
  if (!isTextFont(fontId)) return null;
  const color = typeof row.color === "string" ? row.color.toLowerCase() : "";
  if (!COLOR_VALUES.has(color)) return null;
  const x = typeof row.x === "number" ? row.x : Number(row.x);
  const y = typeof row.y === "number" ? row.y : Number(row.y);
  const width = typeof row.width === "number" ? row.width : Number(row.width);
  const fontSize = typeof row.fontSize === "number" ? row.fontSize : Number(row.fontSize);
  if (![x, y, width, fontSize].every((value) => Number.isFinite(value))) return null;
  const clamped = clampTextBox({ x, y, width, height: 0.2, fontSize });
  if (!clamped) return null;
  return {
    id,
    text,
    fontId,
    color,
    outline: row.outline !== false,
    x: Math.min(Math.max(x, 0), 1),
    y: Math.min(Math.max(y, 0), 1),
    width: clamped.width,
    fontSize: clamped.fontSize,
  };
}

export function readTextLayers(value: unknown): TextLayer[] {
  if (!Array.isArray(value)) return [];
  const layers: TextLayer[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const layer = layerFrom(item as Record<string, unknown>);
    if (!layer || seen.has(layer.id)) continue;
    seen.add(layer.id);
    layers.push(layer);
    if (layers.length >= TEXT_LAYER_MAX) break;
  }
  return layers;
}

export function parseTextLayers(value: unknown): { ok: true; layers: TextLayer[] } | { ok: false } {
  if (!Array.isArray(value) || value.length > TEXT_LAYER_MAX) return { ok: false };
  const layers: TextLayer[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") return { ok: false };
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : "";
    if (!UUID.test(id) || seen.has(id)) return { ok: false };
    seen.add(id);
    const text = cleanWords(typeof row.text === "string" ? row.text : "");
    if (!text || Array.from(text).length > TEXT_CHAR_MAX) return { ok: false };
    const fontId = typeof row.fontId === "string" ? row.fontId : "";
    if (!isTextFont(fontId)) return { ok: false };
    const color = typeof row.color === "string" ? row.color.toLowerCase() : "";
    if (!COLOR_VALUES.has(color)) return { ok: false };
    if (typeof row.outline !== "boolean") return { ok: false };
    const x = typeof row.x === "number" ? row.x : Number(row.x);
    const y = typeof row.y === "number" ? row.y : Number(row.y);
    const width = typeof row.width === "number" ? row.width : Number(row.width);
    const fontSize = typeof row.fontSize === "number" ? row.fontSize : Number(row.fontSize);
    if (![x, y, width, fontSize].every((value) => Number.isFinite(value))) return { ok: false };
    if (x < 0 || x > 1 || y < 0 || y > 1 || width <= 0 || width > 1 || fontSize <= 0 || fontSize > 1) return { ok: false };
    const clamped = clampTextBox({ x, y, width, height: 0.2, fontSize });
    if (!clamped) return { ok: false };
    layers.push({
      id,
      text,
      fontId,
      color,
      outline: row.outline,
      x: roundFraction(Math.min(Math.max(x, 0), 1 - clamped.width)),
      y: roundFraction(Math.min(Math.max(y, 0), 1)),
      width: clamped.width,
      fontSize: clamped.fontSize,
    });
  }
  return { ok: true, layers };
}

export function textRevision(layers: readonly Pick<TextLayer, "id" | "text" | "fontId" | "color" | "outline" | "x" | "y" | "width" | "fontSize">[]): string {
  const raw = layers
    .map((layer) => [layer.id, layer.text, layer.fontId, layer.color, layer.outline ? 1 : 0, layer.x, layer.y, layer.width, layer.fontSize].join(","))
    .join(";");
  let hash = 2166136261;
  for (let index = 0; index < raw.length; index += 1) {
    hash ^= raw.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

type VersionDecor<P> = {
  id: string;
  placements: readonly P[];
  text: readonly TextLayer[];
  adjustments?: PhotoAdjustments;
};

function copyAdjustments(value: PhotoAdjustments | undefined): PhotoAdjustments {
  const parsed = parsePhotoAdjustments(value ?? identityAdjustments());
  return parsed.ok ? parsed.adjustments : identityAdjustments();
}

// The picture a redo or edit continues from. Fractions are copied as they are.
// pictureId "original" is the first picture. An empty id uses the chosen version,
// then the newest picture. Photo adjustments travel with that same version.
export function decorationsForVersion<P extends object>(input: {
  pictureId: string;
  original: { placements: readonly P[]; text: readonly TextLayer[]; adjustments?: PhotoAdjustments } | null;
  pictures: readonly (VersionDecor<P> & { createdAt: string })[];
  choice: { kind: "unset" | "original" | "picture"; pictureId: string | null };
}): { placements: P[]; text: TextLayer[]; adjustments: PhotoAdjustments } {
  const copy = (decor: { placements: readonly P[]; text: readonly TextLayer[]; adjustments?: PhotoAdjustments }) => ({
    placements: decor.placements.map((item) => ({ ...item })),
    text: decor.text.map((item) => ({ ...item })),
    adjustments: copyAdjustments(decor.adjustments),
  });
  const empty = { placements: [] as P[], text: [] as TextLayer[], adjustments: identityAdjustments() };
  const ordered = [...input.pictures].sort(
    (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  );
  const byId = (id: string) => ordered.find((item) => item.id === id) ?? null;
  if (input.pictureId === "original") return input.original ? copy(input.original) : empty;
  if (input.pictureId) {
    const match = byId(input.pictureId);
    return match ? copy(match) : empty;
  }
  if (input.choice.kind === "original") return input.original ? copy(input.original) : empty;
  if (input.choice.kind === "picture" && input.choice.pictureId) {
    const chosen = byId(input.choice.pictureId);
    if (chosen) return copy(chosen);
  }
  const newest = ordered.at(-1);
  if (newest) return copy(newest);
  return input.original ? copy(input.original) : empty;
}
