// Models allowed to edit a picture in place.
// Remove one line from IMAGE_EDIT_MODELS to stop using that model for edits
// and for an edit's moderation fallback. Checked 2026-12-07: each of these
// accepts an input image and returns an image.
// Input prices, same day, from the image-model endpoint listing and the
// general model endpoint listing:
//   GPT Image input_image and prompt $0.000008 / token (no image_token)
//   MAI-Image input_image $0.000008 / token. Its image_token rate is the
//   output price, so the edit uses the input_image rate.
//   FLUX lists no input line. Its image_token rate,
//   $0.00000179640718562874 / token, stands in for that missing line.
// One picture is reserved as 1,600 tokens, then 25 percent, the same margin
// as the image-draft ceiling. The bytes themselves are not priced.

import type { QualityTier } from "./models";

export const IMAGE_EDIT_MODELS = [
  "openai/gpt-image-2.6-sunburst",
  "microsoft/mai-image-2.7",
  "black-forest-labs/flux-3-1-image",
] as const;

export type ImageEditModelId = (typeof IMAGE_EDIT_MODELS)[number];

export const PREFERRED_IMAGE_EDITOR: { modelId: ImageEditModelId; qualityTier: QualityTier } = {
  modelId: "openai/gpt-image-2.6-sunburst",
  qualityTier: "best",
};

const EDIT_TIER: Record<ImageEditModelId, QualityTier> = {
  "openai/gpt-image-2.6-sunburst": "best",
  "microsoft/mai-image-2.7": "standard",
  "black-forest-labs/flux-3-1-image": "draft",
};

const EDIT_LABEL: Record<ImageEditModelId, string> = {
  "openai/gpt-image-2.6-sunburst": "GPT Image 2.6 Sunburst",
  "microsoft/mai-image-2.7": "MAI-Image 2.7",
  "black-forest-labs/flux-3-1-image": "FLUX 3.1 Image",
};

// dollars per token = numerator / denominator
const INPUT_IMAGE_RATE: Record<ImageEditModelId, { num: bigint; den: bigint }> = {
  "openai/gpt-image-2.6-sunburst": { num: BigInt(8), den: BigInt(1_000_000) },
  "microsoft/mai-image-2.7": { num: BigInt(8), den: BigInt(1_000_000) },
  "black-forest-labs/flux-3-1-image": {
    num: BigInt("179640718562874"),
    den: BigInt("100000000000000000000"),
  },
};

// Highest listed input rate. Used when the model id is not in the table,
// so an unknown editor is not reserved at $0.
const SAFE_INPUT_RATE = { num: BigInt(8), den: BigInt(1_000_000) };
const INPUT_IMAGE_TOKENS = BigInt(1600);
const MARGIN_NUM = BigInt(5);
const MARGIN_DEN = BigInt(4);
const MICRO = BigInt(1_000_000);

export type EditModelChoice = {
  modelId: string;
  qualityTier: QualityTier;
  switched: boolean;
};

export function modelCanEdit(modelId: string): boolean {
  return (IMAGE_EDIT_MODELS as readonly string[]).includes(modelId);
}

export function editModelLabel(modelId: string): string {
  if (modelCanEdit(modelId)) return EDIT_LABEL[modelId as ImageEditModelId];
  return modelId;
}

export function editTierFor(modelId: string): QualityTier | null {
  if (!modelCanEdit(modelId)) return null;
  return EDIT_TIER[modelId as ImageEditModelId];
}

// The current model when it can edit. Otherwise the preferred editor, GPT Image on the best row.
export function editModelFor(currentModelId: string): EditModelChoice {
  if (modelCanEdit(currentModelId)) {
    const modelId = currentModelId as ImageEditModelId;
    return { modelId, qualityTier: EDIT_TIER[modelId], switched: false };
  }
  return {
    modelId: PREFERRED_IMAGE_EDITOR.modelId,
    qualityTier: PREFERRED_IMAGE_EDITOR.qualityTier,
    switched: true,
  };
}

export function editSwitchNote(usedModelId: string, fromModelId: string): string {
  return `Edited by ${editModelLabel(usedModelId)} because ${editModelLabel(fromModelId)} cannot edit a picture.`;
}

export function inputImageReserveMicros(modelId: string, imageCount: number): number {
  if (!Number.isInteger(imageCount) || imageCount <= 0) return 0;
  const rate = modelCanEdit(modelId) ? INPUT_IMAGE_RATE[modelId as ImageEditModelId] : SAFE_INPUT_RATE;
  const numerator = INPUT_IMAGE_TOKENS * BigInt(imageCount) * rate.num * MARGIN_NUM * MICRO;
  const denominator = rate.den * MARGIN_DEN;
  return Number((numerator + denominator - BigInt(1)) / denominator);
}

export function editCallCeilingMicros(rowCeilingMicros: number, modelId: string, imageCount: number): number {
  return rowCeilingMicros + inputImageReserveMicros(modelId, imageCount);
}
