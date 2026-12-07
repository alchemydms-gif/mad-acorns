// Where a logo sits on a picture, as fractions of that picture.
// The draft screen and the sharp redraw both use these functions, so the
// saved file matches the box the person saw. This file does not read images.

import { LOGO_CORNERS, LOGO_SIZE_MAX, LOGO_SIZE_MIN, type LogoCorner } from "@/lib/logo-copy";

export const PLACEMENT_MIN_WIDTH = LOGO_SIZE_MIN / 100;
export const PLACEMENT_MAX_WIDTH = LOGO_SIZE_MAX / 100;
export const NUDGE_STEP = 0.01;

export type FractionBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PixelBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type LogoBox = PixelBox & {
  nx: number;
  ny: number;
  nw: number;
  nh: number;
};

export type PlacementEdit = {
  key: string;
  x: number;
  y: number;
  width: number;
};

export type ResizeHandle = "nw" | "ne" | "sw" | "se";

export type PointerDrag =
  | { kind: "move"; pointerType: string; dx: number; dy: number }
  | { kind: "resize"; handle: ResizeHandle; pointerType: string; dx: number; dy: number };

const KEY =
  /^(library|exact):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:(top-left|top-right|bottom-left|bottom-right)$/i;

export function roundFraction(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function placementKey(input: { source: string; logoId: string; photoId: string; corner: string }): string {
  const logoId = input.source === "library" ? input.logoId : "00000000-0000-4000-8000-000000000000";
  const photoId = input.source === "exact" ? input.photoId : "00000000-0000-4000-8000-000000000000";
  return `${input.source}:${logoId}:${photoId}:${input.corner}`;
}

// Size is a percent of the picture width. The logo's own shape is kept.
// Margin is a percent of the width from both edges. The box is clamped so it
// stays fully inside, including tall frames such as 9:16 and 3:4.
export function logoBox(input: {
  pictureWidth: number;
  pictureHeight: number;
  logoWidth: number;
  logoHeight: number;
  corner: LogoCorner;
  sizePercent: number;
  marginPercent: number;
}): LogoBox | null {
  const pictureWidth = Math.round(input.pictureWidth);
  const pictureHeight = Math.round(input.pictureHeight);
  if (pictureWidth < 1 || pictureHeight < 1 || input.logoWidth < 1 || input.logoHeight < 1) return null;
  const size = Math.min(Math.max(input.sizePercent, 1), 80) / 100;
  const margin = Math.min(Math.max(input.marginPercent, 0), 40) / 100;
  let marginPx = Math.round(pictureWidth * margin);
  let drawW = Math.max(1, Math.round(pictureWidth * size));
  const maxW = Math.max(1, pictureWidth - 1);
  const maxH = Math.max(1, pictureHeight - 1);
  if (marginPx * 2 >= pictureWidth) marginPx = Math.max(0, Math.floor((pictureWidth - 1) / 2));
  if (marginPx * 2 >= pictureHeight) marginPx = Math.min(marginPx, Math.max(0, Math.floor((pictureHeight - 1) / 2)));
  const roomW = Math.max(1, pictureWidth - marginPx * 2);
  const roomH = Math.max(1, pictureHeight - marginPx * 2);
  drawW = Math.min(drawW, roomW, maxW);
  let drawH = Math.max(1, Math.round((drawW * input.logoHeight) / input.logoWidth));
  if (drawH > roomH) {
    drawH = Math.min(roomH, maxH);
    drawW = Math.max(1, Math.round((drawH * input.logoWidth) / input.logoHeight));
    drawW = Math.min(drawW, roomW, maxW);
    drawH = Math.max(1, Math.min(roomH, maxH, Math.round((drawW * input.logoHeight) / input.logoWidth)));
  }
  let x = input.corner.endsWith("right") ? pictureWidth - marginPx - drawW : marginPx;
  let y = input.corner.startsWith("bottom") ? pictureHeight - marginPx - drawH : marginPx;
  x = Math.max(0, Math.min(x, pictureWidth - drawW));
  y = Math.max(0, Math.min(y, pictureHeight - drawH));
  return {
    x,
    y,
    width: drawW,
    height: drawH,
    nx: roundFraction(x / pictureWidth),
    ny: roundFraction(y / pictureHeight),
    nw: roundFraction(drawW / pictureWidth),
    nh: roundFraction(drawH / pictureHeight),
  };
}

type Frame = {
  pictureWidth: number;
  pictureHeight: number;
  logoWidth: number;
  logoHeight: number;
};

function frameOk(frame: Frame): boolean {
  return frame.pictureWidth >= 1 && frame.pictureHeight >= 1 && frame.logoWidth >= 1 && frame.logoHeight >= 1;
}

function heightFor(width: number, frame: Frame): number {
  return (width * frame.pictureWidth * frame.logoHeight) / (frame.logoWidth * frame.pictureHeight);
}

function widthFor(height: number, frame: Frame): number {
  return (height * frame.pictureHeight * frame.logoWidth) / (frame.logoHeight * frame.pictureWidth);
}

// Width is a fraction of the picture width. Height follows the logo's shape.
// The box is shifted so it stays fully inside the picture.
export function clampLogoBox(input: Frame & { x: number; y: number; width: number }): FractionBox | null {
  if (!frameOk(input)) return null;
  if (!Number.isFinite(input.x) || !Number.isFinite(input.y) || !Number.isFinite(input.width)) return null;
  let width = Math.min(Math.max(input.width, PLACEMENT_MIN_WIDTH), PLACEMENT_MAX_WIDTH);
  let height = heightFor(width, input);
  if (height > 1) {
    height = 1;
    width = Math.min(widthFor(height, input), PLACEMENT_MAX_WIDTH);
    height = heightFor(width, input);
    if (height > 1) height = 1;
  }
  if (width > 1) {
    width = 1;
    height = Math.min(1, heightFor(width, input));
  }
  const minWidth = 1 / input.pictureWidth;
  const minHeight = 1 / input.pictureHeight;
  if (width < minWidth) width = Math.min(1, minWidth);
  if (height < minHeight) {
    height = Math.min(1, minHeight);
    width = Math.min(PLACEMENT_MAX_WIDTH, Math.max(width, widthFor(height, input)));
    height = Math.min(1, heightFor(width, input));
  }
  width = Math.min(width, 1);
  height = Math.min(height, 1);
  const x = Math.min(Math.max(input.x, 0), 1 - width);
  const y = Math.min(Math.max(input.y, 0), 1 - height);
  const box = {
    x: roundFraction(x),
    y: roundFraction(y),
    width: roundFraction(width),
    height: roundFraction(height),
  };
  if (box.x + box.width > 1) box.x = roundFraction(Math.max(0, 1 - box.width));
  if (box.y + box.height > 1) box.y = roundFraction(Math.max(0, 1 - box.height));
  if (box.x < 0) box.x = 0;
  if (box.y < 0) box.y = 0;
  return box;
}

export function fractionsToPixels(box: FractionBox, pictureWidth: number, pictureHeight: number): PixelBox | null {
  const widthPx = Math.round(pictureWidth);
  const heightPx = Math.round(pictureHeight);
  if (widthPx < 1 || heightPx < 1) return null;
  if (![box.x, box.y, box.width, box.height].every((value) => Number.isFinite(value))) return null;
  let width = Math.max(1, Math.round(box.width * widthPx));
  let height = Math.max(1, Math.round(box.height * heightPx));
  if (width > widthPx) width = widthPx;
  if (height > heightPx) height = heightPx;
  let x = Math.round(box.x * widthPx);
  let y = Math.round(box.y * heightPx);
  if (x < 0) x = 0;
  if (y < 0) y = 0;
  if (x + width > widthPx) x = widthPx - width;
  if (y + height > heightPx) y = heightPx - height;
  return { x, y, width, height };
}

export function pixelsToFractions(box: PixelBox, pictureWidth: number, pictureHeight: number): FractionBox | null {
  const widthPx = Math.round(pictureWidth);
  const heightPx = Math.round(pictureHeight);
  if (widthPx < 1 || heightPx < 1 || box.width < 1 || box.height < 1) return null;
  return {
    x: roundFraction(box.x / widthPx),
    y: roundFraction(box.y / heightPx),
    width: roundFraction(box.width / widthPx),
    height: roundFraction(box.height / heightPx),
  };
}

export function resetToCorner(input: Frame & { corner: LogoCorner; sizePercent: number; marginPercent: number }): FractionBox | null {
  const box = logoBox(input);
  if (!box) return null;
  return { x: box.nx, y: box.ny, width: box.nw, height: box.nh };
}

export function placementAtCorner(
  input: Frame & { corner: LogoCorner; width: number; marginPercent: number },
): FractionBox | null {
  const parked = logoBox({ ...input, sizePercent: input.width * 100 });
  if (!parked) return null;
  return clampLogoBox({ ...input, x: parked.nx, y: parked.ny, width: parked.nw });
}

export function setPlacementWidth(box: FractionBox, width: number, frame: Frame): FractionBox | null {
  const sized = clampLogoBox({ ...frame, x: 0, y: 0, width });
  if (!sized) return null;
  return clampLogoBox({
    ...frame,
    x: box.x + box.width / 2 - sized.width / 2,
    y: box.y + box.height / 2 - sized.height / 2,
    width: sized.width,
  });
}

export function nudgePlacement(
  box: FractionBox,
  direction: "left" | "right" | "up" | "down",
  frame: Frame,
  step = NUDGE_STEP,
): FractionBox | null {
  const dx = direction === "left" ? -step : direction === "right" ? step : 0;
  const dy = direction === "up" ? -step : direction === "down" ? step : 0;
  return clampLogoBox({ ...frame, x: box.x + dx, y: box.y + dy, width: box.width });
}

// dx and dy are fractions of the picture, from the pointer's movement.
// Mouse and touch use the same math. The caller records pointerType.
export function applyPointerDrag(input: { drag: PointerDrag; start: FractionBox; frame: Frame }): FractionBox | null {
  if (input.drag.kind === "move") {
    return clampLogoBox({
      ...input.frame,
      x: input.start.x + input.drag.dx,
      y: input.start.y + input.drag.dy,
      width: input.start.width,
    });
  }
  const { handle, dx, dy } = input.drag;
  const growX = handle === "ne" || handle === "se" ? dx : -dx;
  const growY = handle === "sw" || handle === "se" ? dy : -dy;
  const widthFromY =
    input.frame.pictureWidth > 0 && input.frame.logoHeight > 0
      ? growY * (input.frame.pictureHeight / input.frame.pictureWidth) * (input.frame.logoWidth / input.frame.logoHeight)
      : 0;
  const widthDelta = Math.abs(growX) >= Math.abs(widthFromY) ? growX : widthFromY;
  const sized = clampLogoBox({ ...input.frame, x: 0, y: 0, width: input.start.width + widthDelta });
  if (!sized) return null;
  const anchorEast = handle === "nw" || handle === "sw";
  const anchorSouth = handle === "nw" || handle === "ne";
  const right = input.start.x + input.start.width;
  const bottom = input.start.y + input.start.height;
  return clampLogoBox({
    ...input.frame,
    x: anchorEast ? right - sized.width : input.start.x,
    y: anchorSouth ? bottom - sized.height : input.start.y,
    width: sized.width,
  });
}

export function parsePlacementEdits(value: unknown): { ok: true; edits: PlacementEdit[] } | { ok: false } {
  if (!Array.isArray(value) || value.length < 1 || value.length > 4) return { ok: false };
  const edits: PlacementEdit[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object") return { ok: false };
    const row = item as Record<string, unknown>;
    const key = typeof row.key === "string" ? row.key : "";
    if (!KEY.test(key) || seen.has(key)) return { ok: false };
    const corner = key.slice(key.lastIndexOf(":") + 1);
    if (!(LOGO_CORNERS as readonly string[]).includes(corner)) return { ok: false };
    seen.add(key);
    const x = typeof row.x === "number" ? row.x : Number(row.x);
    const y = typeof row.y === "number" ? row.y : Number(row.y);
    const width = typeof row.width === "number" ? row.width : Number(row.width);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width)) return { ok: false };
    if (x < 0 || x > 1 || y < 0 || y > 1 || width <= 0 || width > 1) return { ok: false };
    edits.push({ key, x, y, width });
  }
  return { ok: true, edits };
}

export function matchPlacementEdits<T extends { source: string; logoId: string; photoId: string; corner: string }>(
  stored: readonly T[],
  edits: readonly PlacementEdit[],
): { ok: true; pairs: { placement: T; edit: PlacementEdit }[] } | { ok: false } {
  if (stored.length < 1 || stored.length > 4 || stored.length !== edits.length) return { ok: false };
  const byKey = new Map(edits.map((edit) => [edit.key, edit]));
  const pairs: { placement: T; edit: PlacementEdit }[] = [];
  const used = new Set<string>();
  for (const placement of stored) {
    const key = placementKey(placement);
    if (used.has(key)) return { ok: false };
    used.add(key);
    const edit = byKey.get(key);
    if (!edit) return { ok: false };
    pairs.push({ placement, edit });
  }
  if (pairs.length !== byKey.size) return { ok: false };
  return { ok: true, pairs };
}

export function placementRevision(
  parts: readonly { x: number; y: number; width: number; height: number; role: string; lowContrast: boolean }[],
): string {
  const raw = parts
    .map((part) => [part.role, part.x, part.y, part.width, part.height, part.lowContrast ? 1 : 0].join(","))
    .join(";");
  let hash = 2166136261;
  for (let index = 0; index < raw.length; index += 1) {
    hash ^= raw.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}
