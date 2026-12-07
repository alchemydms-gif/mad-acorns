// Rewrites only the picture prompt, and only after an edit that changes it.
// The first brief uses the top text tier and writes this prompt in that same call.
// An edit uses the cheap text tier, the same tier as remix and more like this.
// generate() checks the monthly cap before the provider call and logs the call.
// The model id stays in model_configs. This file does not name one.

import { generate, type GenerateRequest, type GenerateResult } from "@/lib/ai/gateway";
import { BriefSchemaError, IMAGE_PROMPT_MAX, parseImagePrompt, type CreativeBrief } from "@/lib/brief-schema";
import { composeImagePrompt, pictureAspectRatio } from "@/lib/platform-norms";

export const IMAGE_PROMPT_ROW = { assetType: "text" as const, qualityTier: "draft" as const };

// Fields the picture prompt is written from. The one picture shape is appended
// in code, so a handle change or a shape change does not call a model.
// pictureDirection is the owner's own words. When it is set, it wins over the
// model's own choices. The aspect-ratio line is still added only by composeImagePrompt.
export const IMAGE_PROMPT_INPUTS = ["visualConcept", "look", "postType", "keyMessage", "pictureDirection"] as const;

// The cheap text row reserves its whole ceiling at 4,000 characters.
const REQUEST_MAX = 4000;

type GenerateFn = (request: GenerateRequest) => Promise<GenerateResult>;

export function imagePromptNeedsRewrite(before: CreativeBrief, after: CreativeBrief): boolean {
  return IMAGE_PROMPT_INPUTS.some((key) => before[key] !== after[key]);
}

export function buildImagePromptRequest(input: {
  brief: CreativeBrief;
  workspaceId: string;
  userId: string;
  retry: boolean;
}): GenerateRequest {
  const brief = input.brief;
  const body = [
    "Write the picture prompt for one social image. Return JSON only, no markdown.",
    '{"imagePrompt":""}',
    "imagePrompt covers the subject, the setting, the composition, the lighting, and the style.",
    "If words belong on the image, keep them to six words or fewer. Otherwise say there are no words on the image.",
    "The picture direction is the owner's own words. When it is set, it wins over the look, the visual concept, the key message, and any choice you would make yourself. Follow it in the picture prompt.",
    "Do not mention aspect ratio. The app adds it.",
    `Look: ${brief.look || "not set"}.`,
    `Post type: ${brief.postType || "not set"}.`,
    `Visual concept: ${brief.visualConcept || "not set"}.`,
    `Key message: ${brief.keyMessage || "not set"}.`,
    `Picture direction: ${brief.pictureDirection || "(not set)"}`,
    `At most ${IMAGE_PROMPT_MAX} characters.`,
  ].join("\n");
  const prefix = input.retry ? "Your previous reply was not valid JSON. Return only the JSON object.\n" : "";
  return {
    workspaceId: input.workspaceId,
    userId: input.userId,
    assetType: IMAGE_PROMPT_ROW.assetType,
    qualityTier: IMAGE_PROMPT_ROW.qualityTier,
    prompt: (prefix + body).slice(0, REQUEST_MAX),
  };
}

export async function rewriteImagePrompt(input: {
  brief: CreativeBrief;
  workspaceId: string;
  userId: string;
  generateImpl?: GenerateFn;
}): Promise<string> {
  const call = input.generateImpl ?? generate;
  const once = async (retry: boolean) => parseImagePrompt((await call(buildImagePromptRequest({ ...input, retry }))).reply);
  try {
    return await once(false);
  } catch (error) {
    if (!(error instanceof BriefSchemaError)) throw error;
  }
  return once(true);
}

export async function imagePromptForSavedEdit(input: {
  before: CreativeBrief;
  after: CreativeBrief;
  workspaceId: string;
  userId: string;
  generateImpl?: GenerateFn;
}): Promise<string> {
  const written = imagePromptNeedsRewrite(input.before, input.after)
    ? await rewriteImagePrompt({
        brief: input.after,
        workspaceId: input.workspaceId,
        userId: input.userId,
        generateImpl: input.generateImpl,
      })
    : input.after.imagePrompt;
  return composeImagePrompt(written, pictureAspectRatio(input.after));
}
