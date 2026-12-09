// Makes a post from a saved brief, and can redo one piece or the caption and the picture together.
// One caption per handle, on the top text row. One picture per version, on the admin-selected image row.
// Those are the rows the brief's cost line already prices. Model ids stay in model_configs.
// Every call goes through generate(), which checks the monthly cap and writes the generations row.
// A caption that is not usable JSON is asked once more. That second call is logged too.
// The first handle's caption is written first and names any on-image text and the main subject.
// Those two fields ride along in that same caption call. There is no extra model call.
// The picture prompt sent is the stored brief prompt plus those fields. The stored prompt is not replaced.
// Making the post skips pieces already stored. Redo caption leaves the picture. Redo both does caption, then picture.
// Redo picture asks the cheap text row for a different take, then sends that description.
// The brief's stored picture prompt stays as it is. The prompt actually sent is saved on the picture.

import { Buffer } from "node:buffer";
import {
  CostCeilingError,
  GatewayError,
  SpendCapError,
  generate,
  type GenerateImageInput,
  type GenerateRequest,
  type GenerateResult,
} from "@/lib/ai/gateway";
import { CAPTION_COST_ROW, IMAGE_COST_ROW } from "@/lib/brief-edit";
import { type PictureTier } from "@/lib/picture-tier";
import { VARIATIONS_MAX, VARIATIONS_MIN, type CreativeBrief } from "@/lib/brief-schema";
import { PICK_HANDLE_MESSAGE, POST_CAP_MESSAGE } from "@/lib/brief-view";
import { callsPayload, pieceCall, type HistoryCall } from "@/lib/piece-calls";
import type { LogoCorner } from "@/lib/logo-copy";
import { withClearCorners } from "@/lib/logo-overlay";
import { withNoLettering } from "@/lib/picture-text";
import { ASPECT_RATIO_MARK, composeImagePrompt, pictureAspectRatio } from "@/lib/platform-norms";
import {
  freshImageSeed,
  rewritePictureTake,
  withDifferentComposition,
  type PictureTakes,
} from "@/lib/picture-take";
import { describePicture } from "@/lib/alt-text";
import { attachedPhotoNote, buildPhotoCaptionRequest, jpegInput } from "@/lib/photo-caption";
import { asksPhotoFit, parsePhotoFitsIdea } from "@/lib/photo-fit";
import { compileCaptionPrompt, type KeptPostExamples } from "@/lib/prompt-compiler";
import {
  CAPTION_BAD_MESSAGE,
  CAPTION_MODERATION_MESSAGE,
  CAPTION_PROVIDER_MESSAGE,
  COST_UNLOGGED_MESSAGE,
  IMAGE_PROVIDER_MESSAGE,
  NO_IMAGE_PROMPT_MESSAGE,
  PICTURE_FORMAT_MESSAGE,
  PICTURE_MODERATION_MESSAGE,
  POST_CAP_OFF_MESSAGE,
  POST_SAVE_MESSAGE,
  POST_TOO_BIG_MESSAGE,
  REDO_MISSING_MESSAGE,
  captionBody,
} from "@/lib/post-view";
import {
  PHOTO_FALLBACK_DROPPED,
  PHOTO_OVER_CEILING_MESSAGE,
  PHOTO_REFUSED_MESSAGE,
  attachReferenceImages,
  postPhotoProblem,
  referencePhotosFromBrief,
  storedReferencePhotos,
  type ReferenceImage,
  type ReferencePhoto,
} from "@/lib/reference-photos";
import { CHOOSE_PHOTO_MESSAGE, DRAFT_PHOTO_MISSING, PHOTO_READ_MESSAGE, type OriginalBucket } from "@/lib/user-photo";

const NO_KEPT_POSTS: KeptPostExamples = [];
const PROMPT_MAX = 16_000;
const CAPTION_MAX = 4_000;
const ALT_MAX = 500;
const TAG_MAX = 30;
const TAG_CHARS = 40;
const PLAIN_MIN = 8;
const IMAGE_MAX_BYTES = 4 * 1024 * 1024;
const MODERATION =
  /declined this prompt|content policy|content moderation|safety system|responsible[ _-]?ai|moderation[ _-]?blocked/i;

const INSTRUCTION = [
  "Return JSON only, no markdown.",
  '{"caption":"","hashtags":[],"altText":""}',
  "caption is the post text without a trailing hashtag line, within the length below.",
  "hashtags is the list of tags, each starting with #, within the count below.",
  "altText is one short sentence describing the picture for someone who cannot see it.",
  "Follow this brief:",
].join("\n");

// The first handle's caption also names what the picture must show.
// The caption text the user sees stays the caption field alone.
const DRIVING_INSTRUCTION = [
  "Return JSON only, no markdown.",
  '{"caption":"","hashtags":[],"altText":"","onImageText":"","subject":""}',
  "caption is the post text without a trailing hashtag line, within the length below.",
  "hashtags is the list of tags, each starting with #, within the count below.",
  "altText is one short sentence describing the picture for someone who cannot see it.",
  "onImageText is the exact short text that must appear on the picture, or an empty string if the picture should have no text.",
  "subject is the main thing in the picture, in a few words.",
  "Do not mention onImageText or subject inside the caption.",
  "Follow this brief:",
].join("\n");

const ON_IMAGE_MAX = 80;
const SUBJECT_MAX = 200;
const NONE_TEXT = /^(none|no text|n\/a|na|null|nil|-|—|\(none\)|no words|nothing)$/i;

export type PictureMatch = {
  onImageText: string;
  subject: string;
};

export type MadeCaption = {
  variant: number;
  handleId: string;
  handleName: string;
  platform: string;
  caption: string;
  hashtags: string[];
  altText: string;
  pictureMatch: PictureMatch | null;
  calls: HistoryCall[];
  // False only when the vision reply clearly said the photo does not fit the idea.
  // Missing means the call was not asked, or the reply counted as a fit.
  photoFits?: boolean;
};

export type ImageContentType = "image/png" | "image/jpeg" | "image/webp";
export type ImageExtension = "png" | "jpg" | "webp";

export type MadeImage = {
  variant: number;
  bytes: Uint8Array;
  contentType: ImageContentType;
  extension: ImageExtension;
  calls: HistoryCall[];
  referencePhotos?: readonly ReferencePhoto[];
  // Missing means an AI picture, including every picture made before user photos.
  source?: "ai" | "user_photo";
  originalBucket?: OriginalBucket | null;
  originalPath?: string | null;
};

export type UserPhotoPicture = {
  bytes: Uint8Array;
  contentType: "image/jpeg";
  extension: "jpg";
  originalBucket: OriginalBucket;
  originalPath: string;
  fileName?: string;
  storedPath?: string;
};

export type StagedDraftPhoto =
  | { image: GenerateImageInput; path: string; fileName: string }
  | { error: string };

export type StoredPiece = {
  variant: number;
  handleIds: readonly string[];
  hasImage: boolean;
  // The first handle's saved on-image text and subject, when that caption already exists.
  drivingMatch?: PictureMatch | null;
};

export type MakeResult = {
  error: string | null;
  complete: boolean;
};

type GenerateFn = (request: GenerateRequest) => Promise<GenerateResult>;

type CaptionParts = {
  caption: string;
  hashtags: string[];
  altText: string;
};

function clip(value: string, max: number): string {
  return Array.from(value).slice(0, max).join("");
}

function fitPrompt(value: string): string {
  return Array.from(value).slice(0, PROMPT_MAX).join("");
}

export function versionsOf(variations: number): number {
  if (Number.isInteger(variations) && variations >= VARIATIONS_MIN && variations <= VARIATIONS_MAX) {
    return variations;
  }
  return VARIATIONS_MIN;
}

export function buildCaptionRequest(input: {
  brief: CreativeBrief;
  handleIndex: number;
  workspaceId: string;
  userId: string;
  retry: boolean;
}): GenerateRequest {
  const handle = input.brief.handles[input.handleIndex];
  const compiled = handle ? compileCaptionPrompt(input.brief, handle, NO_KEPT_POSTS) : "";
  const instruction = input.handleIndex === 0 ? DRIVING_INSTRUCTION : INSTRUCTION;
  const body = `${instruction}\n${compiled}`;
  const prefix = input.retry ? "Your previous reply was not valid JSON. Return only the JSON object.\n" : "";
  return {
    workspaceId: input.workspaceId,
    userId: input.userId,
    assetType: CAPTION_COST_ROW.assetType,
    qualityTier: CAPTION_COST_ROW.qualityTier,
    prompt: fitPrompt(prefix + body),
  };
}

function cleanField(value: unknown, max: number): string {
  const raw = typeof value === "string" ? value : Array.isArray(value) && typeof value[0] === "string" ? value[0] : "";
  return clip(raw.replace(/Aspect ratio:/gi, "aspect").replace(/\s+/g, " ").trim(), max);
}

function subjectFromCaption(caption: string): string {
  const line = caption.replace(/\s+/g, " ").trim();
  if (!line) return "";
  const sentence = line.split(/(?<=[.!?])\s/u)[0] ?? line;
  const withoutTags = sentence.replace(/#[\p{L}\p{N}_]+/gu, "").replace(/\s+/g, " ").trim();
  return clip(withoutTags.replace(/Aspect ratio:/gi, "aspect"), SUBJECT_MAX);
}

export function normalizePictureMatch(onImageText: unknown, subject: unknown, caption: string): PictureMatch {
  let text = cleanField(onImageText, ON_IMAGE_MAX).replace(/^["'“”]+|["'“”]+$/g, "").trim();
  if (NONE_TEXT.test(text)) text = "";
  const named = cleanField(subject, SUBJECT_MAX);
  return { onImageText: text, subject: named || subjectFromCaption(caption) };
}

export function parsePictureMatch(reply: string, caption: string): PictureMatch {
  const parsed = jsonObject(reply);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return normalizePictureMatch("", "", caption);
  }
  const record = parsed as Record<string, unknown>;
  return normalizePictureMatch(
    record.onImageText ?? record.on_image_text ?? record.textOnImage ?? record.overlayText,
    record.subject ?? record.mainSubject ?? record.main_subject,
    caption,
  );
}

export function alignmentInstruction(match: PictureMatch): string {
  const text = match.onImageText.trim();
  const subject = match.subject.trim();
  const textLine = text
    ? `Text on the picture: render exactly this and no other words: ${text}. Ignore any different words the description above tells you to put on the picture. This text rule wins over any words named earlier.`
    : "Text on the picture: do not render any words, letters, or numbers. Ignore any words the description above tells you to put on the picture. This text rule wins over any words named earlier.";
  const subjectLine = subject
    ? `Main subject: the picture's main subject must be ${subject}.`
    : "Main subject: the picture's main subject must match the caption.";
  return `${textLine} ${subjectLine}`;
}

// The stored brief prompt stays intact, including the owner's picture direction.
// The caption's text rule is added after it, and exactly one aspect-ratio line stays at the end.
export function alignImagePrompt(stored: string, ratio: string, match: PictureMatch | null): string {
  const composed = composeImagePrompt(stored, ratio);
  if (!composed || !match) return composed;
  const instruction = alignmentInstruction(match);
  const at = composed.lastIndexOf(ASPECT_RATIO_MARK);
  if (at < 0) return `${composed} ${instruction}`;
  const body = composed.slice(0, at).trim();
  const shape = composed.slice(at).trim();
  return `${body} ${instruction} ${shape}`;
}

export function callsWithPictureMatch(
  calls: readonly HistoryCall[],
  match: PictureMatch | null,
  photoFits?: boolean,
): unknown[] {
  const payload = callsPayload(calls);
  const extras: unknown[] = [];
  if (match) extras.push({ pictureMatch: { onImageText: match.onImageText, subject: match.subject } });
  if (photoFits === false) extras.push({ photoFit: { fits: false } });
  return extras.length > 0 ? [...payload, ...extras] : payload;
}

export function pictureMatchFromStored(calls: unknown, caption: string): PictureMatch {
  if (Array.isArray(calls)) {
    for (let index = calls.length - 1; index >= 0; index -= 1) {
      const item = calls[index];
      if (!item || typeof item !== "object") continue;
      const marker = (item as { pictureMatch?: unknown }).pictureMatch;
      if (!marker || typeof marker !== "object") continue;
      const row = marker as { onImageText?: unknown; subject?: unknown };
      return normalizePictureMatch(row.onImageText, row.subject, caption);
    }
  }
  return normalizePictureMatch("", "", caption);
}

export function buildImageRequest(input: {
  brief: CreativeBrief;
  workspaceId: string;
  userId: string;
  pictureTier?: PictureTier;
  match?: PictureMatch | null;
  referenceImages?: readonly ReferenceImage[];
  logoCorners?: readonly LogoCorner[];
  hasAppText?: boolean;
}): GenerateRequest {
  const ratio = pictureAspectRatio(input.brief);
  // The stored picture prompt already includes the owner's picture direction
  // when they set one. Make sends that prompt. It does not call the text
  // model again to fold the direction in. Redo picture asks for a different
  // take first, then uses this same alignment. composeImagePrompt still adds
  // exactly one aspect-ratio line. When a caption match is passed, the
  // caption's on-image text and subject are added in front of that line.
  // This does not write back onto the brief's stored imagePrompt.
  // App-drawn text is not sent to the model. The no-lettering line is added
  // only when this post already has that text.
  const match = input.hasAppText ? blankOnImageText(input.match ?? null) : (input.match ?? null);
  return attachReferenceImages(
    {
      workspaceId: input.workspaceId,
      userId: input.userId,
      assetType: IMAGE_COST_ROW.assetType,
      qualityTier: input.pictureTier === "standard" ? "standard" : IMAGE_COST_ROW.qualityTier,
      prompt: withNoLettering(withClearCorners(alignImagePrompt(input.brief.imagePrompt, ratio, match), input.logoCorners ?? []), input.hasAppText === true),
      imageAspectRatio: ratio,
    },
    input.referenceImages,
  );
}

function blankOnImageText(match: PictureMatch | null): PictureMatch | null {
  if (!match) return null;
  return { ...match, onImageText: "" };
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

function oneTag(value: string): string | null {
  const compact = value.replace(/\s+/g, "").trim();
  if (!compact) return null;
  const withMark = compact.startsWith("#") ? compact : `#${compact}`;
  if (!/^#[\p{L}\p{N}_]+$/u.test(withMark)) return null;
  if (withMark.length < 2 || withMark.length > TAG_CHARS) return null;
  return withMark;
}

function hashtagList(value: unknown): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[\s,]+/)
      : [];
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const tag = oneTag(item);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= TAG_MAX) break;
  }
  return tags;
}

function stripTrailingTags(caption: string, tags: string[]): string {
  if (tags.length === 0) return caption;
  const lines = caption.split("\n");
  while (lines.length > 0 && lines[lines.length - 1]?.trim() === "") lines.pop();
  const last = lines[lines.length - 1]?.trim() ?? "";
  const words = last.split(/\s+/).filter(Boolean);
  if (words.length === 0 || !words.every((word) => word.startsWith("#"))) return caption.trim();
  lines.pop();
  const stripped = lines.join("\n").trim();
  return stripped || caption.trim();
}

function partsFrom(caption: string, hashtags: string[], altText: string): CaptionParts | null {
  const text = captionBody(stripTrailingTags(clip(caption.replace(/\r\n/g, "\n").trim(), CAPTION_MAX), hashtags));
  if (!text) return null;
  return {
    caption: text,
    hashtags,
    altText: clip(altText.replace(/\s+/g, " ").trim(), ALT_MAX),
  };
}

function plainCaption(reply: string): CaptionParts | null {
  const text = reply.replace(/\r\n/g, "\n").trim();
  if (text.length < PLAIN_MIN || text.startsWith("{") || text.startsWith("[")) return null;
  if (!/\p{L}/u.test(text)) return null;
  const tags = hashtagList(Array.from(text.matchAll(/#[\p{L}\p{N}_]{1,40}/gu), (match) => match[0]));
  return partsFrom(text, tags, "");
}

export function parseCaptionReply(reply: string): CaptionParts | null {
  const parsed = jsonObject(reply);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return plainCaption(reply);
  const record = parsed as { caption?: unknown; hashtags?: unknown; altText?: unknown };
  if (typeof record.caption !== "string") return plainCaption(reply);
  return partsFrom(record.caption, hashtagList(record.hashtags), typeof record.altText === "string" ? record.altText : "");
}

type ImageFile = {
  bytes: Uint8Array;
  contentType: ImageContentType;
  extension: ImageExtension;
};

function fileOf(bytes: Uint8Array, contentType: ImageContentType): ImageFile | null {
  if (bytes.byteLength < 1 || bytes.byteLength > IMAGE_MAX_BYTES) return null;
  const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  return { bytes, contentType, extension };
}

function sniff(bytes: Uint8Array): ImageContentType | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function imageFileFromDataUrl(src: string): ImageFile | null {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(src.replace(/\s/g, ""));
  if (!match) return null;
  const named = match[1]?.toLowerCase();
  const contentType: ImageContentType =
    named === "png" ? "image/png" : named === "webp" ? "image/webp" : "image/jpeg";
  const bytes = new Uint8Array(Buffer.from(match[2] ?? "", "base64"));
  const sniffed = sniff(bytes);
  if (sniffed && sniffed !== contentType) return fileOf(bytes, sniffed);
  return fileOf(bytes, contentType);
}

async function imageFileFromUrl(src: string, fetchImpl: typeof fetch): Promise<ImageFile | null> {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  let response: Response;
  try {
    response = await fetchImpl(url, { redirect: "follow", signal: AbortSignal.timeout(20_000), cache: "no-store" });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  const length = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(length) && length > IMAGE_MAX_BYTES) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  const header = (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const named: ImageContentType | null =
    header === "image/png" || header === "image/jpeg" || header === "image/webp" ? header : null;
  const contentType = sniff(bytes) ?? named;
  if (!contentType) return null;
  return fileOf(bytes, contentType);
}

export async function imageFileFromSrc(src: string, fetchImpl: typeof fetch): Promise<ImageFile | null> {
  if (src.startsWith("data:")) return imageFileFromDataUrl(src);
  if (src.startsWith("https://")) return imageFileFromUrl(src, fetchImpl);
  return null;
}

export function modelProblem(error: unknown, piece: "caption" | "image", referencePhoto = false): string {
  if (error instanceof SpendCapError) {
    return /monthly cap is \$0/.test(error.message) ? POST_CAP_OFF_MESSAGE : POST_CAP_MESSAGE;
  }
  if (error instanceof CostCeilingError) {
    return error.message === PHOTO_OVER_CEILING_MESSAGE ? error.message : POST_TOO_BIG_MESSAGE;
  }
  if (error instanceof GatewayError && MODERATION.test(error.message)) {
    if (piece === "image" && referencePhoto) return PHOTO_REFUSED_MESSAGE;
    return piece === "caption" ? CAPTION_MODERATION_MESSAGE : PICTURE_MODERATION_MESSAGE;
  }
  if (error instanceof GatewayError) return piece === "caption" ? CAPTION_PROVIDER_MESSAGE : IMAGE_PROVIDER_MESSAGE;
  if (error instanceof Error && error.message.trim()) return error.message;
  return POST_SAVE_MESSAGE;
}

function pieceFor(existing: readonly StoredPiece[], variant: number): StoredPiece | undefined {
  return existing.find((item) => item.variant === variant);
}

function remembered(warning: string, result: GenerateResult): string {
  if (result.costLogged === false) return COST_UNLOGGED_MESSAGE;
  return warning;
}

function callsFor(result: GenerateResult, prompt: string): HistoryCall[] {
  const calls: HistoryCall[] = [];
  const prior = result.chargedRefusal;
  if (prior && prior.costUsd > 0) {
    calls.push(
      pieceCall(
        {
          generationId: prior.generationId,
          modelId: prior.modelId,
          costUsd: prior.costUsd,
          ...(prior.costLogged === false ? { costLogged: false as const } : {}),
          providerGenerationId: prior.providerGenerationId,
          costIsActual: prior.costIsActual,
          ceilingUsd: prior.ceilingUsd,
          calledAt: prior.calledAt,
          refused: true,
        },
        prompt,
      ),
    );
  }
  calls.push(pieceCall(result, prompt));
  return calls;
}

type ProducedCaption =
  | { parts: CaptionParts; pictureMatch: PictureMatch; photoFits: boolean; warning: string; calls: HistoryCall[] }
  | { error: string };
type ProducedImage = { file: ImageFile; warning: string; calls: HistoryCall[] } | { error: string };

function captionRequest(input: {
  brief: CreativeBrief;
  handleIndex: number;
  workspaceId: string;
  userId: string;
  retry: boolean;
  image: GenerateImageInput | null;
  photoFileName?: string;
  photoPath?: string;
}): GenerateRequest {
  if (!input.image) {
    return buildCaptionRequest(input);
  }
  return buildPhotoCaptionRequest({ ...input, image: input.image });
}

async function produceCaption(input: {
  call: GenerateFn;
  brief: CreativeBrief;
  handleIndex: number;
  workspaceId: string;
  userId: string;
  warning: string;
  image?: GenerateImageInput | null;
  photoFileName?: string;
  photoPath?: string;
}): Promise<ProducedCaption> {
  let warning = input.warning;
  let parts: CaptionParts | null = null;
  let pictureMatch = normalizePictureMatch("", "", "");
  let photoFits = true;
  const calls: HistoryCall[] = [];
  const image = input.image ?? null;
  const askFit = Boolean(image) && input.handleIndex === 0 && asksPhotoFit(input.brief);
  const rememberFit = (reply: string) => {
    if (askFit) photoFits = parsePhotoFitsIdea(reply);
  };
  try {
    const firstRequest = captionRequest({ ...input, image, retry: false });
    const first = await input.call(firstRequest);
    warning = remembered(warning, first);
    calls.push(...callsFor(first, firstRequest.prompt));
    parts = parseCaptionReply(first.reply);
    if (parts) {
      pictureMatch = parsePictureMatch(first.reply, parts.caption);
      rememberFit(first.reply);
    }
    if (!parts) {
      const retryRequest = captionRequest({ ...input, image, retry: true });
      const second = await input.call(retryRequest);
      warning = remembered(warning, second);
      calls.push(...callsFor(second, retryRequest.prompt));
      parts = parseCaptionReply(second.reply);
      if (parts) {
        pictureMatch = parsePictureMatch(second.reply, parts.caption);
        rememberFit(second.reply);
      }
    }
  } catch (error) {
    return { error: modelProblem(error, "caption") };
  }
  if (!parts) return { error: CAPTION_BAD_MESSAGE };
  if (image) {
    // The alt text describes this photo. The caption is not passed in, so a
    // caption about some other scene cannot become the alt text.
    const described = await describePicture({
      workspaceId: input.workspaceId,
      userId: input.userId,
      image,
      previousAlt: parts.altText,
      hint: attachedPhotoNote(input.brief),
      photoFileName: input.photoFileName,
      photoPath: input.photoPath,
      generateImpl: input.call,
    });
    if (!described.stale && described.altText) parts = { ...parts, altText: described.altText };
    calls.push(...described.calls);
    if (described.warning) warning = warning ? `${warning} ${described.warning}` : described.warning;
  }
  return { parts, pictureMatch, photoFits, warning, calls };
}

async function produceImage(input: {
  call: GenerateFn;
  request: GenerateRequest;
  fetchImpl: typeof fetch;
  warning: string;
}): Promise<ProducedImage> {
  let file: ImageFile | null = null;
  let warning = input.warning;
  let calls: HistoryCall[] = [];
  try {
    const result = await input.call(input.request);
    warning = remembered(warning, result);
    calls = callsFor(result, input.request.prompt);
    const src = result.images?.[0] ?? "";
    file = src ? await imageFileFromSrc(src, input.fetchImpl) : null;
    if (result.fallbackNote?.includes(PHOTO_FALLBACK_DROPPED)) {
      warning = warning ? `${warning} ${PHOTO_FALLBACK_DROPPED}` : PHOTO_FALLBACK_DROPPED;
    }
  } catch (error) {
    const referencePhoto = input.request.imageInput === "reference" && (input.request.images?.length ?? 0) > 0;
    return { error: modelProblem(error, "image", referencePhoto) };
  }
  if (!file) return { error: PICTURE_FORMAT_MESSAGE };
  return { file, warning, calls };
}

export async function makePost(input: {
  brief: CreativeBrief;
  workspaceId: string;
  userId: string;
  existing?: readonly StoredPiece[];
  pictureTier?: PictureTier;
  referenceImages?: readonly ReferenceImage[];
  logoCorners?: readonly LogoCorner[];
  hasAppText?: boolean;
  userPhoto?: UserPhotoPicture | null;
  // When set, the caption and alt text use this draft's stored picture.
  // A missing picture is an error and does not call the model.
  readStagedPhoto?: (variant: number) => Promise<StagedDraftPhoto>;
  generateImpl?: GenerateFn;
  fetchImpl?: typeof fetch;
  onCaption: (caption: MadeCaption) => Promise<void>;
  onImage: (image: MadeImage) => Promise<void>;
}): Promise<MakeResult> {
  const brief = input.brief;
  const existing = input.existing ?? [];
  const call = input.generateImpl ?? ((request: GenerateRequest) => generate(request));
  const fetchImpl = input.fetchImpl ?? fetch;
  const usePhoto = brief.pictureSource === "user_photo";
  const userPhoto = usePhoto ? input.userPhoto ?? null : null;
  if (usePhoto && !userPhoto && !input.readStagedPhoto) return { error: CHOOSE_PHOTO_MESSAGE, complete: false };
  const photoImage = userPhoto ? jpegInput(userPhoto.bytes) : null;
  if (usePhoto && userPhoto && !photoImage) return { error: PHOTO_READ_MESSAGE, complete: false };
  if (!usePhoto) {
    const photoProblem = postPhotoProblem(referencePhotosFromBrief(brief.inspiration.items));
    if (photoProblem) return { error: photoProblem, complete: false };
  }
  if (brief.handles.length === 0) return { error: PICK_HANDLE_MESSAGE, complete: false };
  const pictureRequest = {
    brief,
    workspaceId: input.workspaceId,
    userId: input.userId,
    pictureTier: input.pictureTier,
    referenceImages: input.referenceImages,
    logoCorners: input.logoCorners,
    hasAppText: input.hasAppText,
  };
  const picture = usePhoto ? "photo" : buildImageRequest(pictureRequest).prompt;
  if (!picture) return { error: NO_IMAGE_PROMPT_MESSAGE, complete: false };

  const versions = versionsOf(brief.variations);
  let warning = "";

  for (let variant = 1; variant <= versions; variant += 1) {
    const stored = pieceFor(existing, variant);
    let match: PictureMatch | null = null;
    let wroteDriving = false;
    let visionImage = photoImage;
    let photoPath = userPhoto?.storedPath ?? "";
    let photoFileName = userPhoto?.fileName ?? "";
    if (usePhoto) {
      if (input.readStagedPhoto) {
        const staged = await input.readStagedPhoto(variant);
        if ("error" in staged) return { error: staged.error, complete: false };
        visionImage = staged.image;
        photoPath = staged.path;
        photoFileName = staged.fileName;
      }
      if (!visionImage) return { error: DRAFT_PHOTO_MISSING, complete: false };
    }
    for (let handleIndex = 0; handleIndex < brief.handles.length; handleIndex += 1) {
      const handle = brief.handles[handleIndex];
      if (!handle) continue;
      if (stored?.handleIds.includes(handle.id)) continue;
      const produced = await produceCaption({
        call,
        brief,
        handleIndex,
        workspaceId: input.workspaceId,
        userId: input.userId,
        warning,
        image: visionImage,
        photoFileName,
        photoPath,
      });
      if ("error" in produced) return { error: produced.error, complete: false };
      warning = produced.warning;
      if (handleIndex === 0) {
        match = produced.pictureMatch;
        wroteDriving = true;
      }
      try {
        await input.onCaption({
          variant,
          handleId: handle.id,
          handleName: handle.name,
          platform: handle.platform,
          ...produced.parts,
          pictureMatch: handleIndex === 0 ? produced.pictureMatch : null,
          photoFits: produced.photoFits,
          calls: produced.calls,
        });
      } catch (error) {
        return { error: modelProblem(error, "caption"), complete: false };
      }
    }

    if (stored?.hasImage) continue;
    if (!wroteDriving) match = stored?.drivingMatch ?? null;
    if (userPhoto) {
      const storedBytes =
        input.readStagedPhoto && visionImage ? new Uint8Array(Buffer.from(visionImage.base64, "base64")) : userPhoto.bytes;
      try {
        await input.onImage({
          variant,
          bytes: storedBytes,
          contentType: userPhoto.contentType,
          extension: userPhoto.extension,
          calls: [],
          source: "user_photo",
          originalBucket: userPhoto.originalBucket,
          originalPath: userPhoto.originalPath,
        });
      } catch (error) {
        return { error: modelProblem(error, "image"), complete: false };
      }
      continue;
    }
    const image = await produceImage({
      call,
      request: buildImageRequest({ ...pictureRequest, match }),
      fetchImpl,
      warning,
    });
    if ("error" in image) return { error: image.error, complete: false };
    warning = image.warning;
    try {
      await input.onImage({
        variant,
        ...image.file,
        calls: image.calls,
        referencePhotos: storedReferencePhotos(input.referenceImages),
      });
    } catch (error) {
      return { error: modelProblem(error, "image"), complete: false };
    }
  }

  return { error: warning || null, complete: true };
}

export async function redoCaptionPiece(input: {
  brief: CreativeBrief;
  workspaceId: string;
  userId: string;
  variant: number;
  handleId: string;
  photo?: GenerateImageInput | null;
  photoFileName?: string;
  photoPath?: string;
  generateImpl?: GenerateFn;
  onCaption: (caption: MadeCaption) => Promise<void>;
}): Promise<MakeResult> {
  const handleIndex = input.brief.handles.findIndex((handle) => handle.id === input.handleId);
  const handle = input.brief.handles[handleIndex];
  if (!handle) return { error: REDO_MISSING_MESSAGE, complete: false };
  const call = input.generateImpl ?? ((request: GenerateRequest) => generate(request));
  const photo = input.photo ?? null;
  if (input.brief.pictureSource === "user_photo" && !photo) return { error: DRAFT_PHOTO_MISSING, complete: false };
  const produced = await produceCaption({
    call,
    brief: input.brief,
    handleIndex,
    workspaceId: input.workspaceId,
    userId: input.userId,
    warning: "",
    image: photo,
    photoFileName: input.photoFileName,
    photoPath: input.photoPath,
  });
  if ("error" in produced) return { error: produced.error, complete: false };
  try {
    await input.onCaption({
      variant: input.variant,
      handleId: handle.id,
      handleName: handle.name,
      platform: handle.platform,
      ...produced.parts,
      pictureMatch: handleIndex === 0 ? produced.pictureMatch : null,
      photoFits: produced.photoFits,
      calls: produced.calls,
    });
  } catch (error) {
    return { error: modelProblem(error, "caption"), complete: false };
  }
  return { error: produced.warning || null, complete: true };
}

export async function redoImagePiece(input: {
  brief: CreativeBrief;
  workspaceId: string;
  userId: string;
  variant: number;
  pictureTier?: PictureTier;
  match?: PictureMatch | null;
  pictureTakes?: PictureTakes;
  imageSeed?: number;
  referenceImages?: readonly ReferenceImage[];
  logoCorners?: readonly LogoCorner[];
  hasAppText?: boolean;
  generateImpl?: GenerateFn;
  fetchImpl?: typeof fetch;
  onImage: (image: MadeImage) => Promise<void>;
}): Promise<MakeResult> {
  // A different take: one cheap rewrite, then the image call. The stored
  // brief prompt is not replaced. The prompt saved on the picture is the one
  // sent. Picture direction stays in the description. Caption match sits
  // after it. Exactly one aspect-ratio line stays last.
  const photoProblem = postPhotoProblem(input.referenceImages ?? []);
  if (photoProblem) return { error: photoProblem, complete: false };
  const call = input.generateImpl ?? ((request: GenerateRequest) => generate(request));
  const ratio = pictureAspectRatio(input.brief);
  const match = input.hasAppText ? blankOnImageText(input.match ?? null) : (input.match ?? null);
  const aligned = alignImagePrompt(input.brief.imagePrompt, ratio, match);
  if (!aligned) return { error: NO_IMAGE_PROMPT_MESSAGE, complete: false };
  const current = input.pictureTakes?.lastPrompt.trim() || aligned;
  const rewritten = await rewritePictureTake({
    workspaceId: input.workspaceId,
    userId: input.userId,
    currentPrompt: current,
    priorPrompts: input.pictureTakes?.priorPrompts ?? [],
    pictureDirection: input.brief.pictureDirection,
    onImageText: match?.onImageText ?? "",
    subject: match?.subject ?? "",
    appText: input.hasAppText === true,
    generateImpl: call,
  });
  const written = rewritten ? alignImagePrompt(rewritten, ratio, match) : withDifferentComposition(aligned, current);
  const prompt = withNoLettering(withClearCorners(written, input.logoCorners ?? []), input.hasAppText === true);
  if (!prompt) return { error: NO_IMAGE_PROMPT_MESSAGE, complete: false };
  const request: GenerateRequest = attachReferenceImages(
    {
      workspaceId: input.workspaceId,
      userId: input.userId,
      assetType: IMAGE_COST_ROW.assetType,
      qualityTier: input.pictureTier === "standard" ? "standard" : IMAGE_COST_ROW.qualityTier,
      prompt,
      imageAspectRatio: ratio,
      imageSeed: input.imageSeed ?? freshImageSeed(),
    },
    input.referenceImages,
  );
  const image = await produceImage({
    call,
    request,
    fetchImpl: input.fetchImpl ?? fetch,
    warning: "",
  });
  if ("error" in image) return { error: image.error, complete: false };
  try {
    await input.onImage({
      variant: input.variant,
      ...image.file,
      calls: image.calls,
      referencePhotos: storedReferencePhotos(input.referenceImages),
    });
  } catch (error) {
    return { error: modelProblem(error, "image"), complete: false };
  }
  return { error: image.warning || null, complete: true };
}

export type RedoBothResult = {
  error: string | null;
  captionSaved: boolean;
  imageSaved: boolean;
};

// New caption first, then a picture aligned to that caption when it is the first handle.
// A later handle's new caption is saved, and the picture still follows the first handle.
export async function redoCaptionAndImage(input: {
  brief: CreativeBrief;
  workspaceId: string;
  userId: string;
  variant: number;
  handleId: string;
  priorMatch: PictureMatch | null;
  pictureTier?: PictureTier;
  pictureTakes?: PictureTakes;
  referenceImages?: readonly ReferenceImage[];
  logoCorners?: readonly LogoCorner[];
  hasAppText?: boolean;
  photo?: GenerateImageInput | null;
  photoFileName?: string;
  photoPath?: string;
  generateImpl?: GenerateFn;
  fetchImpl?: typeof fetch;
  onCaption: (caption: MadeCaption) => Promise<void>;
  onImage: (image: MadeImage) => Promise<void>;
}): Promise<RedoBothResult> {
  const handleIndex = input.brief.handles.findIndex((handle) => handle.id === input.handleId);
  const handle = input.brief.handles[handleIndex];
  if (!handle) return { error: REDO_MISSING_MESSAGE, captionSaved: false, imageSaved: false };
  if (input.brief.pictureSource === "user_photo") {
    const caption = await redoCaptionPiece({
      brief: input.brief,
      workspaceId: input.workspaceId,
      userId: input.userId,
      variant: input.variant,
      handleId: input.handleId,
      photo: input.photo,
      photoFileName: input.photoFileName,
      photoPath: input.photoPath,
      generateImpl: input.generateImpl,
      onCaption: input.onCaption,
    });
    return { error: caption.error, captionSaved: caption.complete, imageSaved: false };
  }
  const photoProblem = postPhotoProblem(input.referenceImages ?? []);
  if (photoProblem) return { error: photoProblem, captionSaved: false, imageSaved: false };
  const call = input.generateImpl ?? ((request: GenerateRequest) => generate(request));
  const produced = await produceCaption({
    call,
    brief: input.brief,
    handleIndex,
    workspaceId: input.workspaceId,
    userId: input.userId,
    warning: "",
  });
  if ("error" in produced) return { error: produced.error, captionSaved: false, imageSaved: false };
  const driving = handleIndex === 0;
  try {
    await input.onCaption({
      variant: input.variant,
      handleId: handle.id,
      handleName: handle.name,
      platform: handle.platform,
      ...produced.parts,
      pictureMatch: driving ? produced.pictureMatch : null,
      photoFits: produced.photoFits,
      calls: produced.calls,
    });
  } catch (error) {
    return { error: modelProblem(error, "caption"), captionSaved: false, imageSaved: false };
  }
  const match = driving ? produced.pictureMatch : input.priorMatch;
  const image = await redoImagePiece({
    brief: input.brief,
    workspaceId: input.workspaceId,
    userId: input.userId,
    variant: input.variant,
    pictureTier: input.pictureTier,
    match,
    pictureTakes: input.pictureTakes,
    referenceImages: input.referenceImages,
    logoCorners: input.logoCorners,
    hasAppText: input.hasAppText,
    generateImpl: call,
    fetchImpl: input.fetchImpl,
    onImage: input.onImage,
  });
  if (!image.complete) return { error: image.error, captionSaved: true, imageSaved: false };
  const notice = image.error || produced.warning || null;
  return { error: notice, captionSaved: true, imageSaved: true };
}
