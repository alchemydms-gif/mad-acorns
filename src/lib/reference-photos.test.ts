import { expect, test } from "vitest";
import {
  CONSENT_MESSAGE,
  LIKENESS_LINE,
  PHOTO_OVER_CEILING_MESSAGE,
  SECOND_PERSON_MESSAGE,
  applyPhotoUses,
  attachReferenceImages,
  callsWithReferencePhotos,
  choosePhotoUse,
  modelAcceptsReferenceImages,
  photoSetupLine,
  photosForModel,
  postPhotoProblem,
  referenceCallMicros,
  referencePhotosFromCalls,
  withLikenessLine,
} from "./reference-photos";

const gpt = "openai/gpt-image-2.6-sunburst";
const mai = "microsoft/mai-image-2.7";
const flux = "black-forest-labs/flux-3-1-image";
const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const inputId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const photoId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const otherId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function photo(patch: { id?: string; use?: "inspiration" | "likeness" | "exact"; consent?: boolean; fileName?: string } = {}) {
  const fileName = patch.fileName ?? "headshot.png";
  return {
    id: patch.id ?? photoId,
    path: `${workspaceId}/${inputId}/${fileName}`,
    fileName,
    contentType: "image/png" as const,
    use: patch.use ?? "inspiration",
    consent: patch.consent === true,
    base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ",
  };
}

test("four MAI photos stay under the 7 cent ceiling and a fifth does not", () => {
  expect(referenceCallMicros(mai, 0)).toBe(0);
  expect(referenceCallMicros(mai, 4)).toBe(66_000);
  expect(referenceCallMicros(mai, 4)).toBeLessThanOrEqual(70_000);
  expect(referenceCallMicros(mai, 5)).toBeGreaterThan(70_000);
  expect(referenceCallMicros(gpt, 4)).toBeLessThanOrEqual(150_000);
  expect(referenceCallMicros(gpt, 7)).toBeGreaterThan(150_000);
  expect(referenceCallMicros(mai, 4)).toBeGreaterThan(referenceCallMicros(mai, 1));
});

test("GPT Image and MAI accept reference photos, and other models do not", () => {
  expect(modelAcceptsReferenceImages(gpt)).toBe(true);
  expect(modelAcceptsReferenceImages(mai)).toBe(true);
  expect(modelAcceptsReferenceImages(flux)).toBe(false);
  expect(modelAcceptsReferenceImages("google/gemini-nano-banana-2.1")).toBe(false);
});

test("inspiration is sent without the likeness line, and keep likeness includes it", () => {
  const prompt = "A jar on a table. Aspect ratio: 4:5";
  const loose = attachReferenceImages({ prompt }, [photo()]);
  expect(loose.prompt).toBe(prompt);
  expect(loose.prompt).not.toContain(LIKENESS_LINE);
  expect(loose.images).toHaveLength(1);
  expect(loose.imageInput).toBe("reference");

  const likeness = attachReferenceImages({ prompt }, [photo({ use: "likeness", consent: true })]);
  expect(likeness.prompt).toContain(LIKENESS_LINE);
  expect(likeness.prompt.endsWith("Aspect ratio: 4:5")).toBe(true);
  expect(likeness.images).toHaveLength(1);
});

test("as-is and a likeness without permission never become model images", () => {
  const exact = photo({ use: "exact" });
  const missing = photo({ use: "likeness", consent: false });
  expect(photosForModel([exact, missing])).toEqual([]);
  const request = attachReferenceImages({ prompt: "A jar." }, [exact, missing]);
  expect(request.images).toBeUndefined();
  expect(request.prompt).not.toContain(LIKENESS_LINE);
});

test("a second likeness photo and a missing OK are blocked", () => {
  const first = { id: photoId, use: "likeness" as const, consent: true };
  const second = { id: otherId, use: "inspiration" as const, consent: false };
  expect(postPhotoProblem([first, { ...second, use: "likeness", consent: true }])).toBe(SECOND_PERSON_MESSAGE);
  expect(postPhotoProblem([{ ...first, consent: false }])).toBe(CONSENT_MESSAGE);
  expect(choosePhotoUse([first, second], otherId, "likeness")).toEqual({ error: SECOND_PERSON_MESSAGE });
  expect(postPhotoProblem([photo({ use: "inspiration" })])).toBe("");
});

test("the choice and the OK are saved, and a later read is the same photo", () => {
  const items = [
    { kind: "image" as const, label: "headshot.png", id: photoId, path: photo().path, contentType: "image/png" as const },
    { kind: "link" as const, label: "example.com" },
  ];
  const saved = applyPhotoUses(items, [{ id: photoId, use: "likeness", consent: true }]);
  if ("error" in saved) throw new Error(saved.error);
  expect(saved.items[0]).toMatchObject({ use: "likeness", consent: true });
  const calls = callsWithReferencePhotos([{ modelId: "x" }], [photo({ use: "likeness", consent: true })]);
  const read = referencePhotosFromCalls(calls);
  expect(read).toEqual([
    {
      id: photoId,
      path: photo().path,
      fileName: "headshot.png",
      contentType: "image/png",
      use: "likeness",
      consent: true,
    },
  ]);
  expect(JSON.stringify(calls)).not.toContain("iVBORw0KGgo");
  expect(photoSetupLine(read)).toBe("Photos used: headshot.png (Keep likeness).");
  expect(withLikenessLine("Hello", false)).toBe("Hello");
});

test("the over-ceiling message is the plain one", () => {
  expect(PHOTO_OVER_CEILING_MESSAGE).toMatch(/price limit/i);
  expect(PHOTO_OVER_CEILING_MESSAGE.toLowerCase()).not.toContain("gemini");
});
