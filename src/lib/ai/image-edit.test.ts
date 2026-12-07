import { expect, test } from "vitest";
import {
  IMAGE_EDIT_MODELS,
  editCallCeilingMicros,
  editModelFor,
  editModelLabel,
  editSwitchNote,
  inputImageReserveMicros,
  modelCanEdit,
} from "./image-edit";

test("the edit list starts with the three picture models and prefers GPT Image", () => {
  expect(IMAGE_EDIT_MODELS).toEqual([
    "openai/gpt-image-2.6-sunburst",
    "microsoft/mai-image-2.7",
    "black-forest-labs/flux-3-1-image",
  ]);
  for (const modelId of IMAGE_EDIT_MODELS) {
    expect(modelCanEdit(modelId)).toBe(true);
    expect(editModelFor(modelId)).toMatchObject({ modelId, switched: false });
  }
  expect(editModelFor("openai/gpt-image-2.6-sunburst").qualityTier).toBe("best");
  expect(editModelFor("microsoft/mai-image-2.7").qualityTier).toBe("standard");
  expect(editModelFor("black-forest-labs/flux-3-1-image").qualityTier).toBe("draft");
});

test("editModelFor switches a model that cannot edit to GPT Image", () => {
  expect(modelCanEdit("vendor/painter")).toBe(false);
  expect(editModelFor("vendor/painter")).toEqual({
    modelId: "openai/gpt-image-2.6-sunburst",
    qualityTier: "best",
    switched: true,
  });
  expect(editSwitchNote("openai/gpt-image-2.6-sunburst", "vendor/painter")).toBe(
    "Edited by GPT Image 2.6 Sunburst because vendor/painter cannot edit a picture.",
  );
  expect(editModelLabel("microsoft/mai-image-2.7")).toBe("MAI-Image 2.7");
});

test("an edit reserves the listed input-image price plus a quarter", () => {
  expect(inputImageReserveMicros("openai/gpt-image-2.6-sunburst", 1)).toBe(16_000);
  expect(inputImageReserveMicros("microsoft/mai-image-2.7", 1)).toBe(16_000);
  expect(inputImageReserveMicros("black-forest-labs/flux-3-1-image", 1)).toBe(3_593);
  expect(inputImageReserveMicros("vendor/painter", 1)).toBe(16_000);
  expect(inputImageReserveMicros("openai/gpt-image-2.6-sunburst", 0)).toBe(0);
  expect(editCallCeilingMicros(150_000, "openai/gpt-image-2.6-sunburst", 1)).toBe(166_000);
  expect(editCallCeilingMicros(70_000, "microsoft/mai-image-2.7", 1)).toBe(86_000);
  expect(editCallCeilingMicros(9_375, "black-forest-labs/flux-3-1-image", 1)).toBe(12_968);
});
