// Writes one sentence of alt text from the picture that was just saved.
// The call is the cheap text row, the same row as a picture-prompt rewrite.
// That row is a chat model. The gateway already sends attached photos to chat
// models, and it leaves the photo bytes out of the logged prompt.
// One photo is reserved as 1,600 prompt tokens. The words stay short so the
// reserve still fits that row's ceiling. generate() checks the monthly cap
// and writes the generations row. This file does not call OpenRouter itself.

import {
  CostCeilingError,
  SpendCapError,
  generate,
  type GenerateImageInput,
  type GenerateRequest,
  type GenerateResult,
} from "@/lib/ai/gateway";
import { IMAGE_PROMPT_ROW } from "@/lib/image-prompt";
import { pieceCall, type HistoryCall } from "@/lib/piece-calls";
import { POST_CAP_MESSAGE, POST_CAP_OFF_MESSAGE } from "@/lib/post-view";

const ALT_MAX = 500;
const HINT_MAX = 180;
const PLAIN_MIN = 8;

type GenerateFn = (request: GenerateRequest) => Promise<GenerateResult>;

export type PictureAlt = {
  altText: string;
  stale: boolean;
  calls: HistoryCall[];
  // Set when the call was refused before it ran, so a retry can say why.
  warning: string;
};

function clip(value: string, max: number): string {
  return Array.from(value).slice(0, max).join("");
}

export function altHintFrom(text: string): string {
  const stripped = text.replace(/Aspect ratio:\s*\S+/gi, " ");
  return clip(stripped.replace(/\s+/g, " ").trim(), HINT_MAX);
}

export function buildAltTextRequest(input: {
  workspaceId: string;
  userId: string;
  image: GenerateImageInput;
  hint: string;
  photoFileName?: string;
  photoPath?: string;
}): GenerateRequest {
  const hint = altHintFrom(input.hint);
  const lines = [
    "Look at the attached picture.",
    "Write alt text for someone who cannot see it.",
    "One short plain sentence. No markdown, no hashtags, and no quotation marks.",
    "Describe only what is visible. Do not start with Image of or Picture of.",
    "At most 200 characters.",
  ];
  const name = (input.photoFileName ?? "").replace(/\s+/g, " ").trim();
  const stored = (input.photoPath ?? "").trim();
  if (name && stored && !stored.includes("..")) {
    lines.push(`Photo file: ${name}`);
    lines.push(`Photo path: ${stored}`);
  }
  if (hint) lines.push(`Context: ${hint}`);
  return {
    workspaceId: input.workspaceId,
    userId: input.userId,
    assetType: IMAGE_PROMPT_ROW.assetType,
    qualityTier: IMAGE_PROMPT_ROW.qualityTier,
    prompt: lines.join("\n"),
    images: [input.image],
  };
}

export function parseAltText(reply: string): string | null {
  let text = reply.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text) as { altText?: unknown };
      if (typeof parsed.altText !== "string" || !parsed.altText.trim()) return null;
      text = parsed.altText.replace(/\s+/g, " ").trim();
    } catch {
      return null;
    }
  }
  text = text.replace(/^["'`]+|["'`]+$/g, "").trim();
  text = text.replace(/^(image of|picture of|photo of)\s+/i, "");
  const sentence = text.split(/(?<=[.!?])\s+/)[0] ?? text;
  const clipped = clip(sentence.trim(), ALT_MAX);
  if (Array.from(clipped).length < PLAIN_MIN) return null;
  return clipped;
}

function kept(previousAlt: string): string {
  return clip(previousAlt.replace(/\s+/g, " ").trim(), ALT_MAX);
}

function refused(error: unknown): string {
  if (error instanceof SpendCapError) {
    return /monthly cap is \$0/.test(error.message) ? POST_CAP_OFF_MESSAGE : POST_CAP_MESSAGE;
  }
  if (error instanceof CostCeilingError) return "The alt text would cost more than this model allows.";
  return "";
}

export async function describePicture(input: {
  workspaceId: string;
  userId: string;
  image: GenerateImageInput;
  previousAlt: string;
  hint: string;
  photoFileName?: string;
  photoPath?: string;
  generateImpl?: GenerateFn;
}): Promise<PictureAlt> {
  const request = buildAltTextRequest(input);
  const previous = kept(input.previousAlt);
  if (request.prompt.includes(input.image.base64)) {
    return { altText: previous, stale: true, calls: [], warning: "" };
  }
  try {
    const result = await (input.generateImpl ?? generate)(request);
    const calls = [pieceCall(result, request.prompt)];
    const alt = parseAltText(result.reply);
    if (!alt) return { altText: previous, stale: true, calls, warning: "" };
    return { altText: alt, stale: false, calls, warning: "" };
  } catch (error) {
    return { altText: previous, stale: true, calls: [], warning: refused(error) };
  }
}
