import { expect, test } from "vitest";
import { parseCreativeBrief } from "@/lib/brief-schema";
import { buildPhotoCaptionRequest, jpegInput } from "@/lib/photo-caption";
import {
  PHOTO_FIT_INSTRUCTION,
  briefForPhotoNote,
  callsWithPhotoFitChoice,
  captionBriefForChoice,
  parsePhotoFitsIdea,
  photoFitChoiceFromCalls,
  photoFitNoteFromTitle,
  photoFitNotice,
  photoFitsFromCalls,
} from "@/lib/photo-fit";
import { PHOTO_NOTE_MAX } from "@/lib/photo-start";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const postInputId = "33333333-3333-4333-8333-333333333333";
const jpeg = jpegInput(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]));

const photo = {
  kind: "upload" as const,
  fileName: "cat.jpg",
  shrunkPath: `${workspaceId}/${postInputId}/photo.jpg`,
  originalPath: `${workspaceId}/${postInputId}/original.jpg`,
  originalBucket: "post-photo-originals" as const,
  inspirationId: null,
};

function ideaBrief() {
  const parsed = parseCreativeBrief({
    idea: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Football tailgate",
      hook: "Bring the cooler.",
      why: "Game day.",
      source: "From the season",
      remix: "",
    },
    inspiration: { note: "", items: [] },
    handles: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "Short and warm.",
        wordsToAvoid: [],
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        name: "@dave.writes",
        platform: "X",
        learnedStyle: "Short.",
        wordsToAvoid: [],
      },
    ],
    tones: ["Warm"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "",
    mustInclude: "",
    callToAction: "",
    timing: "",
    angle: "The parking lot is the party.",
    keyMessage: "Show up before kickoff.",
    visualConcept: "A crowded lot.",
    imagePrompt: "A crowded parking lot.",
    variations: 1,
    pictureSource: "user_photo",
    userPhoto: photo,
  });
  if (!parsed) throw new Error("fixture brief");
  return parsed;
}

test("a messy photo_fits_idea value counts as a fit, and only a clear false does not", () => {
  expect(parsePhotoFitsIdea('{"caption":"Hi","photo_fits_idea":false}')).toBe(false);
  expect(parsePhotoFitsIdea('{"photo_fits_idea":"false"}')).toBe(false);
  expect(parsePhotoFitsIdea('{"photoFitsIdea":false}')).toBe(false);
  expect(parsePhotoFitsIdea("```json\n{\"photo_fits_idea\": false}\n```")).toBe(false);
  expect(parsePhotoFitsIdea("photo_fits_idea: false")).toBe(false);
  expect(parsePhotoFitsIdea('{"photo_fits_idea":true}')).toBe(true);
  expect(parsePhotoFitsIdea('{"photo_fits_idea":"true"}')).toBe(true);
  expect(parsePhotoFitsIdea('{"caption":"Hi there, friends."}')).toBe(true);
  expect(parsePhotoFitsIdea('{"photo_fits_idea":"maybe"}')).toBe(true);
  expect(parsePhotoFitsIdea('{"photo_fits_idea":null}')).toBe(true);
  expect(parsePhotoFitsIdea("The grill is going and the lot is full.")).toBe(true);
  expect(parsePhotoFitsIdea(PHOTO_FIT_INSTRUCTION)).toBe(true);
  expect(photoFitsFromCalls([{ photoFit: { fits: false } }])).toBe(false);
  expect(photoFitsFromCalls([{ modelId: "fixture", prompt: "caption" }])).toBe(true);
  expect(photoFitsFromCalls(null)).toBe(true);
});

test("the idea-flow photo prompt asks for a lenient fit, and a photo-first brief does not", () => {
  if (!jpeg) throw new Error("jpeg");
  const brief = ideaBrief();
  const driving = buildPhotoCaptionRequest({
    brief,
    handleIndex: 0,
    workspaceId,
    userId,
    image: jpeg,
    retry: false,
  });
  expect(driving.prompt).toContain("photo_fits_idea");
  expect(driving.prompt).toContain("clearly has nothing to do");
  expect(driving.prompt).toContain("loosely related");
  expect(driving.prompt).toContain("cat on a couch");
  expect(driving.prompt).toContain("If you are unsure, set photo_fits_idea to true.");
  const second = buildPhotoCaptionRequest({
    brief,
    handleIndex: 1,
    workspaceId,
    userId,
    image: jpeg,
    retry: false,
  });
  expect(second.prompt).not.toContain("photo_fits_idea");
  const placeholderBrief = captionBriefForChoice(brief, "photo", "Giants tailgate with my daughter");
  const placeholderPrompt = buildPhotoCaptionRequest({
    brief: placeholderBrief,
    handleIndex: 0,
    workspaceId,
    userId,
    image: jpeg,
    retry: false,
  });
  expect(placeholderPrompt.prompt).toContain("Note: none");
  expect(placeholderPrompt.prompt).not.toContain("Giants tailgate with my daughter");
  const switched = captionBriefForChoice(brief, "photo", "Cute little puppy I saw this morning.");
  const fromPhoto = buildPhotoCaptionRequest({
    brief: switched,
    handleIndex: 0,
    workspaceId,
    userId,
    image: jpeg,
    photoFileName: "watch.jpg",
    photoPath: `${workspaceId}/33333333-3333-4333-8333-333333333333/picture.jpg`,
    retry: false,
  });
  expect(fromPhoto.prompt).toContain("Cute little puppy I saw this morning.");
  expect(fromPhoto.prompt).toContain("Photo file: watch.jpg");
  expect(fromPhoto.prompt).toContain("Short and warm.");
  expect(fromPhoto.prompt).not.toContain("photo_fits_idea");
  expect(fromPhoto.prompt).not.toContain("The parking lot is the party.");
  expect(fromPhoto.prompt).not.toContain("Show up before kickoff.");
});

test("the warning is only a clear mismatch that has not been chosen yet", () => {
  const base = {
    pictureSource: "user_photo" as const,
    ideaSource: "From the season",
    choice: "open" as const,
    fits: false,
    ideaTitle: "Football tailgate",
    costHeading: "Up to $0.05 per version",
  };
  expect(photoFitNotice(base)?.note).toBe("Football tailgate");
  expect(photoFitNotice({ ...base, fits: true })).toBeNull();
  expect(photoFitNotice({ ...base, choice: "kept" })).toBeNull();
  expect(photoFitNotice({ ...base, choice: "photo" })).toBeNull();
  expect(photoFitNotice({ ...base, ideaSource: "From my photo" })).toBeNull();
  expect(photoFitNotice({ ...base, pictureSource: "ai" })).toBeNull();
  expect(photoFitNoteFromTitle(`${"A".repeat(PHOTO_NOTE_MAX)}BC`)).toHaveLength(PHOTO_NOTE_MAX);
  expect(briefForPhotoNote(ideaBrief(), "a".repeat(PHOTO_NOTE_MAX + 1))).toBeNull();
  const kept = callsWithPhotoFitChoice([{ referencePhotos: [] }], "kept");
  expect(photoFitChoiceFromCalls(kept)).toEqual({ choice: "kept", note: "" });
  expect(kept[0]).toEqual({ referencePhotos: [] });
  const ignored = callsWithPhotoFitChoice(kept, "photo", "Giants tailgate with my daughter");
  expect(photoFitChoiceFromCalls(ignored)).toEqual({ choice: "photo", note: "" });
  const written = callsWithPhotoFitChoice(kept, "photo", "Cute little puppy I saw this morning.");
  expect(photoFitChoiceFromCalls(written)).toEqual({ choice: "photo", note: "Cute little puppy I saw this morning." });
  expect(written.some((item) => item && typeof item === "object" && "referencePhotos" in item)).toBe(true);
});
