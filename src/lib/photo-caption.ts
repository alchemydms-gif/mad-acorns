// A photo post's caption is one text call that also sees the shrunk JPEG.
// The row is the standard text tier. Its model id and ceiling live in model_configs.
// The cheap text tier cannot hold a caption prompt plus the photo's token reserve,
// so this call does not use that row. The 25 MB original is never attached.
// An AI-picture caption does not come through here and does not send a photo.

import { Buffer } from "node:buffer";
import type { GenerateImageInput, GenerateRequest } from "@/lib/ai/gateway";
import type { BriefHandle, CreativeBrief } from "@/lib/brief-schema";
import { IMAGE_PROMPT_ROW } from "@/lib/image-prompt";
import { PHOTO_FIT_INSTRUCTION, asksPhotoFit } from "@/lib/photo-fit";
import { PHOTO_NOTE_PLACEHOLDER, PHOTO_START_SOURCE } from "@/lib/photo-start";
import { compileCaptionPrompt, type KeptPostExamples } from "@/lib/prompt-compiler";
import { captionNorm } from "@/lib/platform-norms";
import { isJpeg } from "@/lib/user-photo";

export const PHOTO_CAPTION_ROW = { assetType: "text" as const, qualityTier: "standard" as const };

// text/standard allows 8,000 prompt tokens before its output reservation.
// The gateway counts one attached photo as 1,600 of those tokens.
export const PHOTO_CAPTION_TOKEN_BUDGET = 8_000;
export const PHOTO_IMAGE_TOKENS = 1_600;
export const PHOTO_CAPTION_TEXT_BUDGET = PHOTO_CAPTION_TOKEN_BUDGET - PHOTO_IMAGE_TOKENS;

const NO_KEPT_POSTS: KeptPostExamples = [];

const PHOTO_LINE =
  "Look at the attached photo. Write the caption so it fits what is actually visible in that photo, and follow the brief.";

/** The note that belongs to this photo post. The placeholder example is never a note. */
export function attachedPhotoNote(brief: CreativeBrief): string {
  const raw =
    brief.idea.source === PHOTO_START_SOURCE
      ? brief.inspiration.note
      : brief.keyMessage || brief.mustInclude || brief.inspiration.note;
  const note = raw.replace(/\s+/g, " ").trim();
  if (!note || note === PHOTO_NOTE_PLACEHOLDER) return "";
  return note;
}

/**
 * A photo-first caption. The open post's idea, angle, and earlier brief
 * fields are not included, even if they are still sitting on the brief object.
 */
export function compilePhotoStartCaption(brief: CreativeBrief, handle: BriefHandle): string {
  const norm = captionNorm(handle.platform);
  const note = attachedPhotoNote(brief);
  const lines = [
    `Write one caption for ${handle.name} on ${handle.platform}.`,
    `Length: at most ${norm.captionCharacters} characters.`,
    `Hashtags: ${norm.hashtags}`,
  ];
  if (norm.extra) lines.push(norm.extra);
  lines.push(
    `Learned style: ${handle.learnedStyle.replace(/\s+/g, " ").trim() || "plain and friendly"}.`,
    `Words to avoid: ${handle.wordsToAvoid.map((word) => word.replace(/\s+/g, " ").trim()).filter(Boolean).join(", ") || "none"}.`,
    `Note: ${note || "none"}.`,
  );
  return lines.join("\n");
}

export function photoIdentityLines(fileName: string, path: string): string[] {
  const name = fileName.replace(/\s+/g, " ").trim();
  const stored = path.trim();
  if (!name || !stored || stored.includes("..")) return [];
  return [`Photo file: ${name}`, `Photo path: ${stored}`];
}

const INSTRUCTION = [
  "Return JSON only, no markdown.",
  '{"caption":"","hashtags":[],"altText":""}',
  "caption is the post text without a trailing hashtag line, within the length below.",
  "hashtags is the list of tags, each starting with #, within the count below.",
  "altText is one short sentence describing only what is visible in the photo.",
  "Follow this brief:",
].join("\n");

const DRIVING_INSTRUCTION = [
  "Return JSON only, no markdown.",
  '{"caption":"","hashtags":[],"altText":"","onImageText":"","subject":""}',
  "caption is the post text without a trailing hashtag line, within the length below.",
  "hashtags is the list of tags, each starting with #, within the count below.",
  "altText is one short sentence describing only what is visible in the photo.",
  "onImageText is the exact short text that must appear on the picture, or an empty string if the picture should have no text.",
  "subject is the main thing in the photo, in a few words.",
  "Do not mention onImageText or subject inside the caption.",
  "Follow this brief:",
].join("\n");

const DRIVING_FIT_JSON = '{"caption":"","hashtags":[],"altText":"","onImageText":"","subject":"","photo_fits_idea":true}';

function clip(value: string, max: number): string {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  return chars.slice(0, max).join("");
}

export function jpegInput(bytes: Uint8Array): GenerateImageInput | null {
  if (!isJpeg(bytes) || bytes.byteLength < 4) return null;
  return { mediaType: "image/jpeg", base64: Buffer.from(bytes).toString("base64") };
}

export function photoCaptionCeilingUsd(visionUsd: number, altUsd: number): number | null {
  if (!Number.isFinite(visionUsd) || !Number.isFinite(altUsd) || visionUsd < 0 || altUsd < 0) return null;
  return (Math.round(visionUsd * 1_000_000) + Math.round(altUsd * 1_000_000)) / 1_000_000;
}

export function buildPhotoCaptionRequest(input: {
  brief: CreativeBrief;
  handleIndex: number;
  workspaceId: string;
  userId: string;
  image: GenerateImageInput;
  retry: boolean;
  photoFileName?: string;
  photoPath?: string;
}): GenerateRequest {
  const handle = input.brief.handles[input.handleIndex];
  const photoStart = input.brief.idea.source === PHOTO_START_SOURCE;
  const compiled = photoStart
    ? handle
      ? compilePhotoStartCaption(input.brief, handle)
      : ""
    : handle
      ? compileCaptionPrompt(input.brief, handle, NO_KEPT_POSTS)
      : "";
  const askFit = !photoStart && input.handleIndex === 0 && asksPhotoFit(input.brief);
  const instruction = askFit
    ? `${DRIVING_INSTRUCTION.replace(
        '{"caption":"","hashtags":[],"altText":"","onImageText":"","subject":""}',
        DRIVING_FIT_JSON,
      )}\n${PHOTO_FIT_INSTRUCTION}`
    : input.handleIndex === 0
      ? DRIVING_INSTRUCTION
      : INSTRUCTION;
  const prefix = input.retry ? "Your previous reply was not valid JSON. Return only the JSON object.\n" : "";
  const note = attachedPhotoNote(input.brief);
  const identity = photoIdentityLines(input.photoFileName ?? "", input.photoPath ?? "");
  const prompt = clip(
    `${prefix}${PHOTO_LINE}\nNote: ${note || "none"}\n${identity.length > 0 ? `${identity.join("\n")}\n` : ""}${instruction}\n${compiled}`,
    PHOTO_CAPTION_TEXT_BUDGET,
  );
  return {
    workspaceId: input.workspaceId,
    userId: input.userId,
    assetType: PHOTO_CAPTION_ROW.assetType,
    qualityTier: PHOTO_CAPTION_ROW.qualityTier,
    prompt,
    images: [input.image],
  };
}

export const PHOTO_ALT_ROW = IMAGE_PROMPT_ROW;
