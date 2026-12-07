import { expect, test } from "vitest";
import {
  IMAGE_EDIT_MODELS,
  editCallCeilingMicros,
  editModelFor,
  EDITED_WITH_FLUX,
  editorDifferenceNote,
  fluxRetryNote,
  inputImageReserveMicros,
  modelCanEdit,
  versionMakerNote,
} from "./image-edit";

const flux = "black-forest-labs/flux-3-1-image";
const gpt = "openai/gpt-image-2.6-sunburst";
const mai = "microsoft/mai-image-2.7";

test("the edit list is FLUX and GPT Image, and MAI is not an editor", () => {
  expect(IMAGE_EDIT_MODELS).toEqual([flux, gpt]);
  expect(modelCanEdit(mai)).toBe(false);
  expect(IMAGE_EDIT_MODELS.join(" ")).not.toContain("mai-image");
  for (const modelId of IMAGE_EDIT_MODELS) {
    expect(modelCanEdit(modelId)).toBe(true);
    expect(editModelFor(modelId)).toMatchObject({ modelId, switched: false });
  }
  expect(editModelFor(flux).qualityTier).toBe("draft");
  expect(editModelFor(gpt).qualityTier).toBe("best");
});

test("editModelFor switches a model that cannot edit, including MAI, to FLUX", () => {
  expect(modelCanEdit("vendor/painter")).toBe(false);
  expect(editModelFor("vendor/painter")).toEqual({
    modelId: flux,
    qualityTier: "draft",
    switched: true,
  });
  expect(editModelFor(mai)).toEqual({
    modelId: flux,
    qualityTier: "draft",
    switched: true,
  });
  expect(editorDifferenceNote(flux, gpt)).toBe("This edit will use FLUX. This picture was made with GPT Image.");
  expect(editorDifferenceNote(flux, mai)).toBe("This edit will use FLUX. This picture was made with MAI.");
  expect(editorDifferenceNote(flux, flux)).toBe("");
  expect(editorDifferenceNote(flux, "")).toBe("");
  const decline = [{ modelId: gpt, fallbackFromModelId: flux, prompt: "make it blue. Change only what this note says." }];
  expect(fluxRetryNote(decline)).toBe("FLUX declined this edit, so GPT Image made it.");
  expect(versionMakerNote(decline)).toBe("FLUX declined this edit, so GPT Image made it.");
  expect(versionMakerNote([{ modelId: flux, prompt: "navy. Change only what this note says." }])).toBe(EDITED_WITH_FLUX);
  expect(versionMakerNote([{ modelId: flux, prompt: "A glass jar. Aspect ratio: 4:5" }])).toBe("");
  const withAlt = [
    ...decline,
    { modelId: "anthropic/claude-haiku-5.5", prompt: "Look at the attached picture.\nContext: make it blue" },
  ];
  expect(versionMakerNote(withAlt)).toBe("FLUX declined this edit, so GPT Image made it.");
  expect(fluxRetryNote(withAlt)).toBe("FLUX declined this edit, so GPT Image made it.");
  expect(fluxRetryNote([{ modelId: flux }])).toBe("");
});

test("an edit reserves the listed input-image price plus a quarter", () => {
  expect(inputImageReserveMicros(gpt, 1)).toBe(16_000);
  expect(inputImageReserveMicros(mai, 1)).toBe(16_000);
  expect(inputImageReserveMicros(flux, 1)).toBe(3_593);
  expect(inputImageReserveMicros("vendor/painter", 1)).toBe(16_000);
  expect(inputImageReserveMicros(gpt, 0)).toBe(0);
  expect(editCallCeilingMicros(150_000, gpt, 1)).toBe(166_000);
  expect(editCallCeilingMicros(70_000, mai, 1)).toBe(86_000);
  expect(editCallCeilingMicros(9_375, flux, 1)).toBe(12_968);
});
