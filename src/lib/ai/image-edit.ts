// Models allowed to edit a picture in place.
// Remove one line from IMAGE_EDIT_MODELS to stop using that model for edits
// and for an edit's moderation fallback. Checked 2026-12-07: FLUX and GPT Image
// accept an input image and return an image.
// MAI-Image 2.7 is not an editor. On the owner's test it redrew the whole scene,
// so it is not on this list. No edit path may call it.
// Input prices, same day, from the image-model endpoint listing and the
// general model endpoint listing:
//   GPT Image input_image and prompt $0.000008 / token (no image_token)
//   FLUX lists no input line. Its image_token rate,
//   $0.00000179640718562874 / token, stands in for that missing line.
// One picture is reserved as 1,600 tokens, then 25 percent, the same margin
// as the image-draft ceiling. The bytes themselves are not priced.
// The notes edit always starts on FLUX. Precise edit goes straight to GPT Image.
// A model that cannot edit is switched to FLUX, never to MAI.

import type { QualityTier } from "./models";

export const IMAGE_EDIT_MODELS = [
  "black-forest-labs/flux-3-1-image",
  "openai/gpt-image-2.6-sunburst",
] as const;

export type ImageEditModelId = (typeof IMAGE_EDIT_MODELS)[number];

export const DEFAULT_IMAGE_EDITOR: { modelId: ImageEditModelId; qualityTier: QualityTier } = {
  modelId: "black-forest-labs/flux-3-1-image",
  qualityTier: "draft",
};

export const PRECISE_IMAGE_EDITOR: { modelId: ImageEditModelId; qualityTier: QualityTier } = {
  modelId: "openai/gpt-image-2.6-sunburst",
  qualityTier: "best",
};

// Kept for callers that still say "the preferred editor". That editor is FLUX.
export const PREFERRED_IMAGE_EDITOR = DEFAULT_IMAGE_EDITOR;

const EDIT_TIER: Record<ImageEditModelId, QualityTier> = {
  "openai/gpt-image-2.6-sunburst": "best",
  "black-forest-labs/flux-3-1-image": "draft",
};

const EDIT_LABEL: Record<ImageEditModelId, string> = {
  "openai/gpt-image-2.6-sunburst": "GPT Image 2.6 Sunburst",
  "black-forest-labs/flux-3-1-image": "FLUX 3.1 Image",
};

const SHORT_NAME: Record<string, string> = {
  "black-forest-labs/flux-3-1-image": "FLUX",
  "openai/gpt-image-2.6-sunburst": "GPT Image",
  "microsoft/mai-image-2.7": "MAI",
};

// dollars per token = numerator / denominator
const INPUT_IMAGE_RATE: Record<ImageEditModelId, { num: bigint; den: bigint }> = {
  "openai/gpt-image-2.6-sunburst": { num: BigInt(8), den: BigInt(1_000_000) },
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

export function pictureModelName(modelId: string): string {
  return SHORT_NAME[modelId] ?? editModelLabel(modelId);
}

export function editTierFor(modelId: string): QualityTier | null {
  if (!modelCanEdit(modelId)) return null;
  return EDIT_TIER[modelId as ImageEditModelId];
}

// The current model when it can edit. Otherwise FLUX, the default editor.
// MAI cannot edit, so this never returns it.
export function editModelFor(currentModelId: string): EditModelChoice {
  if (modelCanEdit(currentModelId)) {
    const modelId = currentModelId as ImageEditModelId;
    return { modelId, qualityTier: EDIT_TIER[modelId], switched: false };
  }
  return {
    modelId: DEFAULT_IMAGE_EDITOR.modelId,
    qualityTier: DEFAULT_IMAGE_EDITOR.qualityTier,
    switched: true,
  };
}

// Hint under the notes box, before the click. It describes the edit that
// will run, not the picture already on screen.
export function editorDifferenceNote(editorModelId: string, pictureModelId: string): string {
  const picture = pictureModelId.trim();
  if (!picture || picture === editorModelId) return "";
  return `This edit will use ${pictureModelName(editorModelId)}. This picture was made with ${pictureModelName(picture)}.`;
}

export const EDITED_WITH_FLUX = "Edited with FLUX.";
export const FLUX_RETRY_NOTE = "FLUX declined this edit, so GPT Image made it.";

const EDIT_INSTRUCTION = "Change only what this note says";

// The note that belongs to one saved picture: who made that version.
// A first picture, or a redo that was not an edit, has no note.
const ALT_READ = "Look at the attached picture.";

// The alt-text read is stored with the picture so its cost is counted.
// It is not the call that made the picture.
export function isPictureAltCall(call: { prompt?: string }): boolean {
  return (call.prompt ?? "").startsWith(ALT_READ);
}

export function versionMakerNote(
  calls: readonly { modelId: string; prompt?: string; refused?: boolean; fallbackFromModelId?: string }[],
): string {
  const pictureCalls = calls.filter((call) => !isPictureAltCall(call));
  const retry = fluxRetryNote(pictureCalls);
  if (retry) return retry;
  const success = [...pictureCalls].reverse().find((call) => call.modelId.trim() && !call.refused);
  if (!success || success.modelId !== DEFAULT_IMAGE_EDITOR.modelId) return "";
  const edited = pictureCalls.some((call) => (call.prompt ?? "").includes(EDIT_INSTRUCTION));
  return edited ? EDITED_WITH_FLUX : "";
}

export function fluxRetryNote(
  calls: readonly { modelId: string; prompt?: string; refused?: boolean; fallbackFromModelId?: string }[],
): string {
  const pictureCalls = calls.filter((call) => !isPictureAltCall(call));
  const success = [...pictureCalls].reverse().find((call) => call.modelId.trim() && !call.refused);
  if (!success || success.modelId !== PRECISE_IMAGE_EDITOR.modelId) return "";
  const fluxDeclined =
    success.fallbackFromModelId === DEFAULT_IMAGE_EDITOR.modelId ||
    calls.some((call) => call.refused === true && call.modelId === DEFAULT_IMAGE_EDITOR.modelId);
  return fluxDeclined ? FLUX_RETRY_NOTE : "";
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
