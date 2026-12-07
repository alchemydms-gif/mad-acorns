import { expect, test } from "vitest";
import { isDraftImageUrl, withCacheBust } from "@/lib/draft-image";
import { LOGO_CORNERS } from "@/lib/logo-copy";
import {
  PLACEMENT_MAX_WIDTH,
  PLACEMENT_MIN_WIDTH,
  applyPointerDrag,
  clampLogoBox,
  fractionsToPixels,
  matchPlacementEdits,
  nudgePlacement,
  parsePlacementEdits,
  pixelsToFractions,
  placementKey,
  placementRevision,
  resetToCorner,
  type FractionBox,
} from "@/lib/logo-placement";

const logoId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const photoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const square = { pictureWidth: 1000, pictureHeight: 1000, logoWidth: 200, logoHeight: 100 };

function box(partial: Partial<FractionBox> = {}): FractionBox {
  return { x: 0.2, y: 0.3, width: 0.12, height: 0.08, ...partial };
}

test("fractions and pixels round trip within one pixel and stay inside the picture", () => {
  const frames = [
    { pictureWidth: 1000, pictureHeight: 1000 },
    { pictureWidth: 1600, pictureHeight: 900 },
    { pictureWidth: 1080, pictureHeight: 1920 },
    { pictureWidth: 1200, pictureHeight: 1600 },
  ];
  for (const frame of frames) {
    const clamped = clampLogoBox({ ...frame, logoWidth: 400, logoHeight: 100, x: 0.33, y: 0.44, width: 0.18 });
    expect(clamped).not.toBeNull();
    if (!clamped) continue;
    const pixels = fractionsToPixels(clamped, frame.pictureWidth, frame.pictureHeight);
    expect(pixels).not.toBeNull();
    if (!pixels) continue;
    expect(pixels.x).toBeGreaterThanOrEqual(0);
    expect(pixels.y).toBeGreaterThanOrEqual(0);
    expect(pixels.x + pixels.width).toBeLessThanOrEqual(frame.pictureWidth);
    expect(pixels.y + pixels.height).toBeLessThanOrEqual(frame.pictureHeight);
    const back = pixelsToFractions(pixels, frame.pictureWidth, frame.pictureHeight);
    const again = fractionsToPixels(back!, frame.pictureWidth, frame.pictureHeight);
    expect(again).toEqual(pixels);
    expect(pixels.width / pixels.height).toBeGreaterThan(3.5);
    expect(pixels.width / pixels.height).toBeLessThan(4.5);
  }
});

test("the box stays inside the picture and keeps a sensible size and the logo's shape", () => {
  const shoved = clampLogoBox({ ...square, x: 5, y: -2, width: 0.9 });
  expect(shoved).not.toBeNull();
  if (!shoved) return;
  expect(shoved.width).toBeLessThanOrEqual(PLACEMENT_MAX_WIDTH);
  expect(shoved.width).toBeGreaterThanOrEqual(PLACEMENT_MIN_WIDTH);
  expect(shoved.x).toBeGreaterThanOrEqual(0);
  expect(shoved.y).toBeGreaterThanOrEqual(0);
  expect(shoved.x + shoved.width).toBeLessThanOrEqual(1);
  expect(shoved.y + shoved.height).toBeLessThanOrEqual(1);
  const pixels = fractionsToPixels(shoved, square.pictureWidth, square.pictureHeight);
  expect(pixels).not.toBeNull();
  if (!pixels) return;
  expect(pixels.width / pixels.height).toBeGreaterThan(1.8);
  expect(pixels.width / pixels.height).toBeLessThan(2.2);
  const tiny = clampLogoBox({ ...square, x: 0.4, y: 0.4, width: 0.001 });
  expect(tiny?.width).toBeGreaterThanOrEqual(PLACEMENT_MIN_WIDTH);
});

test("mouse and touch drags use the same movement, and a resize keeps the opposite corner", () => {
  const start = clampLogoBox({ ...square, x: 0.2, y: 0.25, width: 0.12 });
  expect(start).not.toBeNull();
  if (!start) return;
  const moved = ["mouse", "touch"].map((pointerType) =>
    applyPointerDrag({
      drag: { kind: "move", pointerType, dx: 0.1, dy: -0.05 },
      start,
      frame: square,
    }),
  );
  expect(moved[0]).toEqual(moved[1]);
  expect(moved[0]?.x).toBeCloseTo(start.x + 0.1, 3);
  expect(moved[0]?.y).toBeCloseTo(start.y - 0.05, 3);
  expect(moved[0]?.width).toBeCloseTo(start.width, 3);
  const off = applyPointerDrag({
    drag: { kind: "move", pointerType: "mouse", dx: -1, dy: -1 },
    start,
    frame: square,
  });
  expect(off?.x).toBe(0);
  expect(off?.y).toBe(0);
  const grown = applyPointerDrag({
    drag: { kind: "resize", handle: "se", pointerType: "touch", dx: 0.08, dy: 0.02 },
    start,
    frame: square,
  });
  expect(grown).not.toBeNull();
  if (!grown) return;
  expect(grown.width).toBeGreaterThan(start.width);
  expect(grown.x).toBeCloseTo(start.x, 3);
  expect(grown.y).toBeCloseTo(start.y, 3);
  const pixels = fractionsToPixels(grown, square.pictureWidth, square.pictureHeight);
  expect(pixels).not.toBeNull();
  if (!pixels) return;
  expect(pixels.width / pixels.height).toBeGreaterThan(1.8);
  expect(pixels.width / pixels.height).toBeLessThan(2.2);
  expect(pixels.x + pixels.width).toBeLessThanOrEqual(square.pictureWidth);
  const shrunk = applyPointerDrag({
    drag: { kind: "resize", handle: "nw", pointerType: "mouse", dx: 0.02, dy: 0.02 },
    start,
    frame: square,
  });
  expect(shrunk).not.toBeNull();
  if (!shrunk) return;
  expect(shrunk.x + shrunk.width).toBeCloseTo(start.x + start.width, 2);
  expect(shrunk.y + shrunk.height).toBeCloseTo(start.y + start.height, 2);
});

test("arrow nudges and reset to corner stay inside and use the starting corner", () => {
  const start = box();
  const nudged = nudgePlacement(start, "right", square);
  expect(nudged?.x).toBeCloseTo(start.x + 0.01, 3);
  const parked = resetToCorner({ ...square, corner: "bottom-right", sizePercent: 12, marginPercent: 3 });
  expect(parked).not.toBeNull();
  if (!parked) return;
  expect(parked.x + parked.width).toBeGreaterThan(0.9);
  expect(parked.y + parked.height).toBeGreaterThan(0.9);
  const pixels = fractionsToPixels(parked, square.pictureWidth, square.pictureHeight);
  expect(pixels).not.toBeNull();
  if (!pixels) return;
  expect(pixels.x + pixels.width).toBeLessThanOrEqual(square.pictureWidth);
  expect(pixels.y + pixels.height).toBeLessThanOrEqual(square.pictureHeight);
});

test("placement edits accept four logos and reject a bad box or a stranger", () => {
  const stored = LOGO_CORNERS.map((corner, index) => ({
    source: "library" as const,
    logoId: index === 0 ? logoId : photoId,
    photoId: "",
    corner,
  }));
  const edits = stored.map((placement, index) => ({
    key: placementKey(placement),
    x: 0.05 + index * 0.1,
    y: 0.1,
    width: 0.12,
  }));
  expect(parsePlacementEdits(edits).ok).toBe(true);
  const matched = matchPlacementEdits(stored, edits);
  expect(matched.ok).toBe(true);
  expect(parsePlacementEdits([...edits, edits[0]]).ok).toBe(false);
  expect(parsePlacementEdits([{ key: edits[0]?.key, x: 0.1, y: 0.1, width: 2 }]).ok).toBe(false);
  expect(parsePlacementEdits([{ key: "library:nope:nope:bottom-right", x: 0.1, y: 0.1, width: 0.1 }]).ok).toBe(false);
  expect(parsePlacementEdits("nope").ok).toBe(false);
  const stranger = [{ key: placementKey({ source: "exact", logoId: "", photoId, corner: "top-left" }), x: 0.1, y: 0.1, width: 0.12 }];
  expect(matchPlacementEdits(stored, stranger).ok).toBe(false);
  const signed = "https://files.example/storage/v1/object/sign/post-draft-images/a/b/picture-finished.png?token=short-lived";
  const busted = withCacheBust(signed, placementRevision([{ x: 0.1, y: 0.2, width: 0.12, height: 0.08, role: "light", lowContrast: false }]));
  expect(isDraftImageUrl(busted)).toBe(true);
  expect(busted).toContain("token=short-lived");
  expect(busted).toContain("v=");
  const again = withCacheBust(
    signed,
    placementRevision([{ x: 0.4, y: 0.2, width: 0.12, height: 0.08, role: "light", lowContrast: false }]),
  );
  expect(again).not.toBe(busted);
});
