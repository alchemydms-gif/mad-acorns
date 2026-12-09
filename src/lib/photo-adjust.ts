// Crop, quarter turns, and brightness for a photo used as the picture.
// Fractions are of the oriented, rotated photo. No model is called.
// The original file is never an output of this module.

import { DRAFT_IMAGE_BUCKET } from "@/lib/draft-image";

export const BRIGHTNESS_MIN = -50;
export const BRIGHTNESS_MAX = 50;
export const CROP_MIN = 0.05;

export const ADJUST_PHOTO = "Adjust photo";
export const EDIT_ADJUSTMENTS = "Edit adjustments";
export const SAVE_ADJUSTMENTS = "Save adjustments";
export const CANCEL_ADJUSTMENTS = "Cancel";
export const RESET_ADJUSTMENTS = "Reset adjustments";
export const RESET_BRIGHTNESS = "Reset brightness";
export const ROTATE_LEFT = "Rotate left";
export const ROTATE_RIGHT = "Rotate right";
export const ADJUST_HINT =
  "Drag the box to crop. Turn by quarter steps. Brightness runs from -50% to +50%. Saving is free and does not change the caption.";
export const ADJUST_FAILED = "The photo could not be adjusted. Try again.";
export const ADJUST_INVALID = "Those adjustments could not be saved.";
export const ADJUST_PHOTO_ONLY = "Adjustments are for a photo you uploaded.";
export const ADJUST_PREVIEW_FAILED = "The preview could not load. You can still save, and the server will apply these settings.";
export const ADJUSTING_TITLE = "Adjusting the photo";
export const ADJUSTING_HINT = "This does not use a model.";

export const CROP_PRESETS = [
  { id: "free", label: "Free", ratio: null },
  { id: "square", label: "Square 1:1", ratio: 1 },
  { id: "portrait", label: "Portrait 4:5", ratio: 4 / 5 },
  { id: "story", label: "Story 9:16", ratio: 9 / 16 },
  { id: "landscape", label: "Landscape 16:9", ratio: 16 / 9 },
] as const;

export type CropPresetId = (typeof CROP_PRESETS)[number]["id"];
export type Rotation = 0 | 90 | 180 | 270;
export type CropHandle = "nw" | "ne" | "sw" | "se";

export type CropFractions = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PhotoAdjustments = {
  crop: CropFractions;
  rotation: Rotation;
  brightness: number;
};

export type CropPointer =
  | { kind: "move"; dx: number; dy: number }
  | { kind: "resize"; handle: CropHandle; dx: number; dy: number };

const TURNS: Rotation[] = [0, 90, 180, 270];

export function roundFraction(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function identityAdjustments(): PhotoAdjustments {
  return { crop: { x: 0, y: 0, width: 1, height: 1 }, rotation: 0, brightness: 0 };
}

export function hasPhotoAdjustments(value: PhotoAdjustments): boolean {
  const crop = value.crop;
  return value.rotation !== 0 || value.brightness !== 0 || crop.x !== 0 || crop.y !== 0 || crop.width !== 1 || crop.height !== 1;
}

export function brightnessMultiplier(percent: number): number {
  return 1 + percent / 100;
}

export function rotatedSize(width: number, height: number, rotation: Rotation): { width: number; height: number } {
  if (rotation === 90 || rotation === 270) return { width: height, height: width };
  return { width, height };
}

export function turn(rotation: Rotation, direction: "left" | "right"): Rotation {
  const index = TURNS.indexOf(rotation);
  const step = direction === "right" ? 1 : 3;
  return TURNS[(index + step) % 4] ?? 0;
}

/** Pixel box for a crop stored as fractions of width and height. At least 1px, inside the frame. */
export function cropPixels(
  width: number,
  height: number,
  crop: CropFractions,
): { left: number; top: number; width: number; height: number } {
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));
  const left = Math.min(safeWidth - 1, Math.max(0, Math.round(crop.x * safeWidth)));
  const top = Math.min(safeHeight - 1, Math.max(0, Math.round(crop.y * safeHeight)));
  let boxWidth = Math.round(crop.width * safeWidth);
  let boxHeight = Math.round(crop.height * safeHeight);
  if (left + boxWidth > safeWidth) boxWidth = safeWidth - left;
  if (top + boxHeight > safeHeight) boxHeight = safeHeight - top;
  return { left, top, width: Math.max(1, boxWidth), height: Math.max(1, boxHeight) };
}

export function clampCrop(crop: CropFractions): CropFractions | null {
  if (![crop.x, crop.y, crop.width, crop.height].every((value) => Number.isFinite(value))) return null;
  const width = Math.min(1, Math.max(CROP_MIN, crop.width));
  const height = Math.min(1, Math.max(CROP_MIN, crop.height));
  const x = Math.min(Math.max(crop.x, 0), 1 - width);
  const y = Math.min(Math.max(crop.y, 0), 1 - height);
  return {
    x: roundFraction(Math.max(0, x)),
    y: roundFraction(Math.max(0, y)),
    width: roundFraction(width),
    height: roundFraction(height),
  };
}

/** Largest centered crop of pixel aspect width/height that fits the frame. */
export function largestCenteredCrop(frameWidth: number, frameHeight: number, ratio: number): CropFractions {
  if (!(frameWidth > 0) || !(frameHeight > 0) || !(ratio > 0)) return identityAdjustments().crop;
  const frameRatio = frameWidth / frameHeight;
  const width = frameRatio > ratio ? (ratio * frameHeight) / frameWidth : 1;
  const height = frameRatio > ratio ? 1 : frameWidth / ratio / frameHeight;
  return (
    clampCrop({
      x: (1 - width) / 2,
      y: (1 - height) / 2,
      width,
      height,
    }) ?? identityAdjustments().crop
  );
}

export function presetForCrop(crop: CropFractions, frameWidth: number, frameHeight: number): CropPresetId {
  if (!(frameWidth > 0) || !(frameHeight > 0) || !(crop.height > 0)) return "free";
  const pixelRatio = (crop.width * frameWidth) / (crop.height * frameHeight);
  let best: CropPresetId = "free";
  let bestGap = 0.04;
  for (const preset of CROP_PRESETS) {
    if (preset.ratio == null) continue;
    const gap = Math.abs(pixelRatio - preset.ratio) / preset.ratio;
    if (gap < bestGap) {
      best = preset.id;
      bestGap = gap;
    }
  }
  return best;
}

export function applyCropPointer(
  start: CropFractions,
  drag: CropPointer,
  frame: { width: number; height: number },
  ratio: number | null,
): CropFractions | null {
  if (drag.kind === "move") return clampCrop({ ...start, x: start.x + drag.dx, y: start.y + drag.dy });
  if (!(frame.width > 0) || !(frame.height > 0)) return null;
  const px = {
    x: start.x * frame.width,
    y: start.y * frame.height,
    w: start.width * frame.width,
    h: start.height * frame.height,
  };
  const dx = drag.dx * frame.width;
  const dy = drag.dy * frame.height;
  const east = drag.handle === "ne" || drag.handle === "se";
  const south = drag.handle === "se" || drag.handle === "sw";
  if (ratio == null) {
    let x = px.x;
    let y = px.y;
    let w = px.w;
    let h = px.h;
    if (east) w += dx;
    else {
      x += dx;
      w -= dx;
    }
    if (south) h += dy;
    else {
      y += dy;
      h -= dy;
    }
    return clampCrop({ x: x / frame.width, y: y / frame.height, width: w / frame.width, height: h / frame.height });
  }
  const growX = east ? dx : -dx;
  const growY = south ? dy : -dy;
  const widthFromY = (px.h + growY) * ratio;
  const useX = Math.abs(growX) >= Math.abs(widthFromY - px.w);
  let w = Math.max(1, useX ? px.w + growX : widthFromY);
  let h = w / ratio;
  const minW = Math.min(frame.width, Math.max(1, frame.width * CROP_MIN));
  const minH = Math.min(frame.height, Math.max(1, frame.height * CROP_MIN));
  if (w < minW) {
    w = minW;
    h = w / ratio;
  }
  if (h < minH) {
    h = minH;
    w = h * ratio;
  }
  if (w > frame.width) {
    w = frame.width;
    h = w / ratio;
  }
  if (h > frame.height) {
    h = frame.height;
    w = h * ratio;
  }
  const right = px.x + px.w;
  const bottom = px.y + px.h;
  let x = east ? px.x : right - w;
  let y = south ? px.y : bottom - h;
  if (x < 0) x = 0;
  if (y < 0) y = 0;
  if (x + w > frame.width) x = Math.max(0, frame.width - w);
  if (y + h > frame.height) y = Math.max(0, frame.height - h);
  return clampCrop({ x: x / frame.width, y: y / frame.height, width: w / frame.width, height: h / frame.height });
}

export function nudgeCrop(crop: CropFractions, direction: "left" | "right" | "up" | "down", step = 0.01): CropFractions | null {
  const dx = direction === "left" ? -step : direction === "right" ? step : 0;
  const dy = direction === "up" ? -step : direction === "down" ? step : 0;
  return clampCrop({ ...crop, x: crop.x + dx, y: crop.y + dy });
}

function finite(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : Number.NaN;
}

export function parsePhotoAdjustments(value: unknown): { ok: true; adjustments: PhotoAdjustments } | { ok: false } {
  if (!value || typeof value !== "object") return { ok: false };
  const row = value as Record<string, unknown>;
  const crop = row.crop;
  if (!crop || typeof crop !== "object") return { ok: false };
  const box = crop as Record<string, unknown>;
  const placed = clampCrop({ x: finite(box.x), y: finite(box.y), width: finite(box.width), height: finite(box.height) });
  if (!placed) return { ok: false };
  const rotation = finite(row.rotation);
  if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) return { ok: false };
  const brightness = Math.round(finite(row.brightness));
  if (!Number.isInteger(brightness) || brightness < BRIGHTNESS_MIN || brightness > BRIGHTNESS_MAX) return { ok: false };
  return { ok: true, adjustments: { crop: placed, rotation, brightness } };
}

export function adjustmentRevision(value: PhotoAdjustments): string {
  const crop = value.crop;
  return [crop.x, crop.y, crop.width, crop.height, value.rotation, value.brightness].join(".");
}

/** Files a save may write. The original bucket is never in this list. */
export function adjustmentWrites(paths: { cleanPath: string; finishedPath: string | null }): { bucket: string; path: string }[] {
  const writes = [{ bucket: DRAFT_IMAGE_BUCKET, path: paths.cleanPath }];
  if (paths.finishedPath) writes.push({ bucket: DRAFT_IMAGE_BUCKET, path: paths.finishedPath });
  return writes;
}
