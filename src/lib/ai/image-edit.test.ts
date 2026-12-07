import { expect, test } from "vitest";
import {
  IMAGE_EDIT_MODELS,
  editCallCeilingMicros,
  editModelFor,
  editorDifferenceNote,
  fluxRetryNote,
  inputImageReserveMicros,
  modelCanEdit,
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
  expect(editorDifferenceNote(flux, gpt)).toBe("Edited with FLUX. The original was made with GPT Image.");
  expect(editorDifferenceNote(flux, mai)).toBe("Edited with FLUX. The original was made with MAI.");
  expect(editorDifferenceNote(gpt, flux)).toBe("Edited with GPT Image. The original was made with FLUX.");
  expect(editorDifferenceNote(flux, flux)).toBe("");
  expect(fluxRetryNote([{ modelId: gpt, fallbackFromModelId: flux }])).toBe(
    "FLUX declined this edit, so GPT Image made it.",
  );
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
