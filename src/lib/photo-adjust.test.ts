import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import { drawTextOnImage } from "@/lib/picture-text-draw";
import { layoutText } from "@/lib/picture-text-layout";
import { decorationsForVersion, newTextLayer } from "@/lib/picture-text";
import { renderAdjustedPhoto } from "@/lib/photo-adjust-render";
import {
  adjustmentWrites,
  applyCropPointer,
  cropPixels,
  identityAdjustments,
  largestCenteredCrop,
  parsePhotoAdjustments,
  rotatedSize,
  turn,
  type PhotoAdjustments,
} from "@/lib/photo-adjust";

const ORIGINAL_BUCKET = "post-photo-originals";

async function jpeg(width: number, height: number, color: { r: number; g: number; b: number }): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: color } })
      .jpeg()
      .toBuffer(),
  );
}

async function mean(bytes: Uint8Array): Promise<{ r: number; g: number; b: number }> {
  const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let r = 0;
  let g = 0;
  let b = 0;
  const pixels = info.width * info.height;
  for (let index = 0; index < data.length; index += 3) {
    r += data[index] ?? 0;
    g += data[index + 1] ?? 0;
    b += data[index + 2] ?? 0;
  }
  return { r: r / pixels, g: g / pixels, b: b / pixels };
}

test("the adjustments migration only adds a column and leaves existing row security in place", () => {
  const sql = readFileSync(join(import.meta.dirname, "../../supabase/migrations/20261209181000_photo_adjustments.sql"), "utf8");
  expect(sql).toContain("add column if not exists photo_adjustments");
  expect(sql).toContain("public.post_drafts");
  expect(sql).toContain("public.post_draft_pictures");
  expect(sql).toContain("post_drafts_photo_adjustments_check");
  expect(sql.toLowerCase()).not.toMatch(/disable\s+row\s+level\s+security/);
  expect(sql.toLowerCase()).not.toMatch(/create\s+policy/);
  expect(sql).not.toMatch(/drop\s+table/i);
  expect(sql).not.toMatch(/drop\s+column/i);
});

test("crop fractions map to the expected pixel box", () => {
  expect(cropPixels(1000, 800, { x: 0.1, y: 0.2, width: 0.5, height: 0.25 })).toEqual({
    left: 100,
    top: 160,
    width: 500,
    height: 200,
  });
  expect(cropPixels(200, 100, { x: 0.5, y: 0, width: 0.5, height: 1 })).toEqual({
    left: 100,
    top: 0,
    width: 100,
    height: 100,
  });
  const square = largestCenteredCrop(1600, 900, 1);
  expect(square.height).toBe(1);
  expect(square.width).toBeCloseTo(0.5625, 4);
  expect(square.x).toBeGreaterThan(0.2);
  expect(square.y).toBe(0);
});

test("quarter turns swap the sides, and EXIF orientation is applied before that", async () => {
  expect(rotatedSize(60, 30, 0)).toEqual({ width: 60, height: 30 });
  expect(rotatedSize(60, 30, 90)).toEqual({ width: 30, height: 60 });
  expect(rotatedSize(60, 30, 180)).toEqual({ width: 60, height: 30 });
  expect(rotatedSize(60, 30, 270)).toEqual({ width: 30, height: 60 });
  expect(turn(0, "right")).toBe(90);
  expect(turn(0, "left")).toBe(270);
  expect(turn(270, "right")).toBe(0);

  const wide = await jpeg(60, 30, { r: 20, g: 140, b: 220 });
  const right = await renderAdjustedPhoto(wide, { ...identityAdjustments(), rotation: 90 });
  const half = await renderAdjustedPhoto(wide, { ...identityAdjustments(), rotation: 180 });
  const left = await renderAdjustedPhoto(wide, { ...identityAdjustments(), rotation: 270 });
  expect(right.ok && right.width).toBe(30);
  expect(right.ok && right.height).toBe(60);
  expect(half.ok && half.width).toBe(60);
  expect(half.ok && half.height).toBe(30);
  expect(left.ok && left.width).toBe(30);
  expect(left.ok && left.height).toBe(60);

  const pixels = await sharp({ create: { width: 80, height: 40, channels: 3, background: { r: 200, g: 30, b: 30 } } })
    .jpeg()
    .toBuffer();
  const tagged = new Uint8Array(await sharp(pixels).withMetadata({ orientation: 6 }).jpeg().toBuffer());
  const oriented = await renderAdjustedPhoto(tagged, identityAdjustments());
  expect(oriented.ok).toBe(true);
  if (oriented.ok) {
    expect(oriented.width).toBe(40);
    expect(oriented.height).toBe(80);
  }
});

test("brightness changes pixel values, and reset renders the untouched photo again", async () => {
  const original = await jpeg(48, 48, { r: 120, g: 120, b: 120 });
  const before = Buffer.from(original);
  const plain = await renderAdjustedPhoto(original, identityAdjustments());
  const brighter = await renderAdjustedPhoto(original, { ...identityAdjustments(), brightness: 50 });
  const darker = await renderAdjustedPhoto(original, { ...identityAdjustments(), brightness: -50 });
  const changed: PhotoAdjustments = {
    crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    rotation: 90,
    brightness: 40,
  };
  const tweaked = await renderAdjustedPhoto(original, changed);
  const reset = await renderAdjustedPhoto(original, identityAdjustments());
  expect(plain.ok && brighter.ok && darker.ok && tweaked.ok && reset.ok).toBe(true);
  if (!plain.ok || !brighter.ok || !darker.ok || !tweaked.ok || !reset.ok) return;
  const base = await mean(plain.bytes);
  const up = await mean(brighter.bytes);
  const down = await mean(darker.bytes);
  expect(up.r).toBeGreaterThan(base.r + 20);
  expect(down.r).toBeLessThan(base.r - 20);
  expect(Buffer.from(reset.bytes).equals(Buffer.from(plain.bytes))).toBe(true);
  expect(Buffer.from(tweaked.bytes).equals(Buffer.from(plain.bytes))).toBe(false);
  expect(Buffer.from(original).equals(before)).toBe(true);
});

test("text is drawn on the adjusted image, and the original file is never a write target", async () => {
  const right = await sharp({ create: { width: 100, height: 80, channels: 3, background: { r: 20, g: 40, b: 220 } } })
    .jpeg()
    .toBuffer();
  const split = new Uint8Array(
    await sharp({
      create: { width: 200, height: 80, channels: 3, background: { r: 220, g: 20, b: 20 } },
    })
      .composite([{ input: right, left: 100, top: 0 }])
      .jpeg()
      .toBuffer(),
  );
  const untouched = Buffer.from(split);
  const crop = { x: 0.5, y: 0, width: 0.5, height: 1 };
  expect(cropPixels(200, 80, crop)).toEqual({ left: 100, top: 0, width: 100, height: 80 });
  const adjusted = await renderAdjustedPhoto(split, { ...identityAdjustments(), crop });
  expect(adjusted.ok).toBe(true);
  if (!adjusted.ok) return;
  expect(adjusted.width).toBe(100);
  expect(adjusted.height).toBe(80);
  const blue = await mean(adjusted.bytes);
  expect(blue.b).toBeGreaterThan(blue.r + 40);
  const text = { ...newTextLayer("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), text: "HI", x: 0.08, y: 0.2, width: 0.84, fontSize: 0.2 };
  const laid = layoutText(text, adjusted.width, adjusted.height);
  expect(laid?.pixel.x).toBe(Math.round(text.x * adjusted.width));
  const painted = await drawTextOnImage({ base: adjusted.bytes, contentType: "image/jpeg", layers: [text] });
  expect(painted.ok).toBe(true);
  if (!painted.ok) return;
  expect(Buffer.from(painted.bytes).equals(Buffer.from(adjusted.bytes))).toBe(false);
  const paintedSize = await sharp(painted.bytes).metadata();
  expect(paintedSize.width).toBe(adjusted.width);
  expect(paintedSize.height).toBe(adjusted.height);
  expect(Buffer.from(split).equals(untouched)).toBe(true);

  const originalPath = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/photo.jpg";
  const writes = adjustmentWrites({
    cleanPath: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cccccccc-cccc-4ccc-8ccc-cccccccccccc/picture.jpg",
    finishedPath: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cccccccc-cccc-4ccc-8ccc-cccccccccccc/picture-finished.jpg",
  });
  expect(writes.map((write) => write.bucket)).toEqual(["post-draft-images", "post-draft-images"]);
  expect(writes.some((write) => write.bucket === ORIGINAL_BUCKET || write.path === originalPath)).toBe(false);
});

test("adjustments copy onto the next version and invalid settings are refused", () => {
  const adjusted: PhotoAdjustments = {
    crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.4 },
    rotation: 90,
    brightness: -10,
  };
  const pictures = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      createdAt: "2026-12-09T00:00:00.000Z",
      placements: [],
      text: [],
      adjustments: adjusted,
    },
  ];
  const copied = decorationsForVersion({
    pictureId: "",
    original: { placements: [], text: [], adjustments: identityAdjustments() },
    pictures,
    choice: { kind: "unset", pictureId: null },
  });
  expect(copied.adjustments).toEqual(adjusted);
  copied.adjustments.brightness = 0;
  expect(pictures[0]?.adjustments.brightness).toBe(-10);
  expect(parsePhotoAdjustments({ crop: { x: 0, y: 0, width: 1, height: 1 }, rotation: 45, brightness: 0 }).ok).toBe(false);
  expect(parsePhotoAdjustments({ crop: { x: 0, y: 0, width: 1, height: 1 }, rotation: 0, brightness: 80 }).ok).toBe(false);
  const moved = applyCropPointer(
    { x: 0.2, y: 0.2, width: 0.4, height: 0.4 },
    { kind: "move", dx: -1, dy: 0.1 },
    { width: 400, height: 400 },
    null,
  );
  expect(moved?.x).toBe(0);
  expect(moved?.y).toBeCloseTo(0.3, 3);
});
