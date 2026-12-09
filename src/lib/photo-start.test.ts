import { expect, test } from "vitest";
import type { GenerateRequest, GenerateResult } from "@/lib/ai/gateway";
import { parseCreativeBrief } from "@/lib/brief-schema";
import { makePost } from "@/lib/make-post";
import { buildPhotoCaptionRequest, jpegInput } from "@/lib/photo-caption";
import { PHOTO_NOTE_LONG, PHOTO_NOTE_MAX, PHOTO_NOTE_PLACEHOLDER, buildPhotoStartBrief, parsePhotoNote } from "@/lib/photo-start";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ideaId = "11111111-1111-4111-8111-111111111111";
const handleId = "22222222-2222-4222-8222-222222222222";
const postInputId = "33333333-3333-4333-8333-333333333333";
const note = "Cute little puppy I saw this morning.";

const photo = {
  kind: "upload" as const,
  fileName: "tailgate.jpg",
  shrunkPath: `${workspaceId}/${postInputId}/photo.jpg`,
  originalPath: `${workspaceId}/${postInputId}/original.jpg`,
  originalBucket: "post-photo-originals" as const,
  inspirationId: null,
};

function brief() {
  const built = buildPhotoStartBrief({
    ideaId,
    note,
    handles: [
      {
        id: handleId,
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "Short and warm.",
        wordsToAvoid: ["blessed"],
      },
    ],
    photo,
    tones: ["Warm"],
  });
  const parsed = parseCreativeBrief(built);
  if (!parsed) throw new Error("photo start brief did not parse");
  return parsed;
}

test("the note is one line, optional, and capped", () => {
  expect(parsePhotoNote("")).toEqual({ note: "" });
  expect(parsePhotoNote("   ")).toEqual({ note: "" });
  expect(parsePhotoNote(PHOTO_NOTE_PLACEHOLDER)).toEqual({ note: "" });
  expect(parsePhotoNote(`  ${PHOTO_NOTE_PLACEHOLDER}  `)).toEqual({ note: "" });
  expect(parsePhotoNote(`  ${note}  `)).toEqual({ note });
  expect(parsePhotoNote("two\nlines")).toEqual({ error: PHOTO_NOTE_LONG });
  expect(parsePhotoNote("a".repeat(PHOTO_NOTE_MAX + 1))).toEqual({ error: PHOTO_NOTE_LONG });
});

test("a photo start brief skips a picture and keeps the note for the caption", () => {
  const parsed = brief();
  expect(parsed.pictureSource).toBe("user_photo");
  expect(parsed.userPhoto).toEqual(photo);
  expect(parsed.variations).toBe(1);
  expect(parsed.imagePrompt).toBe("");
  expect(parsed.inspiration.note).toBe(note);
  expect(parsed.idea.hook).toBe(note);
  expect(parsed.keyMessage).toBe(note);
  expect(parsed.handles[0]?.learnedStyle).toBe("Short and warm.");
  const image = jpegInput(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]));
  if (!image) throw new Error("jpeg");
  const request = buildPhotoCaptionRequest({
    brief: parsed,
    handleIndex: 0,
    workspaceId,
    userId,
    image,
    retry: false,
  });
  expect(request.assetType).toBe("text");
  expect(request.qualityTier).toBe("standard");
  expect(request.prompt).toContain(`Note: ${note}`);
  expect(request.prompt).toContain(note);
  expect(request.prompt).not.toContain(PHOTO_NOTE_PLACEHOLDER);
  expect(request.prompt).toContain("Short and warm.");
  expect(request.prompt).toContain("Look at the attached photo");
  expect(request.prompt).not.toContain("photo_fits_idea");
  expect(request.images).toEqual([image]);
});

test("making the post writes a caption from the photo and does not call a picture model", async () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
  const sent: GenerateRequest[] = [];
  const made = await makePost({
    brief: brief(),
    workspaceId,
    userId,
    userPhoto: {
      bytes: jpeg,
      contentType: "image/jpeg",
      extension: "jpg",
      originalBucket: "post-photo-originals",
      originalPath: photo.originalPath,
    },
    generateImpl: async (request) => {
      sent.push(request);
      const result: GenerateResult = {
        generationId: "gen",
        modelId: "fixture/post",
        reply: JSON.stringify({
          caption: "Tailgate snacks in the parking lot.",
          hashtags: ["#giants"],
          altText: "A parking lot before the game.",
          onImageText: "",
          subject: "a tailgate",
        }),
        inputTokens: 3,
        outputTokens: 5,
        imageCount: null,
        costUsd: 0.01,
      };
      return result;
    },
    onCaption: async (caption) => {
      expect(caption.caption).toBe("Tailgate snacks in the parking lot.");
      expect(caption.hashtags).toEqual(["#giants"]);
    },
    onImage: async (image) => {
      expect(image.source).toBe("user_photo");
      expect(image.calls).toEqual([]);
    },
  });
  expect(made.complete).toBe(true);
  expect(sent.some((request) => request.assetType === "image")).toBe(false);
  expect(sent.some((request) => request.prompt.includes(note))).toBe(true);
  expect(sent.some((request) => request.prompt.startsWith("Look at the attached picture."))).toBe(true);
});