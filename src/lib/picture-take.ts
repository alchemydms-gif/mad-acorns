// Redo picture asks the cheap text row for a new composition.
// That row is the same one Picture direction uses. generate() checks the
// monthly cap and writes the generations row. The model id stays in model_configs.
// The brief's stored picture prompt is not replaced. The caller sends the
// rewritten description, then the caption match, then one aspect-ratio line.
// A failed or refused rewrite falls back to the prompt already in hand plus
// one short line, so Redo still makes a picture.

import { randomInt } from "node:crypto";
import { generate, type GenerateRequest, type GenerateResult } from "@/lib/ai/gateway";
import { IMAGE_PROMPT_MAX } from "@/lib/brief-schema";
import { IMAGE_PROMPT_ROW } from "@/lib/image-prompt";
import { ASPECT_RATIO_MARK } from "@/lib/platform-norms";

const REQUEST_MAX = 4000;
const PRIOR_MAX = 3;
const PRIOR_CHARS = 500;
const CURRENT_CHARS = 1600;

export const DIFFERENT_COMPOSITION = "use a noticeably different composition than before";

export type PictureTakes = {
  lastPrompt: string;
  priorPrompts: readonly string[];
};

type GenerateFn = (request: GenerateRequest) => Promise<GenerateResult>;

type TakeInput = {
  workspaceId: string;
  userId: string;
  currentPrompt: string;
  priorPrompts: readonly string[];
  pictureDirection: string;
  onImageText: string;
  subject: string;
  appText?: boolean;
  generateImpl?: GenerateFn;
};

function clip(value: string, max: number): string {
  return Array.from(value).slice(0, max).join("");
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function jsonObject(reply: string): unknown | null {
  const trimmed = reply.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

function stripAspect(text: string): string {
  return text.replace(/\bAspect ratio:\s*[^.]{0,80}/gi, " ");
}

function stripMatch(text: string): string {
  return text
    .replace(/Text on the picture:[^.]*\./gi, " ")
    .replace(/Main subject:[^.]*\./gi, " ")
    .replace(new RegExp(`${DIFFERENT_COMPOSITION}\\.?`, "gi"), " ");
}

export function cleanPictureBody(value: string): string | null {
  const text = oneLine(stripMatch(stripAspect(value)));
  if (text.length < 20) return null;
  return clip(text, IMAGE_PROMPT_MAX);
}

export function parsePictureTake(reply: string): string | null {
  const parsed = jsonObject(reply);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const row = parsed as Record<string, unknown>;
    const value = row.imagePrompt ?? row.image_prompt ?? row.picturePrompt ?? row.prompt;
    return typeof value === "string" ? cleanPictureBody(value) : null;
  }
  const plain = reply.trim();
  if (!plain || plain.startsWith("{") || plain.startsWith("[")) return null;
  return cleanPictureBody(plain);
}

export function withPictureDirection(body: string, direction: string): string {
  const kept = oneLine(direction);
  if (!kept) return clip(body, IMAGE_PROMPT_MAX);
  if (body.toLowerCase().includes(kept.toLowerCase())) return clip(body, IMAGE_PROMPT_MAX);
  const suffix = ` ${kept}`;
  const room = IMAGE_PROMPT_MAX - Array.from(suffix).length;
  if (room < 20) return clip(`${kept}. ${body}`, IMAGE_PROMPT_MAX);
  return `${clip(body, room).trim()}${suffix}`;
}

function sameBody(next: string, previous: string): boolean {
  const left = cleanPictureBody(next) ?? oneLine(next).toLowerCase();
  const right = cleanPictureBody(previous) ?? oneLine(previous).toLowerCase();
  return left.length > 0 && left.toLowerCase() === right.toLowerCase();
}

export function buildPictureTakeRequest(input: TakeInput): GenerateRequest {
  const prior = input.priorPrompts.map(oneLine).filter(Boolean).slice(-PRIOR_MAX);
  const lines = [
    "Rewrite the picture prompt so the next picture is a clearly different take.",
    "Change the camera angle or framing, the setting details, the lighting, and the layout.",
    input.appText
      ? "Keep the same subject and the owner's picture direction. The picture must have no words or lettering on the image."
      : "Keep the same subject, the same words on the picture, and the owner's picture direction.",
    "Do not mention aspect ratio. The app adds exactly one aspect-ratio line at the end.",
    "Do not include the lines that start with Text on the picture or Main subject. The app adds those.",
    "Return JSON only, no markdown.",
    '{"imagePrompt":""}',
    `Picture direction to keep: ${oneLine(input.pictureDirection) || "(not set)"}`,
    input.appText
      ? "Words on the picture to keep: (none). The picture must have no words or lettering on the image."
      : `Words on the picture to keep: ${oneLine(input.onImageText) || "(none)"}`,
    `Subject to keep: ${oneLine(input.subject) || "(the subject already in the prompt)"}`,
    "Last picture prompt:",
    clip(oneLine(input.currentPrompt), CURRENT_CHARS),
  ];
  if (prior.length > 0) {
    lines.push("Earlier takes. Do not repeat these compositions:");
    for (const prompt of prior) lines.push(clip(prompt, PRIOR_CHARS));
  }
  lines.push(`imagePrompt is the new picture description only, at most ${IMAGE_PROMPT_MAX} characters.`);
  return {
    workspaceId: input.workspaceId,
    userId: input.userId,
    assetType: IMAGE_PROMPT_ROW.assetType,
    qualityTier: IMAGE_PROMPT_ROW.qualityTier,
    prompt: lines.join("\n").slice(0, REQUEST_MAX),
  };
}

export function freshImageSeed(): number {
  return randomInt(1, 2_147_483_647);
}

export async function rewritePictureTake(input: TakeInput): Promise<string | null> {
  const call = input.generateImpl ?? generate;
  try {
    const result = await call(buildPictureTakeRequest(input));
    const parsed = parsePictureTake(result.reply);
    if (!parsed || sameBody(parsed, input.currentPrompt)) return null;
    return withPictureDirection(parsed, input.pictureDirection);
  } catch {
    return null;
  }
}

// Puts the fallback line in front of the single aspect line.
// A second fallback that would repeat the previous prompt adds "Another take."
export function withDifferentComposition(aligned: string, lastSent = ""): string {
  const once = insertComposition(aligned, DIFFERENT_COMPOSITION);
  if (!lastSent.trim() || once !== oneLine(lastSent)) return once;
  return insertComposition(aligned, `${DIFFERENT_COMPOSITION}. Another take.`);
}

function insertComposition(aligned: string, instruction: string): string {
  const text = oneLine(aligned);
  if (!text) return "";
  if (text.toLowerCase().includes(instruction.toLowerCase())) return text;
  const at = text.lastIndexOf(ASPECT_RATIO_MARK);
  const tail = at >= 0 ? text.slice(at + ASPECT_RATIO_MARK.length) : "";
  if (at < 0 || tail.length > 200) return `${text} ${instruction}.`;
  const body = text.slice(0, at).trim();
  const shape = text.slice(at).trim();
  return `${body} ${instruction}. ${shape}`;
}

export function pictureTakePrompts(
  originalCalls: readonly { prompt: string }[],
  pictures: readonly { id: string; createdAt: string; calls: readonly { prompt: string }[] }[],
): PictureTakes {
  const prompts: string[] = [];
  const push = (prompt: string) => {
    const text = prompt.trim();
    if (!text || prompts[prompts.length - 1] === text) return;
    prompts.push(text);
  };
  push(lastPrompt(originalCalls));
  const ordered = [...pictures].sort(
    (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  );
  for (const picture of ordered) push(lastPrompt(picture.calls));
  const lastPromptText = prompts.at(-1) ?? "";
  return {
    lastPrompt: lastPromptText,
    priorPrompts: lastPromptText ? prompts.slice(0, -1) : [],
  };
}

function lastPrompt(calls: readonly { prompt: string }[]): string {
  for (let index = calls.length - 1; index >= 0; index -= 1) {
    const prompt = calls[index]?.prompt.trim() ?? "";
    if (prompt) return prompt;
  }
  return "";
}
