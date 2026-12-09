import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parseCreativeBrief } from "@/lib/brief-schema";
import {
  PHOTO_CAPTION_ROW,
  PHOTO_CAPTION_TEXT_BUDGET,
  buildPhotoCaptionRequest,
  jpegInput,
  photoCaptionCeilingUsd,
} from "@/lib/photo-caption";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);

function brief() {
  const parsed = parseCreativeBrief({
    idea: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Homemade gift",
      hook: "This year everyone's getting hot sauce.",
      why: "Timely.",
      source: "From the season",
      remix: "",
    },
    inspiration: { note: "", items: [] },
    handles: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "x".repeat(1200),
        wordsToAvoid: Array.from({ length: 20 }, () => "word".repeat(10)),
      },
    ],
    tones: ["Funny"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "Wear gloves.",
    mustInclude: "m".repeat(280),
    callToAction: "c".repeat(80),
    timing: "",
    angle: "a".repeat(400),
    keyMessage: "k".repeat(220),
    visualConcept: "A jar.",
    imagePrompt: "A jar.",
    variations: 1,
    pictureSource: "user_photo",
  });
  if (!parsed) throw new Error("fixture brief");
  return parsed;
}

test("the photo caption uses the standard text row and stays inside its token budget", () => {
  expect(PHOTO_CAPTION_ROW).toEqual({ assetType: "text", qualityTier: "standard" });
  const prices = readFileSync(join(import.meta.dirname, "../../supabase/migrations/20261204170000_named_model_prices.sql"), "utf8");
  expect(prices).toContain("'text',\n        'standard',\n        'anthropic/claude-sonnet-5.5'");
  const image = jpegInput(jpeg);
  if (!image) throw new Error("jpeg");
  const request = buildPhotoCaptionRequest({
    brief: brief(),
    handleIndex: 0,
    workspaceId,
    userId,
    image,
    retry: false,
  });
  expect(request.assetType).toBe("text");
  expect(request.qualityTier).toBe("standard");
  expect(request.images).toEqual([image]);
  expect(request.prompt.startsWith("Look at the attached photo")).toBe(true);
  expect(request.prompt).toContain("photo_fits_idea");
  expect(request.prompt).toContain("loosely related");
  expect(request.prompt).toContain("cat on a couch");
  expect(request.prompt).toContain("Key message:");
  expect(Array.from(request.prompt).length).toBeLessThanOrEqual(PHOTO_CAPTION_TEXT_BUDGET);
  expect(request.prompt).not.toContain(image.base64);
  expect(jpegInput(Uint8Array.from([1, 2, 3, 4]))).toBeNull();
  expect(photoCaptionCeilingUsd(0.0456, 0.00114)).toBeCloseTo(0.04674, 6);
  expect(photoCaptionCeilingUsd(Number.NaN, 0.00114)).toBeNull();
});
