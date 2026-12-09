// Server-only OpenRouter entry point. Every model call goes through generate().
// SUPABASE_SERVICE_ROLE_KEY and OPENROUTER_API_KEY are read on the request,
// never from a NEXT_PUBLIC_ name, and never written to logs or responses.
// Chat rows use chat completions and provider.max_price. Image rows with
// request_api = images use the Image API. That API has no max_price field, so
// the ceiling is enforced here: a per-image row reserves the stored per-image
// ceiling and refuses before the call when that amount would exceed the row
// or the monthly cap. An edit also sends the current picture. A new picture
// can send reference photos the same way. That does not raise the row ceiling.
// The reserve is at least the no-photo reserve. If the photo estimate is
// higher than the row ceiling, the call is not sent.
// The Image API takes the current picture, and any reference photos, as
// input_references. A chat image row takes a photo as an image_url part.
// The bytes and any picture URL stay out of the generation log and out of
// server logs. An edit adds that input picture's listed price, plus a margin,
// on top of the row ceiling. A reference photo does not. Image draft stores
// 25 percent above its published price.
// Image standard and best store a temporary flat ceiling until a measured
// call replaces it. The cap check still reserves that estimate. It does not
// reserve the measured charge, which is only known after the call.
// The monthly cap check and the hold are one database call, reserve_spend.
// It locks the workspace, counts this month's settled spend and open holds,
// and inserts the hold or returns a refusal. settle_spend records the real
// cost after a charge is saved. release_spend drops the hold when the call
// does not charge, including a failed log write. An open hold older than
// 15 minutes does not count.
// cost_usd is the charge OpenRouter reports in usage.cost. If that field is
// missing, one lookup of /api/v1/generation by the returned gen- id supplies
// total_cost. If both are missing, cost_usd is the estimate already reserved
// and cost_is_actual is false, so the screen does not call it exact.
// ceiling_usd keeps the model ceiling beside that number. The OpenRouter
// generation id is stored so a row can be matched to the Activity page.
// Chat completions put that id in the JSON body's id field. FLUX can be called
// that way; the model guide's example id is gen-abc123. A FLUX edit uses the
// Image API and sends the current picture as input_references. That response
// body has no id (OpenRouter's image reference lists created, data, expires_at,
// and usage only). The id is the X-Generation-Id response header, the same
// header OpenRouter documents for speech. OpenRouter's generation API accepts
// ^gen-[0-9A-Za-z-]+$ and at most 128 characters. The first Image API reply
// in a process logs its top-level JSON keys and response header names once.
// That line has no header values, no image bytes or URLs, and no API key.
// A charge above the ceiling is still logged.
// A paid call retries the generations insert. A missing cost column (Postgres
// 42703, or PostgREST's schema-cache "column not found") is retried without
// those columns so the cap still counts the call. Any other insert error,
// including the generation-id check, is retried once without that id so the
// cost is still saved. The server log records the database code, message,
// details, hint, and constraint name, plus the id's length and shape. It does
// not record the API key or the picture. If the retry still fails, the cost
// is written as generation_cost_unlogged and the caller is told.
// An image moderation refusal tries the row's fallback tier once, using that
// row's own settings and ceiling. A refusal is HTTP 200, 400, 403, or 422
// whose code or message says the provider blocked the prompt. A refused call
// is logged only when the response reports a cost above zero. Otherwise it is
// a server log line. Every refusal, and every other provider error, also
// writes generation_provider_outcome with the HTTP status, error code, and
// error message. That line does not include the API key or the picture, and
// it keeps at most 80 characters of the prompt.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ASPECT_RATIO_MARK } from "@/lib/platform-norms";
import { editCallCeilingMicros, editModelFor, inputImageReserveMicros, modelCanEdit } from "./image-edit";
import {
  PHOTO_FALLBACK_DROPPED,
  PHOTO_OVER_CEILING_MESSAGE,
  modelAcceptsReferenceImages,
  referenceCallMicros,
} from "../reference-photos";
import { getModel, type AssetType, type ModelChoice, type QualityTier } from "./models";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_IMAGES_URL = "https://openrouter.ai/api/v1/images";
const OPENROUTER_GENERATION_URL = "https://openrouter.ai/api/v1/generation";
// OpenRouter GET /api/v1/generation: ^gen-[0-9A-Za-z-]+$ and at most 128
// characters. "gen-" is 4 characters, so the rest is at most 124.
const PROVIDER_GENERATION_ID = /^gen-[0-9A-Za-z-]{1,124}$/;
// Qualities other models may send. GPT Image is limited to "high" below.
// "max" is never sent.
const IMAGE_QUALITIES = new Set(["low", "medium", "high", "xhigh"]);
const IMAGE_RESOLUTIONS = new Set(["512", "768", "1K", "1.5K", "2K", "2.5K", "3.5K", "4K", "8K"]);
// Shapes a model_configs row may store. A null shape is omitted from the request.
// A per-call shape uses the wider lists below and is never omitted.
const IMAGE_ASPECT_RATIOS = new Set(["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3", "auto"]);

// OpenRouter image endpoints, read 2026-12-07. All three take aspect_ratio.
// None of them use size for the shape. "auto" is left off so the provider
// does not pick a different shape than the one we name.
// microsoft/mai-image-2.7: 1:1, 4:3, 3:4, 16:9, 9:16, 3:2, 2:3
// openai/gpt-image-2.6-sunburst: 1:1, 3:2, 2:3, 4:3, 3:4, 16:9, 9:16, 21:9,
//   4:5, 5:4, 2:1, 1:2, 3:1, 1:3
// black-forest-labs/flux-3-1-image: 21:9, 2:1, 16:9, 3:2, 7:5, 4:3, 5:4, 1:1,
//   4:5, 3:4, 5:7, 2:3, 9:16, 1:2, 9:21
// 4:5 is 0.80. MAI has no 4:5. 3:4 is 0.75, closer than 2:3 (0.67) or 1:1 (1.00).
// GPT Image and FLUX accept 4:5, so only MAI is rewritten to 3:4.
const MODEL_ASPECT_RATIOS: Record<string, readonly string[]> = {
  "microsoft/mai-image-2.7": ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"],
  "openai/gpt-image-2.6-sunburst": ["1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9", "4:5", "5:4", "2:1", "1:2", "3:1", "1:3"],
  "black-forest-labs/flux-3-1-image": ["21:9", "2:1", "16:9", "3:2", "7:5", "4:3", "5:4", "1:1", "4:5", "3:4", "5:7", "2:3", "9:16", "1:2", "9:21"],
};
const ASPECT_RATIO_STAND_INS: Record<string, Readonly<Record<string, string>>> = {
  "microsoft/mai-image-2.7": {
    "4:5": "3:4",
  },
};
// Image API models whose GET /api/v1/models/<id>/endpoints listing includes seed.
// Checked 2026-12-07 with an unauthenticated GET. A seed is sent only for these.
// openai/gpt-image-2.6-sunburst: seed
// black-forest-labs/flux-3-1-image: seed
// microsoft/mai-image-2.7: no seed
// bytedance-seed/seedream-4.5: seed, and it is not a current row
const IMAGE_SEED_MODELS = new Set([
  "openai/gpt-image-2.6-sunburst",
  "black-forest-labs/flux-3-1-image",
  "bytedance-seed/seedream-4.5",
]);
const IMAGE_SEED_MAX = 2_147_483_647;
// Unknown image models get the ratios all three current models accept.
const SHARED_IMAGE_ASPECT_RATIOS = ["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3"] as const;
const MICRO = 1_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A photo is reserved as this many prompt tokens, above the character count.
// The bytes themselves are not counted, so a base64 payload cannot blow the
// reservation or land in the generations prompt.
const IMAGE_INPUT_TOKENS = 1_600;
const MAX_READ_IMAGES = 8;
const MAX_IMAGE_BASE64 = 6_000_000;
const GENERATION_LOG_ATTEMPTS = 3;
const DUPLICATE_KEY = "23505";

export class GatewayError extends Error {
  readonly status: number;
  // Set when a charged moderation refusal is thrown instead of retried.
  chargedRefusal?: ChargedRefusal;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "GatewayError";
    this.status = status;
  }
}

export class SpendCapError extends GatewayError {
  constructor(message: string) {
    super(message, 402);
    this.name = "SpendCapError";
  }
}

export class CostCeilingError extends GatewayError {
  constructor(message: string) {
    super(message, 400);
    this.name = "CostCeilingError";
  }
}

export type GenerateImageInput = {
  mediaType: "image/png" | "image/jpeg" | "image/webp";
  base64: string;
};

export type GenerateRequest = {
  workspaceId: string;
  userId: string;
  assetType: AssetType;
  qualityTier: QualityTier;
  prompt: string;
  // Image calls only. Overrides model_configs.image_aspect_ratio.
  // Sent as aspect_ratio. Mapped when that model cannot make this exact shape.
  imageAspectRatio?: string;
  // Image calls only. Sent as seed when that model's Image API lists seed.
  // Omitted for every other model so an unsupported seed cannot reject the call.
  imageSeed?: number;
  // Read by a text model, the picture an edit changes, or reference photos for a
  // new picture. Omitted from the logged prompt. imageInput "reference" is not
  // an edit: the chosen model stays, more than one photo is allowed, and the
  // row ceiling is not raised.
  images?: readonly GenerateImageInput[];
  imageInput?: "edit" | "reference";
  // Image calls only. False skips the moderation fallback. Picture edits set
  // this so a refusal is not tried on another model inside generate().
  retryImageFallback?: boolean;
};

export type ChargedRefusal = {
  generationId: string;
  modelId: string;
  costUsd: number;
  costLogged?: false;
  providerGenerationId: string;
  costIsActual: boolean;
  ceilingUsd: number;
  calledAt: string;
};

export type GenerateResult = {
  generationId: string;
  modelId: string;
  reply: string;
  inputTokens: number | null;
  outputTokens: number | null;
  imageCount: number | null;
  costUsd: number;
  // OpenRouter's gen- id. Empty when the response did not include one.
  providerGenerationId?: string;
  // False when costUsd is the reserved estimate because OpenRouter omitted the cost.
  costIsActual?: boolean;
  ceilingUsd?: number;
  calledAt?: string;
  // Renderable picture addresses for the test form. Never written to generations.
  images?: string[];
  // Present only when OpenRouter charged us and the generations insert did not stick.
  costLogged?: false;
  warning?: string;
  // Set when a fallback model made the image after the chosen model declined it.
  fallbackFromModelId?: string;
  fallbackNote?: string;
  // Set on an edit. True when the picture's model cannot edit, so another model ran.
  editSwitched?: boolean;
  editSwitchedFromModelId?: string;
  // A moderation refusal that reported a charge, kept so the post total includes it.
  chargedRefusal?: ChargedRefusal;
};

export type GatewayDeps = {
  supabase?: SupabaseClient;
  fetchImpl?: typeof fetch;
  apiKey?: string;
};

type Usage = {
  prompt_tokens?: unknown;
  completion_tokens?: unknown;
  cost?: unknown;
};

type ReadCall = {
  reply: string;
  inputTokens: number | null;
  outputTokens: number | null;
  imageCount: number | null;
  costUsd: number | null;
  images: string[];
  providerGenerationId: string;
};

type PricedCall = ReadCall & { costUsd: number; costIsActual: boolean };

// Keep one inline picture under the platform response limit. A normal 1K image fits.
const MAX_IMAGE_SRC_CHARS = 3_000_000;
const EMPTY_IMAGE = "The model did not return an image, so nothing was logged.";
const UNSHOWABLE_IMAGE = "The model did not return an image this page can show.";
const TOO_LARGE_IMAGE = "The image was too large to show on this page.";

function toMicros(value: unknown): number | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    value = Number(trimmed);
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * MICRO);
}

function dollars(micros: number): string {
  const [whole, fraction = ""] = (micros / MICRO).toFixed(6).split(".");
  const trimmed = fraction.replace(/0+$/, "");
  return `$${whole}.${(trimmed + "00").slice(0, Math.max(2, trimmed.length))}`;
}

// One token per character is an upper bound: a token is at least one character.
function reservationMicros(model: ModelChoice, prompt: string, imageCount = 0): number {
  const promptPrice = toMicros(model.maxPromptUsdPerMillion) ?? 0;
  const completionPrice = toMicros(model.maxCompletionUsdPerMillion) ?? 0;
  const imagePrice = model.assetType === "image" ? (toMicros(model.maxImageUsd) ?? 0) : 0;
  const promptTokens = prompt.length + Math.max(0, imageCount) * IMAGE_INPUT_TOKENS;
  const promptCost = Math.ceil((promptPrice * promptTokens) / MICRO);
  const completionCost = Math.ceil((completionPrice * model.maxOutputTokens) / MICRO);
  return promptCost + completionCost + imagePrice;
}

function maxPrice(model: ModelChoice): Record<string, number> {
  const price: Record<string, number> = {
    prompt: model.maxPromptUsdPerMillion,
    completion: model.maxCompletionUsdPerMillion,
  };
  if (model.assetType === "image") price.image = model.maxImageUsd;
  return price;
}

function scrub(message: string, secret: string): string {
  if (!secret) return message;
  return message.split(secret).join("[redacted]");
}

function whole(value: unknown): number | null {
  if (typeof value === "string" && value.trim()) value = Number(value);
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.trunc(value);
}

function replyText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      const type = part && typeof part === "object" ? (part as { type?: string }).type : "";
      if (!part || typeof part !== "object" || type === "image_url" || type === "image") return "";
      const text = (part as { text?: unknown }).text;
      return typeof text === "string" ? text : "";
    })
    .join("")
    .trim();
}

function providerMessage(payload: unknown, status: number): string {
  if (!payload || typeof payload !== "object") return `OpenRouter returned ${status}.`;
  const record = payload as { error?: unknown; message?: unknown };
  if (typeof record.error === "string" && record.error.trim()) return record.error.trim();
  if (record.error && typeof record.error === "object") {
    const message = (record.error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  if (typeof record.message === "string" && record.message.trim()) return record.message.trim();
  return `OpenRouter returned ${status}.`;
}

function isGptImage(modelId: string): boolean {
  return /gpt-image/i.test(modelId);
}

// Throws before any HTTP call. GPT Image sends high and nothing else.
function imageQualityToSend(model: ModelChoice): string | null {
  const quality = model.imageQuality;
  if (isGptImage(model.modelId)) {
    if (quality !== "high") {
      throw new CostCeilingError("GPT Image quality must be high, so the call was not sent.");
    }
    return "high";
  }
  if (!quality) return null;
  if (!IMAGE_QUALITIES.has(quality)) {
    throw new CostCeilingError(
      quality.toLowerCase() === "max"
        ? "Image quality max is never sent, so the call was not sent."
        : "This image quality is not allowed, so the call was not sent.",
    );
  }
  return quality;
}

function imageResolutionToSend(model: ModelChoice): string | null {
  const resolution = model.imageResolution;
  if (!resolution) return null;
  if (!IMAGE_RESOLUTIONS.has(resolution)) {
    throw new CostCeilingError("This image size is not allowed, so the call was not sent.");
  }
  return resolution;
}

function imageAspectRatioToSend(model: ModelChoice): string | null {
  const aspectRatio = model.imageAspectRatio;
  if (!aspectRatio) return null;
  if (!IMAGE_ASPECT_RATIOS.has(aspectRatio)) {
    throw new CostCeilingError("This image shape is not allowed, so the call was not sent.");
  }
  return aspectRatio;
}

function ratioValue(ratio: string): number | null {
  const [width, height] = ratio.split(":").map(Number);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  return width / height;
}

// Always returns a shape that model accepts. A requested shape is never dropped.
function imageAspectRatioForModel(modelId: string, requested: string): string {
  const supported = MODEL_ASPECT_RATIOS[modelId] ?? SHARED_IMAGE_ASPECT_RATIOS;
  if (supported.includes(requested)) return requested;
  const standIn = ASPECT_RATIO_STAND_INS[modelId]?.[requested];
  if (standIn && supported.includes(standIn)) return standIn;
  const target = ratioValue(requested);
  if (target === null) return "1:1";
  let nearest: string = supported[0] ?? "1:1";
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of supported) {
    const value = ratioValue(candidate);
    if (value === null) continue;
    const distance = Math.abs(value - target);
    if (distance < nearestDistance) {
      nearest = candidate;
      nearestDistance = distance;
    }
  }
  return nearest;
}

// The prompt's aspect line is the shape this call sends, including a stand-in.
function promptWithAspect(prompt: string, ratio: string): string {
  const at = prompt.lastIndexOf(ASPECT_RATIO_MARK);
  if (at >= 0) {
    const tail = prompt.slice(at + ASPECT_RATIO_MARK.length);
    if (tail.length <= 200) {
      const body = prompt.slice(0, at).trim();
      return body ? `${body} ${ASPECT_RATIO_MARK}${ratio}` : `${ASPECT_RATIO_MARK}${ratio}`;
    }
  }
  return `${prompt.trim()} ${ASPECT_RATIO_MARK}${ratio}`;
}

export function imageModelAcceptsSeed(modelId: string): boolean {
  return IMAGE_SEED_MODELS.has(modelId);
}

function normalizedImageSeed(value: number | undefined): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > IMAGE_SEED_MAX) return null;
  return value;
}

function imageReference(image: GenerateImageInput): Record<string, unknown> {
  return {
    type: "image_url",
    image_url: { url: `data:${image.mediaType};base64,${image.base64}` },
  };
}

function imageRequestBody(
  model: ModelChoice,
  prompt: string,
  aspectRatio: string | null,
  seed: number | null,
  images: readonly GenerateImageInput[],
): Record<string, unknown> {
  const quality = imageQualityToSend(model);
  const resolution = imageResolutionToSend(model);
  return {
    model: model.modelId,
    prompt,
    n: 1,
    response_format: "url",
    ...(resolution ? { resolution } : {}),
    ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
    ...(quality ? { quality } : {}),
    ...(seed !== null ? { seed } : {}),
    ...(images.length > 0 ? { input_references: images.map(imageReference) } : {}),
  };
}

function chatContent(prompt: string, images: readonly GenerateImageInput[]): string | Record<string, unknown>[] {
  if (images.length === 0) return prompt;
  return [
    { type: "text", text: prompt },
    ...images.map((image) => ({
      type: "image_url",
      image_url: { url: `data:${image.mediaType};base64,${image.base64}` },
    })),
  ];
}

function chatRequestBody(
  model: ModelChoice,
  prompt: string,
  assetType: AssetType,
  images: readonly GenerateImageInput[],
): Record<string, unknown> {
  return {
    model: model.modelId,
    messages: [{ role: "user", content: chatContent(prompt, images) }],
    max_tokens: model.maxOutputTokens,
    provider: { max_price: maxPrice(model) },
    usage: { include: true },
    ...(assetType === "image" ? { modalities: ["image", "text"] } : {}),
  };
}

function normalizeImages(value: readonly GenerateImageInput[] | undefined): GenerateImageInput[] {
  if (!value || value.length === 0) return [];
  if (value.length > MAX_READ_IMAGES) {
    throw new GatewayError("At most 8 photos can be read in one call.", 400);
  }
  return value.map((image) => {
    if (image.mediaType !== "image/png" && image.mediaType !== "image/jpeg" && image.mediaType !== "image/webp") {
      throw new GatewayError("Photos must be PNG, JPEG, or WebP.", 400);
    }
    const base64 = image.base64.replace(/\s/g, "");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length < 8 || base64.length > MAX_IMAGE_BASE64) {
      throw new GatewayError("A photo could not be read.", 400);
    }
    return { mediaType: image.mediaType, base64 };
  });
}

type ImageHit = { src: string | null; tooLarge: boolean };
type CollectedImages = { srcs: string[]; count: number; tooLarge: boolean };

function normalizeMime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const type = value.trim().toLowerCase();
  if (type === "image/jpg") return "image/jpeg";
  if (type === "image/png" || type === "image/jpeg" || type === "image/webp" || type === "image/gif") return type;
  return null;
}

function sniffMime(bytes: string): string | null {
  if (bytes.startsWith("iVBORw0KGgo")) return "image/png";
  if (bytes.startsWith("/9j/")) return "image/jpeg";
  if (bytes.startsWith("R0lGOD")) return "image/gif";
  if (bytes.startsWith("UklGR")) return "image/webp";
  return null;
}

function dataUrl(bytes: string, mediaType: string | null): string | null {
  const cleaned = bytes.replace(/\s/g, "");
  if (!cleaned || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return null;
  const mime = mediaType ?? sniffMime(cleaned) ?? "image/png";
  const src = `data:${mime};base64,${cleaned}`;
  if (src.length > MAX_IMAGE_SRC_CHARS) return null;
  return src;
}

function hitFromUrl(value: string): ImageHit | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return { src: trimmed, tooLarge: false };
  const data = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i.exec(trimmed.replace(/\s/g, ""));
  if (!data) return null;
  const kind = data[1]?.toLowerCase() === "jpg" ? "jpeg" : data[1]?.toLowerCase();
  const src = dataUrl(data[2] ?? "", `image/${kind}`);
  if (src) return { src, tooLarge: false };
  return { src: null, tooLarge: true };
}

function hitFromBase64(bytes: string, mediaType: unknown): ImageHit | null {
  if (!bytes.trim()) return null;
  const src = dataUrl(bytes, normalizeMime(mediaType));
  if (src) return { src, tooLarge: false };
  const cleaned = bytes.replace(/\s/g, "");
  return { src: null, tooLarge: `data:image/png;base64,${cleaned}`.length > MAX_IMAGE_SRC_CHARS };
}

function hitFromRecord(record: object): ImageHit | null {
  const rec = record as { url?: unknown; b64_json?: unknown; media_type?: unknown; image_url?: unknown };
  if (typeof rec.url === "string") {
    const hit = hitFromUrl(rec.url);
    if (hit?.src || hit?.tooLarge) return hit;
  }
  if (typeof rec.b64_json === "string") {
    const hit = hitFromBase64(rec.b64_json, rec.media_type);
    if (hit) return hit;
  }
  const nested = rec.image_url;
  if (nested && typeof nested === "object" && typeof (nested as { url?: unknown }).url === "string") {
    return hitFromUrl((nested as { url: string }).url);
  }
  return null;
}

function collectRecords(items: unknown[]): CollectedImages {
  const srcs: string[] = [];
  let count = 0;
  let tooLarge = false;
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const hit = hitFromRecord(item);
    if (!hit) continue;
    count += 1;
    if (hit.tooLarge) tooLarge = true;
    if (hit.src) srcs.push(hit.src);
  }
  return { srcs, count, tooLarge };
}

function collectMessage(message: unknown): CollectedImages {
  if (!message || typeof message !== "object") return { srcs: [], count: 0, tooLarge: false };
  const images = (message as { images?: unknown }).images;
  if (Array.isArray(images)) {
    const found = collectRecords(images);
    return { ...found, count: images.length };
  }
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return { srcs: [], count: 0, tooLarge: false };
  const parts = content.filter((part) => {
    const type = part && typeof part === "object" ? (part as { type?: string }).type : "";
    return type === "image_url" || type === "image";
  });
  const found = collectRecords(parts);
  return { ...found, count: parts.length };
}

function visibleReply(text: string, collected: CollectedImages): string {
  if (text) return text;
  const links = collected.srcs.filter((src) => src.startsWith("http"));
  if (links.length > 0) return links.join("\n");
  if (collected.tooLarge && collected.srcs.length === 0) return TOO_LARGE_IMAGE;
  if (collected.srcs.length > 0) return "Image ready.";
  if (collected.count > 0) return UNSHOWABLE_IMAGE;
  return "";
}

function acceptProviderId(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return PROVIDER_GENERATION_ID.test(trimmed) ? trimmed : "";
}

// Header first. Image API replies, including a FLUX edit, have no body id.
// Chat replies put gen-... in the body's id field. A generation_id field is
// read when a reply uses that name instead.
function providerGenerationIdOf(payload: unknown, response?: Response): string {
  if (response) {
    const fromHeader = acceptProviderId(response.headers.get("x-generation-id"));
    if (fromHeader) return fromHeader;
  }
  const record = asRecord(payload);
  if (!record) return "";
  const direct = acceptProviderId(record.id) || acceptProviderId(record.generation_id);
  if (direct) return direct;
  const usage = asRecord(record.usage);
  return acceptProviderId(usage?.generation_id) || acceptProviderId(usage?.id);
}

let imageReplyShapeLogged = false;

function printableName(value: string): string {
  return value.toLowerCase().replace(/[^\x20-\x7e]/g, "").slice(0, 80);
}

// Names only. The callback's value is unused so a header cannot land in the log.
function responseHeaderNames(response: Response): string[] {
  const names: string[] = [];
  response.headers.forEach((_value, name) => {
    if (names.length >= 40) return;
    const clean = printableName(name);
    if (clean && !names.includes(clean)) names.push(clean);
  });
  return names.sort();
}

function logImageReplyShape(response: Response, payload: unknown, apiKey: string): void {
  if (imageReplyShapeLogged) return;
  imageReplyShapeLogged = true;
  const record = asRecord(payload);
  const bodyKeys = record ? Object.keys(record).slice(0, 40).map(printableName).filter(Boolean) : [];
  const line = {
    event: "image_api_reply_shape",
    bodyKeys,
    headerNames: responseHeaderNames(response),
  };
  console.info(scrub(`image_api_reply_shape ${JSON.stringify(line)}`, apiKey));
}

function readUsageCost(usage: Usage | null): { costUsd: number | null; inputTokens: number | null; outputTokens: number | null } {
  if (!usage) return { costUsd: null, inputTokens: null, outputTokens: null };
  const cost = toMicros(usage.cost);
  return {
    costUsd: cost === null ? null : cost / MICRO,
    inputTokens: whole(usage.prompt_tokens),
    outputTokens: whole(usage.completion_tokens),
  };
}

function parseImageCall(payload: unknown): ReadCall | null {
  if (!payload || typeof payload !== "object") return null;
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return null;
  const collected = collectRecords(data);
  if (collected.count === 0) return null;
  const usage = (payload as { usage?: Usage }).usage;
  const read = readUsageCost(usage && typeof usage === "object" ? usage : null);
  return {
    reply: visibleReply("", collected),
    inputTokens: read.inputTokens,
    outputTokens: read.outputTokens,
    imageCount: collected.count,
    costUsd: read.costUsd,
    images: collected.srcs,
    providerGenerationId: providerGenerationIdOf(payload),
  };
}

function parseCall(payload: unknown, assetType: AssetType): ReadCall | null {
  if (!payload || typeof payload !== "object") return null;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices)) return null;
  const message = (choices[0] as { message?: unknown } | undefined)?.message;
  const text = replyText(message);
  const collected = collectMessage(message);
  if (!text && collected.count === 0) return null;
  const usage = (payload as { usage?: Usage }).usage;
  const read = readUsageCost(usage && typeof usage === "object" ? usage : null);
  return {
    reply: visibleReply(text, collected),
    inputTokens: read.inputTokens,
    outputTokens: read.outputTokens,
    imageCount: collected.count > 0 ? collected.count : assetType === "image" ? 0 : null,
    costUsd: read.costUsd,
    images: collected.srcs,
    providerGenerationId: providerGenerationIdOf(payload),
  };
}

// OpenRouter's Activity page uses total_cost on this endpoint. The lookup
// sends only the generation id. It does not send the prompt again.
async function lookupReportedCost(
  fetchImpl: typeof fetch,
  apiKey: string,
  providerId: string,
): Promise<{ costUsd: number; inputTokens: number | null; outputTokens: number | null } | null> {
  if (!providerId || !apiKey) return null;
  let response: Response;
  try {
    const url = new URL(OPENROUTER_GENERATION_URL);
    url.searchParams.set("id", providerId);
    response = await fetchImpl(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return null;
  }
  const data = asRecord(asRecord(payload)?.data);
  if (!data) return null;
  const cost = toMicros(data.total_cost);
  if (cost === null) return null;
  return {
    costUsd: cost / MICRO,
    inputTokens: whole(data.tokens_prompt),
    outputTokens: whole(data.tokens_completion),
  };
}

async function priceCall(read: ReadCall, reservedMicros: number, ctx: CallContext): Promise<PricedCall> {
  if (read.costUsd !== null) return { ...read, costUsd: read.costUsd, costIsActual: true };
  if (read.providerGenerationId) {
    const looked = await lookupReportedCost(ctx.fetchImpl, ctx.apiKey, read.providerGenerationId);
    if (looked) {
      return {
        ...read,
        costUsd: looked.costUsd,
        costIsActual: true,
        inputTokens: read.inputTokens ?? looked.inputTokens,
        outputTokens: read.outputTokens ?? looked.outputTokens,
      };
    }
  }
  return { ...read, costUsd: reservedMicros / MICRO, costIsActual: false };
}

async function serviceClient(): Promise<SupabaseClient> {
  const { connection } = await import("next/server");
  await connection();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new GatewayError("Supabase service role is not configured.", 503);
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function openRouterKey(): Promise<string> {
  const { connection } = await import("next/server");
  await connection();
  return process.env.OPENROUTER_API_KEY ?? "";
}

type GenerationInsert = {
  id: string;
  workspace_id: string;
  user_id: string;
  model_id: string;
  prompt: string;
  input_tokens: number | null;
  output_tokens: number | null;
  image_count: number | null;
  cost_usd: number;
  provider_generation_id: string | null;
  ceiling_usd: number;
  cost_is_actual: boolean;
  // True only for a moderation refusal whose response reported a cost above zero.
  refused?: boolean;
  // The model that declined, on the successful fallback row.
  fallback_from_model_id?: string;
};

type DbError = {
  message: string;
  code: string;
  details: string;
  hint: string;
};

type ProviderIdSave = "stored" | "missing-column" | "dropped";

function dbErrorOf(error: { message?: string; code?: string; details?: string | null; hint?: string | null }): DbError {
  const text = (value: string | null | undefined) => (typeof value === "string" ? value.trim() : "");
  return { message: text(error.message), code: text(error.code), details: text(error.details), hint: text(error.hint) };
}

function constraintName(error: DbError): string | null {
  const named = /constraint "([^"]+)"/i.exec(`${error.message}\n${error.details}\n${error.hint}`);
  return named?.[1] ?? null;
}

const COST_COLUMN_NAME = /provider_generation_id|ceiling_usd|cost_is_actual/i;

// 42703 is a missing column. PGRST204 is PostgREST's schema cache saying the
// same thing. A check failure is 23514: its message names the constraint, which
// contains provider_generation_id, and that is not a missing column.
function missingCostColumn(error: DbError): boolean {
  const text = `${error.message}\n${error.details}\n${error.hint}`;
  if (error.code === "23514") return false;
  if (!COST_COLUMN_NAME.test(text)) return false;
  if (error.code === "42703") return true;
  if (error.code === "PGRST204") return /schema cache/i.test(text) && /column/i.test(text);
  return (
    /could not find the '[^']+' column of '[^']+' in the schema cache/i.test(text) ||
    /column ["']?(?:provider_generation_id|ceiling_usd|cost_is_actual)["']? .*\bdoes not exist/i.test(text)
  );
}

function providerIdShape(value: string | null): string {
  if (!value) return "absent";
  if (PROVIDER_GENERATION_ID.test(value)) return "gen-openrouter";
  if (!value.startsWith("gen-")) return "no-gen-prefix";
  if (value.length > 128) return "gen-over-128";
  if (!/^gen-[0-9A-Za-z-]+$/.test(value)) return "gen-bad-charset";
  return "gen-rejected";
}

function providerIdForLog(value: string | null, apiKey: string): string {
  if (!value) return "";
  if (apiKey && value.includes(apiKey)) return "[omitted]";
  if (/data:|iVBORw0KGgo|\/9j\/|R0lGOD|UklGR|authorization|bearer/i.test(value)) return "[omitted]";
  if (value.length > 200) return "[omitted]";
  return value;
}

function redactLogText(value: string, apiKey: string): string {
  return redactBlobs(scrub(value, apiKey))
    .replace(/iVBORw0KGgo[A-Za-z0-9+/=]*/g, "[omitted]")
    .replace(/\/9j\/[A-Za-z0-9+/=]+/g, "[omitted]")
    .replace(/R0lGOD[A-Za-z0-9+/=]*/g, "[omitted]")
    .replace(/UklGR[A-Za-z0-9+/=]*/g, "[omitted]")
    .replace(/authorization\s*[:=]\s*\S+/gi, "authorization:[omitted]")
    .replace(/bearer\s+\S+/gi, "bearer [omitted]");
}

function logIdSaveFallback(error: DbError, providerId: string | null, apiKey: string): void {
  const line = {
    event: "generation_id_save_failed",
    code: error.code || null,
    message: redactLogText(error.message, apiKey).slice(0, 500),
    details: redactLogText(error.details, apiKey).slice(0, 500),
    hint: redactLogText(error.hint, apiKey).slice(0, 500),
    constraint: constraintName(error),
    providerGenerationId: providerIdForLog(providerId, apiKey),
    providerGenerationIdLength: providerId ? providerId.length : 0,
    providerGenerationIdShape: providerIdShape(providerId),
  };
  console.error(redactLogText(`generation_id_save_failed ${JSON.stringify(line)}`, apiKey));
}

function withoutCostColumns(row: GenerationInsert): Omit<GenerationInsert, "provider_generation_id" | "ceiling_usd" | "cost_is_actual"> {
  const { provider_generation_id, ceiling_usd, cost_is_actual, ...rest } = row;
  void provider_generation_id;
  void ceiling_usd;
  void cost_is_actual;
  return rest;
}

// Same primary key on every try. A lost response after a successful insert
// comes back as a duplicate key, which means the cost is already on the ledger.
// A missing cost column is retried without the new columns, and cost_usd stays.
// Any other failure is retried without the OpenRouter id, and the cost stays.
async function saveGeneration(
  supabase: SupabaseClient,
  row: GenerationInsert,
  apiKey: string,
): Promise<{ id: string; providerId: ProviderIdSave } | { error: string }> {
  let lastError = "The generation log returned no id.";
  let payload: GenerationInsert | Omit<GenerationInsert, "provider_generation_id" | "ceiling_usd" | "cost_is_actual"> = row;
  let providerId: ProviderIdSave = "stored";
  for (let attempt = 0; attempt < GENERATION_LOG_ATTEMPTS; attempt += 1) {
    const inserted = await supabase.from("generations").insert(payload).select("id").single();
    if (inserted.error) {
      // A duplicate means the first insert landed, including its OpenRouter id.
      if (inserted.error.code === DUPLICATE_KEY) return { id: row.id, providerId: "stored" };
      const dbError = dbErrorOf(inserted.error);
      if (dbError.message) lastError = dbError.message;
      if (providerId === "stored" && missingCostColumn(dbError)) {
        logIdSaveFallback(dbError, row.provider_generation_id, apiKey);
        providerId = "missing-column";
        payload = withoutCostColumns(row);
        continue;
      }
      if (providerId === "stored" && row.provider_generation_id) {
        logIdSaveFallback(dbError, row.provider_generation_id, apiKey);
        providerId = "dropped";
        payload = { ...row, provider_generation_id: null };
        continue;
      }
      continue;
    }
    if (inserted.data?.id) return { id: inserted.data.id, providerId };
  }
  return { error: lastError };
}

function logUnrecordedCost(
  details: {
    generationId: string;
    workspaceId: string;
    userId: string;
    modelId: string;
    prompt: string;
    inputTokens: number | null;
    outputTokens: number | null;
    imageCount: number | null;
    costUsd: number;
    error: string;
    refused?: boolean;
  },
  apiKey: string,
): void {
  const line = {
    event: "generation_cost_unlogged",
    generationId: details.generationId,
    workspaceId: details.workspaceId,
    userId: details.userId,
    modelId: details.modelId,
    prompt: scrub(details.prompt, apiKey),
    inputTokens: details.inputTokens,
    outputTokens: details.outputTokens,
    imageCount: details.imageCount,
    costUsd: details.costUsd,
    attempts: GENERATION_LOG_ATTEMPTS,
    error: scrub(details.error, apiKey),
    ...(details.refused ? { refused: true } : {}),
  };
  console.error(`generation_cost_unlogged ${JSON.stringify(line)}`);
}

const COST_COLUMNS_WARNING =
  "The OpenRouter id was not stored on the cost ledger. Run the latest database update, then make another post for the cost check.";

function resultWarning(
  charged: number | null,
  ceiling: number,
  logged: boolean,
  actual: boolean,
  providerId: ProviderIdSave,
  assetType: AssetType,
): string | undefined {
  const parts: string[] = [];
  if (actual && charged !== null && charged > ceiling) {
    const over = `OpenRouter charged ${dollars(charged)}, over the ${dollars(ceiling)} ceiling for this model.`;
    parts.push(logged ? `${over} The real cost was logged.` : over);
  }
  if (!actual) {
    parts.push(
      `OpenRouter did not report a cost for this call. The log shows the reserved estimate of ${dollars(charged ?? 0)}, not a measured charge.`,
    );
  }
  if (!logged) {
    const amount = charged !== null ? ` (${dollars(charged)})` : "";
    parts.push(
      actual
        ? `This call was paid${amount} but the cost could not be saved to the generation log after ${GENERATION_LOG_ATTEMPTS} tries. It has not been counted toward the monthly cap. Search the server log for generation_cost_unlogged.`
        : `The reserved estimate could not be saved to the generation log after ${GENERATION_LOG_ATTEMPTS} tries. It has not been counted toward the monthly cap. Search the server log for generation_cost_unlogged.`,
    );
  } else if (providerId === "missing-column") {
    parts.push(COST_COLUMNS_WARNING);
  } else if (providerId === "dropped") {
    parts.push(
      assetType === "image"
        ? "The picture's tracking ID wasn't saved, but its cost was recorded."
        : "The tracking ID wasn't saved, but its cost was recorded.",
    );
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}

// OpenRouter documents content-policy blocks as HTTP 403, and says a provider
// error can also arrive in a 200 body. Azure content filters are often HTTP 400.
// The live MAI sentence did not match the old wording list, and that list was
// only checked for HTTP 403 and 200. 400 and 422 count now. 5xx, auth, budget,
// and a plain bad request never count.
const MODERATION_STATUSES = new Set([200, 400, 403, 422]);
const MODERATION_CODES = new Set([
  "content_policy_violation",
  "image_content_policy_violation",
  "moderation_blocked",
  "content_safety_violation",
  "content_filter",
  "refusal",
  "responsibleaipolicyviolation",
  "responsible_ai_policy_violation",
]);
const POLICY_MESSAGE = new RegExp(
  [
    "\\bcontent policy",
    "\\bsafety system",
    "rejected by the safety",
    "\\bmoderation[_ -]?blocked",
    "\\bcontent[_ -]?safety",
    "\\brequest moderated",
    "\\bcontent moderated",
    "flagged by (?:our |a )?content",
    "\\bcontent moderation",
    "blocked\\b[\\s\\S]{0,80}?\\b(?:through|by|for)\\b[\\s\\S]{0,40}?\\bmoderation\\b",
    "\\bmoderated\\b",
    "\\bcontent[_ -]filter",
    "\\bresponsible[_ -]?ai",
    "responsibleaipolicyviolation",
  ].join("|"),
  "i",
);
const MESSAGE_TEXT_KEYS = new Set(["message", "detail", "error_description", "status", "details", "error"]);
const MESSAGE_NEST_KEYS = new Set(["error", "innererror", "metadata", "raw", "details", "message"]);

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function moderationCode(value: unknown): boolean {
  if (typeof value !== "string") return false;
  return MODERATION_CODES.has(value.trim().toLowerCase().replace(/[\s-]+/g, "_"));
}

function moderatedStatus(value: unknown): boolean {
  return typeof value === "string" && /^(request|content) moderated$/i.test(value.trim());
}

function reasonList(value: unknown): boolean {
  return Array.isArray(value) && value.some((item) => typeof item === "string" && item.trim().length > 0);
}

function rawSignals(raw: string, depth: number): boolean {
  const trimmed = raw.trim();
  if (moderatedStatus(trimmed)) return true;
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return false;
  try {
    return recordSignals(JSON.parse(trimmed) as unknown, depth + 1);
  } catch {
    return false;
  }
}

function metadataSignals(metadata: unknown, depth: number): boolean {
  const meta = asRecord(metadata);
  if (!meta || depth > 5) return false;
  if (moderationCode(meta.error_type) || moderationCode(meta.provider_code) || moderationCode(meta.code)) return true;
  if (reasonList(meta.reasons) || reasonList(meta["Moderation Reasons"])) return true;
  if (typeof meta.flagged_input === "string" && meta.flagged_input.trim()) return true;
  if (meta.flagged === true || asRecord(meta.moderation_details) || moderatedStatus(meta.status)) return true;
  if (typeof meta.raw === "string") return rawSignals(meta.raw, depth + 1);
  if (meta.raw) return recordSignals(meta.raw, depth + 1);
  return false;
}

// Structured codes and flags only. Wording is checked separately. Neither path
// searches prompt text or image bytes for these words. A non-empty flagged_input
// is itself a flag; its text is not compared to the wording list.
function recordSignals(value: unknown, depth: number): boolean {
  const record = asRecord(value);
  if (!record || depth > 5) return false;
  if (moderationCode(record.code) || moderationCode(record.error_type) || moderationCode(record.provider_code)) {
    return true;
  }
  if (record.finish_reason === "content_filter" || moderatedStatus(record.status)) return true;
  if (asRecord(record.moderation_details)) return true;
  if (reasonList(record.reasons) || reasonList(record["Moderation Reasons"])) return true;
  if (typeof record.refusal === "string" && record.refusal.trim()) return true;
  if (typeof record.flagged_input === "string" && record.flagged_input.trim()) return true;
  if (record.flagged === true) return true;
  const details = asRecord(record.details);
  if (details && (reasonList(details["Moderation Reasons"]) || reasonList(details.reasons))) return true;
  if (metadataSignals(record.metadata, depth + 1)) return true;
  if (recordSignals(record.error, depth + 1)) return true;
  if (recordSignals(record.innererror, depth + 1)) return true;
  const message = asRecord(record.message);
  if (message && typeof message.refusal === "string" && message.refusal.trim()) return true;
  const choices = record.choices;
  if (Array.isArray(choices) && recordSignals(choices[0], depth + 1)) return true;
  if (Array.isArray(record.data)) {
    for (const item of record.data) {
      const row = asRecord(item);
      if (row && recordSignals(row.error, depth + 1)) return true;
    }
  }
  return false;
}

const SKIPPED_MESSAGE_KEYS = new Set([
  "flagged_input",
  "prompt",
  "input",
  "b64_json",
  "url",
  "image",
  "image_url",
  "choices",
  "authorization",
]);

function moderationText(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 4000) return false;
  if (trimmed.length > 300 && !/\s/.test(trimmed)) return false;
  return POLICY_MESSAGE.test(trimmed);
}

function rawTextSignals(raw: string, depth: number): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.length > 20_000) return moderationText(trimmed.slice(0, 4000));
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) return parsed.some((item) => messageSignals(item, depth + 1));
      return messageSignals(parsed, depth + 1);
    } catch {
      return moderationText(trimmed);
    }
  }
  return moderationText(trimmed);
}

// Provider sentences, including ones nested under metadata.raw. Prompt fields
// and image payloads are skipped so a prompt that merely contains these words
// does not count.
function messageSignals(value: unknown, depth: number): boolean {
  if (depth > 6) return false;
  const record = asRecord(value);
  if (!record) return false;
  for (const [key, item] of Object.entries(record)) {
    const lower = key.toLowerCase();
    if (lower === "data" && Array.isArray(item)) {
      for (const entry of item) {
        const row = asRecord(entry);
        if (row && messageSignals(row.error, depth + 1)) return true;
      }
      continue;
    }
    if (SKIPPED_MESSAGE_KEYS.has(lower)) continue;
    if (lower === "raw" && typeof item === "string") {
      if (rawTextSignals(item, depth)) return true;
      continue;
    }
    if (typeof item === "string" && MESSAGE_TEXT_KEYS.has(lower) && moderationText(item)) return true;
    if (MESSAGE_NEST_KEYS.has(lower) && messageSignals(item, depth + 1)) return true;
  }
  return false;
}

function imagePayloadHasPicture(payload: unknown): boolean {
  const record = asRecord(payload);
  if (!record) return false;
  if (Array.isArray(record.data) && collectRecords(record.data).srcs.length > 0) return true;
  if (Array.isArray(record.choices)) {
    const message = asRecord(record.choices[0])?.message;
    if (collectMessage(message).srcs.length > 0) return true;
  }
  return false;
}

function budgetBlock(payload: unknown): boolean {
  const metadata = asRecord(asRecord(payload)?.error)?.metadata;
  const source = asRecord(metadata)?.limit_source;
  return typeof source === "string" && source.startsWith("openrouter_");
}

function isModerationRefusal(status: number, payload: unknown): boolean {
  if (!MODERATION_STATUSES.has(status)) return false;
  if (budgetBlock(payload)) return false;
  if (status === 200 && imagePayloadHasPicture(payload)) return false;
  if (recordSignals(payload, 0)) return true;
  return messageSignals(payload, 0);
}

const PROVIDER_OUTCOME = "generation_provider_outcome";
const PROMPT_PREVIEW_CHARS = 80;
const LOG_TEXT_CHARS = 240;
const OMITTED_LOG_KEYS = new Set([
  "authorization",
  "api_key",
  "apikey",
  "b64_json",
  "image",
  "images",
  "image_url",
  "flagged_input",
]);

function redactBlobs(value: string): string {
  return value
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+/gi, "[omitted]")
    .replace(/[A-Za-z0-9+/]{200,}={0,2}/g, "[omitted]");
}

function loggedString(value: string, apiKey: string, limit: number): string {
  const clean = redactBlobs(scrub(value, apiKey)).replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit)}...`;
}

function sanitizeForLog(value: unknown, apiKey: string, depth: number): unknown {
  if (depth > 6) return "[truncated]";
  if (typeof value === "string") {
    if (value.length > 200 && !/\s/.test(value.slice(0, 200))) return "[omitted]";
    return loggedString(value, apiKey, LOG_TEXT_CHARS);
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 10).map((item) => sanitizeForLog(item, apiKey, depth + 1));
  const record = asRecord(value);
  if (!record) return null;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) {
    const lower = key.toLowerCase();
    if (OMITTED_LOG_KEYS.has(lower)) {
      out[key] = "[omitted]";
      continue;
    }
    if (lower === "prompt" || lower === "input") {
      out[key] = typeof item === "string" ? loggedString(item, apiKey, PROMPT_PREVIEW_CHARS) : "[omitted]";
      continue;
    }
    out[key] = sanitizeForLog(item, apiKey, depth + 1);
  }
  return out;
}

function errorCodeOf(payload: unknown, apiKey: string): string | number | null {
  const code = asRecord(asRecord(payload)?.error)?.code;
  if (typeof code === "number" && Number.isFinite(code)) return code;
  if (typeof code === "string" && code.trim()) return loggedString(code, apiKey, 120);
  return null;
}

function errorForLog(payload: unknown, apiKey: string): { bodyKeys: string[]; error: unknown } | null {
  const record = asRecord(payload);
  if (!record) return null;
  const bodyKeys = Object.keys(record).slice(0, 30);
  if ("error" in record) return { bodyKeys, error: sanitizeForLog(record.error, apiKey, 0) };
  const picked: Record<string, unknown> = {};
  for (const key of ["message", "code", "metadata", "status", "details", "type"]) {
    if (key in record) picked[key] = record[key];
  }
  return { bodyKeys, error: Object.keys(picked).length > 0 ? sanitizeForLog(picked, apiKey, 0) : null };
}

function logProviderOutcome(
  details: {
    moderation: boolean;
    httpStatus: number | null;
    modelId: string;
    prompt: string;
    payload: unknown;
    message: string;
  },
  apiKey: string,
): void {
  const shaped = details.payload === null || details.payload === undefined ? null : errorForLog(details.payload, apiKey);
  const line = {
    event: PROVIDER_OUTCOME,
    moderation: details.moderation,
    httpStatus: details.httpStatus,
    modelId: details.modelId,
    errorCode: details.payload === null || details.payload === undefined ? null : errorCodeOf(details.payload, apiKey),
    message: loggedString(details.message, apiKey, LOG_TEXT_CHARS),
    ...(shaped ? { bodyKeys: shaped.bodyKeys, error: shaped.error } : {}),
    prompt: loggedString(details.prompt, apiKey, PROMPT_PREVIEW_CHARS),
  };
  const encoded = `${PROVIDER_OUTCOME} ${JSON.stringify(line)}`;
  if (details.moderation) console.warn(encoded);
  else console.error(encoded);
}

function reportedUsage(payload: unknown): Usage | null {
  const record = asRecord(payload);
  if (!record) return null;
  if (asRecord(record.usage)) return record.usage as Usage;
  const metadata = asRecord(asRecord(record.error)?.metadata);
  if (metadata && asRecord(metadata.usage)) return metadata.usage as Usage;
  return null;
}

type CallContext = {
  prompt: string;
  images: readonly GenerateImageInput[];
  assetType: AssetType;
  workspaceId: string;
  userId: string;
  supabase: SupabaseClient;
  fetchImpl: typeof fetch;
  apiKey: string;
  imageSeed: number | null;
  imageInput: "edit" | "reference" | "none";
  referenceDropped: boolean;
};

type ModelAttempt =
  | { kind: "ok"; holdId: string; parsed: PricedCall; ceilingMicros: number }
  | {
      kind: "refused";
      holdId: string | null;
      costMicros: number | null;
      costIsActual: boolean;
      providerGenerationId: string;
      inputTokens: number | null;
      outputTokens: number | null;
      ceilingMicros: number;
    };

type RefusalRecord = {
  modelId: string;
  costMicros: number;
  logged: boolean;
  generationId: string;
  providerGenerationId: string;
  costIsActual: boolean;
  ceilingMicros: number;
  calledAt: string;
};

type SpendRpc = {
  ok?: boolean;
  code?: string;
  hold_id?: unknown;
  cap_usd?: unknown;
  spent_usd?: unknown;
  held_usd?: unknown;
};

function spendKind(ctx: CallContext): string {
  if (ctx.assetType === "image" && ctx.imageInput === "edit") return "image_edit";
  if (ctx.assetType === "image" && ctx.imageInput === "reference") return "image_reference";
  return ctx.assetType;
}

function capRefusalMessage(reservedMicros: number, result: SpendRpc): string {
  const cap = toMicros(result.cap_usd);
  if (cap === 0) return "This workspace's monthly cap is $0, so generation is turned off.";
  const spent = toMicros(result.spent_usd) ?? 0;
  const held = toMicros(result.held_usd) ?? 0;
  const left = cap === null ? 0 : Math.max(cap - spent - held, 0);
  return `This call could cost up to ${dollars(reservedMicros)} and ${dollars(left)} is left this month.`;
}

function logHold(event: string, ctx: CallContext, holdId: string, detail: string): void {
  console.error(
    `${event} ${JSON.stringify({ holdId, workspaceId: ctx.workspaceId, detail: scrub(detail, ctx.apiKey).slice(0, 200) })}`,
  );
}

// One database step: lock the workspace, count settled spend and open holds,
// and insert the hold. A refusal is a result, not a second read of the view.
async function reserveSpend(ctx: CallContext, reservedMicros: number, kind: string): Promise<string> {
  const response = await ctx.supabase.rpc("reserve_spend", {
    p_workspace_id: ctx.workspaceId,
    p_ceiling_usd: (reservedMicros / MICRO).toFixed(6),
    p_kind: kind,
    p_user_id: ctx.userId,
  });
  if (response.error) {
    throw new GatewayError(scrub(`Could not read this month's spend: ${response.error.message}`, ctx.apiKey));
  }
  const result = asRecord(response.data);
  if (!result) throw new GatewayError("Could not read this month's spend.");
  if (result.ok === true && typeof result.hold_id === "string" && result.hold_id.length > 0) {
    return result.hold_id;
  }
  if (result.code === "cap") throw new SpendCapError(capRefusalMessage(reservedMicros, result));
  if (result.code === "missing") throw new GatewayError("That workspace has no spend record.", 404);
  throw new GatewayError("Could not reserve this month's spend.", 403);
}

async function settleSpend(ctx: CallContext, holdId: string, costUsd: number): Promise<void> {
  try {
    const response = await ctx.supabase.rpc("settle_spend", {
      p_hold_id: holdId,
      p_cost_usd: costUsd.toFixed(6),
    });
    const result = asRecord(response.data);
    if (response.error || !result || result.ok !== true) {
      logHold("spend_hold_settle_failed", ctx, holdId, response.error?.message ?? String(result?.code ?? "not settled"));
    }
  } catch (error) {
    logHold("spend_hold_settle_failed", ctx, holdId, error instanceof Error ? error.message : "settle failed");
  }
}

async function releaseSpend(ctx: CallContext, holdId: string): Promise<void> {
  try {
    const response = await ctx.supabase.rpc("release_spend", { p_hold_id: holdId });
    const result = asRecord(response.data);
    if (response.error || !result || result.ok !== true) {
      logHold("spend_hold_release_failed", ctx, holdId, response.error?.message ?? String(result?.code ?? "not released"));
    }
  } catch (error) {
    logHold("spend_hold_release_failed", ctx, holdId, error instanceof Error ? error.message : "release failed");
  }
}

function declined(modelId: string, apiKey: string, prior: RefusalRecord | null = null): GatewayError {
  const error = new GatewayError(scrub(`${modelId} declined this prompt. No image was made.`, apiKey), 422);
  if (prior && prior.costMicros > 0) {
    error.chargedRefusal = {
      generationId: prior.logged ? prior.generationId : "",
      modelId: prior.modelId,
      costUsd: prior.costMicros / MICRO,
      ...(prior.logged ? {} : { costLogged: false as const }),
      providerGenerationId: prior.providerGenerationId,
      costIsActual: prior.costIsActual,
      ceilingUsd: prior.ceilingMicros / MICRO,
      calledAt: prior.calledAt,
    };
  }
  return error;
}

async function attemptModel(model: ModelChoice, ctx: CallContext, requestedAspect: string | null): Promise<ModelAttempt> {
  const imageApi = ctx.assetType === "image" && model.requestApi === "images";
  if (ctx.assetType === "video" || ctx.assetType === "audio") {
    throw new CostCeilingError(
      ctx.assetType === "video"
        ? "OpenRouter does not enforce a price ceiling for video, so this call was not sent."
        : "OpenRouter has no per-audio price ceiling, so this call was not sent.",
    );
  }
  // A requested shape does not change the reserved ceiling. The row's
  // per-image price is still the whole reserve. FLUX bills by resolution and
  // quality, not by shape. MAI and GPT Image bill by output tokens, so a
  // non-square picture can cost a different amount than the measured square.
  let sentAspect: string | null = null;
  if (imageApi) {
    imageQualityToSend(model);
    imageResolutionToSend(model);
    sentAspect = requestedAspect ? imageAspectRatioForModel(model.modelId, requestedAspect) : imageAspectRatioToSend(model);
    // Mutate the shared call so the generations row stores the prompt that was sent.
    // A fallback attempt replaces this line with the shape that model can make.
    if (requestedAspect && sentAspect) ctx.prompt = promptWithAspect(ctx.prompt, sentAspect);
  } else if (ctx.assetType === "image" && requestedAspect) {
    throw new CostCeilingError("This image model has no picture-shape parameter, so the call was not sent.");
  }
  if (!imageApi && (model.maxPromptUsdPerMillion <= 0 || model.maxCompletionUsdPerMillion <= 0)) {
    throw new CostCeilingError("This model has no token price ceiling, so the call was not sent.");
  }
  if (ctx.assetType === "image" && model.maxImageUsd <= 0) {
    throw new CostCeilingError("This image model has no per-image price ceiling, so the call was not sent.");
  }

  const editing = ctx.assetType === "image" && ctx.images.length > 0 && ctx.imageInput !== "reference";
  const referencing = ctx.imageInput === "reference" && ctx.images.length > 0;
  const outputReserved = reservationMicros(model, ctx.prompt, ctx.assetType === "text" ? ctx.images.length : 0);
  const inputReserved = editing ? inputImageReserveMicros(model.modelId, ctx.images.length) : 0;
  let reserved = outputReserved + inputReserved;
  const rowCeiling = toMicros(model.maxCostUsd);
  if (rowCeiling === null) throw new GatewayError("The model ceiling is not a valid number.");
  // An edit's ceiling is the row ceiling plus the same input-picture reserve.
  // The output portion is still refused when it alone passes the row ceiling.
  // A reference photo does not raise that ceiling. The photo estimate can be
  // under the flat picture reserve, because that reserve is the whole ceiling.
  // The cap still holds the larger of the two, so photos never loosen it.
  // When the photo estimate itself passes the row ceiling, the call is refused.
  let ceiling = editing ? editCallCeilingMicros(rowCeiling, model.modelId, ctx.images.length) : rowCeiling;
  if (referencing) {
    const photoReserve = referenceCallMicros(model.modelId, ctx.images.length);
    ceiling = rowCeiling;
    if (photoReserve > ceiling) throw new CostCeilingError(PHOTO_OVER_CEILING_MESSAGE);
    reserved = Math.max(reserved, photoReserve);
  }
  if (reserved > ceiling) {
    throw new CostCeilingError(
      `This call could cost up to ${dollars(reserved)}, over the ${dollars(ceiling)} ceiling for this model.`,
    );
  }

  const holdId = await reserveSpend(ctx, reserved, spendKind(ctx));
  try {
  if (!ctx.apiKey) throw new GatewayError("OPENROUTER_API_KEY is not set.", 503);

  const endpoint = imageApi ? OPENROUTER_IMAGES_URL : OPENROUTER_URL;
  const seed = imageApi && imageModelAcceptsSeed(model.modelId) ? ctx.imageSeed : null;
  const requestBody = imageApi
    ? imageRequestBody(model, ctx.prompt, sentAspect, seed, ctx.images)
    : chatRequestBody(model, ctx.prompt, ctx.assetType, ctx.images);
  let response: Response;
  try {
    response = await ctx.fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ctx.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
      cache: "no-store",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not reach OpenRouter.";
    logProviderOutcome(
      {
        moderation: false,
        httpStatus: null,
        modelId: model.modelId,
        prompt: ctx.prompt,
        payload: null,
        message,
      },
      ctx.apiKey,
    );
    throw new GatewayError(scrub(message, ctx.apiKey));
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (imageApi) logImageReplyShape(response, null, ctx.apiKey);
    const message = `OpenRouter returned ${response.status} with an unreadable body.`;
    logProviderOutcome(
      {
        moderation: false,
        httpStatus: response.status,
        modelId: model.modelId,
        prompt: ctx.prompt,
        payload: null,
        message,
      },
      ctx.apiKey,
    );
    throw new GatewayError(scrub(message, ctx.apiKey));
  }

  if (imageApi) logImageReplyShape(response, payload, ctx.apiKey);
  const moderation = isModerationRefusal(response.status, payload);
  const refused = imageApi && moderation;
  if (moderation || !response.ok) {
    logProviderOutcome(
      {
        moderation,
        httpStatus: response.status,
        modelId: model.modelId,
        prompt: ctx.prompt,
        payload,
        message: providerMessage(payload, response.status),
      },
      ctx.apiKey,
    );
  }
  if (!response.ok && !refused) {
    throw new GatewayError(scrub(providerMessage(payload, response.status), ctx.apiKey));
  }
  const read = refused ? null : imageApi ? parseImageCall(payload) : parseCall(payload, ctx.assetType);
  const parsed = read ? { ...read, providerGenerationId: providerGenerationIdOf(payload, response) } : null;
  if (!parsed) {
    if (refused) {
      const usage = reportedUsage(payload);
      const providerGenerationId = providerGenerationIdOf(payload, response);
      let costMicros = usage ? toMicros(usage.cost) : null;
      let costIsActual = costMicros !== null;
      if (costMicros === null && providerGenerationId) {
        const looked = await lookupReportedCost(ctx.fetchImpl, ctx.apiKey, providerGenerationId);
        if (looked) {
          costMicros = Math.round(looked.costUsd * MICRO);
          costIsActual = true;
        }
      }
      const charged = costMicros !== null && costMicros > 0;
      if (!charged) await releaseSpend(ctx, holdId);
      return {
        kind: "refused",
        holdId: charged ? holdId : null,
        costMicros,
        costIsActual,
        providerGenerationId,
        inputTokens: usage ? whole(usage.prompt_tokens) : null,
        outputTokens: usage ? whole(usage.completion_tokens) : null,
        ceilingMicros: ceiling,
      };
    }
    const usage = payload && typeof payload === "object" ? (payload as { usage?: Usage }).usage : undefined;
    const sawCost = toMicros(usage?.cost) !== null;
    const message =
      sawCost && (imageApi || ctx.assetType === "image")
        ? EMPTY_IMAGE
        : "OpenRouter returned no usable reply, so nothing was logged.";
    logProviderOutcome(
      {
        moderation: false,
        httpStatus: response.status,
        modelId: model.modelId,
        prompt: ctx.prompt,
        payload,
        message,
      },
      ctx.apiKey,
    );
    throw new GatewayError(message);
  }

  return { kind: "ok", holdId, parsed: await priceCall(parsed, reserved, ctx), ceilingMicros: ceiling };
  } catch (error) {
    await releaseSpend(ctx, holdId);
    throw error;
  }
}

async function recordRefusal(model: ModelChoice, attempt: Extract<ModelAttempt, { kind: "refused" }>, ctx: CallContext): Promise<RefusalRecord> {
  const costMicros = attempt.costMicros;
  const calledAt = new Date().toISOString();
  const uncharged: RefusalRecord = {
    modelId: model.modelId,
    costMicros: 0,
    logged: false,
    generationId: "",
    providerGenerationId: attempt.providerGenerationId,
    costIsActual: false,
    ceilingMicros: attempt.ceilingMicros,
    calledAt,
  };
  if (costMicros === null || costMicros <= 0) {
    const line = {
      event: "generation_moderation_refused",
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      modelId: model.modelId,
      prompt: scrub(ctx.prompt, ctx.apiKey),
      charged: false,
      costUsd: costMicros === null ? null : 0,
      providerGenerationId: attempt.providerGenerationId || null,
    };
    console.warn(`generation_moderation_refused ${JSON.stringify(line)}`);
    return uncharged;
  }

  const generationId = crypto.randomUUID();
  const saved = await saveGeneration(ctx.supabase, {
    id: generationId,
    workspace_id: ctx.workspaceId,
    user_id: ctx.userId,
    model_id: model.modelId,
    prompt: ctx.prompt,
    input_tokens: attempt.inputTokens,
    output_tokens: attempt.outputTokens,
    image_count: 0,
    cost_usd: costMicros / MICRO,
    provider_generation_id: attempt.providerGenerationId || null,
    ceiling_usd: attempt.ceilingMicros / MICRO,
    cost_is_actual: attempt.costIsActual,
    refused: true,
  }, ctx.apiKey);
  if (!("id" in saved)) {
    logUnrecordedCost(
      {
        generationId,
        workspaceId: ctx.workspaceId,
        userId: ctx.userId,
        modelId: model.modelId,
        prompt: ctx.prompt,
        inputTokens: attempt.inputTokens,
        outputTokens: attempt.outputTokens,
        imageCount: 0,
        costUsd: costMicros / MICRO,
        error: saved.error,
        refused: true,
      },
      ctx.apiKey,
    );
    if (attempt.holdId) await releaseSpend(ctx, attempt.holdId);
    return { ...uncharged, costMicros, costIsActual: attempt.costIsActual, generationId: "", logged: false };
  }
  if (attempt.holdId) await settleSpend(ctx, attempt.holdId, costMicros / MICRO);
  return {
    ...uncharged,
    costMicros,
    logged: true,
    generationId: saved.id,
    costIsActual: attempt.costIsActual,
  };
}

function chargedRefusalWarning(record: RefusalRecord | null): string | undefined {
  if (!record || record.costMicros <= 0) return undefined;
  const amount = dollars(record.costMicros);
  if (record.logged) {
    return `${record.modelId} declined this prompt and OpenRouter reported a charge of ${amount}. That cost was logged.`;
  }
  return `${record.modelId} declined this prompt and OpenRouter reported a charge of ${amount}, but that cost could not be saved to the generation log after ${GENERATION_LOG_ATTEMPTS} tries. It has not been counted toward the monthly cap. Search the server log for generation_cost_unlogged.`;
}

async function completeCall(
  model: ModelChoice,
  attempt: Extract<ModelAttempt, { kind: "ok" }>,
  ctx: CallContext,
  fallbackFromModelId: string | null,
  priorRefusal: RefusalRecord | null,
  switchedFrom: string | null,
): Promise<GenerateResult> {
  const parsed = attempt.parsed;
  const calledAt = new Date().toISOString();
  const generationId = crypto.randomUUID();
  const saved = await saveGeneration(ctx.supabase, {
    id: generationId,
    workspace_id: ctx.workspaceId,
    user_id: ctx.userId,
    model_id: model.modelId,
    prompt: ctx.prompt,
    input_tokens: parsed.inputTokens,
    output_tokens: parsed.outputTokens,
    image_count: parsed.imageCount,
    cost_usd: parsed.costUsd,
    provider_generation_id: parsed.providerGenerationId || null,
    ceiling_usd: attempt.ceilingMicros / MICRO,
    cost_is_actual: parsed.costIsActual,
    ...(fallbackFromModelId ? { fallback_from_model_id: fallbackFromModelId } : {}),
  }, ctx.apiKey);
  const logged = "id" in saved;
  if (!logged) {
    logUnrecordedCost(
      {
        generationId,
        workspaceId: ctx.workspaceId,
        userId: ctx.userId,
        modelId: model.modelId,
        prompt: ctx.prompt,
        inputTokens: parsed.inputTokens,
        outputTokens: parsed.outputTokens,
        imageCount: parsed.imageCount,
        costUsd: parsed.costUsd,
        error: saved.error,
      },
      ctx.apiKey,
    );
    await releaseSpend(ctx, attempt.holdId);
  } else {
    await settleSpend(ctx, attempt.holdId, parsed.costUsd);
  }

  const charged = toMicros(parsed.costUsd);
  const warning = [
    resultWarning(
      charged,
      attempt.ceilingMicros,
      logged,
      parsed.costIsActual,
      logged ? saved.providerId : "stored",
      ctx.assetType,
    ),
    chargedRefusalWarning(priorRefusal),
  ]
    .filter((part): part is string => Boolean(part))
    .join(" ");
  const images = parsed.images.map((src) => scrub(src, ctx.apiKey)).filter((src) => src.length > 0);
  const madeBy = fallbackFromModelId
    ? `Made by ${model.modelId} because ${fallbackFromModelId} declined this prompt.`
    : "";
  const dropped = ctx.referenceDropped ? PHOTO_FALLBACK_DROPPED : "";
  const fallbackNote = [madeBy, dropped].filter(Boolean).join(" ") || undefined;
  const chargedRefusal =
    priorRefusal && priorRefusal.costMicros > 0
      ? {
          generationId: priorRefusal.logged ? priorRefusal.generationId : "",
          modelId: priorRefusal.modelId,
          costUsd: priorRefusal.costMicros / MICRO,
          ...(priorRefusal.logged ? {} : { costLogged: false as const }),
          providerGenerationId: priorRefusal.providerGenerationId,
          costIsActual: priorRefusal.costIsActual,
          ceilingUsd: priorRefusal.ceilingMicros / MICRO,
          calledAt: priorRefusal.calledAt,
        }
      : undefined;

  return {
    generationId: logged ? saved.id : "",
    modelId: model.modelId,
    reply: scrub(parsed.reply, ctx.apiKey),
    inputTokens: parsed.inputTokens,
    outputTokens: parsed.outputTokens,
    imageCount: parsed.imageCount,
    costUsd: parsed.costUsd,
    providerGenerationId: parsed.providerGenerationId,
    costIsActual: parsed.costIsActual,
    ceilingUsd: attempt.ceilingMicros / MICRO,
    calledAt,
    ...(images.length > 0 ? { images } : {}),
    ...(logged ? {} : { costLogged: false as const }),
    ...(warning ? { warning } : {}),
    ...(fallbackFromModelId ? { fallbackFromModelId } : {}),
    ...(fallbackNote ? { fallbackNote: scrub(fallbackNote, ctx.apiKey) } : {}),
    ...(chargedRefusal ? { chargedRefusal } : {}),
    ...(ctx.assetType === "image" && ctx.images.length > 0 && ctx.imageInput !== "reference"
      ? {
          editSwitched: Boolean(switchedFrom),
          ...(switchedFrom ? { editSwitchedFromModelId: switchedFrom } : {}),
        }
      : {}),
  };
}

async function findEditModel(supabase: SupabaseClient, skip: ReadonlySet<string>): Promise<ModelChoice | null> {
  // FLUX first, then GPT Image. A tier whose model cannot edit, including MAI, is skipped.
  for (const tier of ["draft", "best", "standard"] as const) {
    let row: ModelChoice;
    try {
      row = await getModel(supabase, "image", tier);
    } catch {
      continue;
    }
    if (skip.has(row.modelId) || !modelCanEdit(row.modelId)) continue;
    return row;
  }
  return null;
}

async function modelForEdit(
  supabase: SupabaseClient,
  model: ModelChoice,
  editing: boolean,
): Promise<{ model: ModelChoice; switchedFrom: string | null }> {
  if (!editing || modelCanEdit(model.modelId)) return { model, switchedFrom: null };
  const choice = editModelFor(model.modelId);
  try {
    const preferred = await getModel(supabase, "image", choice.qualityTier);
    if (modelCanEdit(preferred.modelId) && preferred.modelId !== model.modelId) {
      return { model: preferred, switchedFrom: model.modelId };
    }
  } catch {
    // The preferred row is missing. Another editor on the list can still run.
  }
  const other = await findEditModel(supabase, new Set([model.modelId]));
  if (!other) throw new GatewayError("No picture editor is available.", 400);
  return { model: other, switchedFrom: model.modelId };
}

async function imageFallback(
  supabase: SupabaseClient,
  model: ModelChoice,
  editing: boolean,
): Promise<{ kind: "model"; model: ModelChoice } | { kind: "none" } | { kind: "missing" }> {
  const tier = model.fallbackQualityTier;
  if (!tier) return { kind: "none" };
  let configured: ModelChoice;
  try {
    configured = await getModel(supabase, "image", tier);
  } catch {
    return { kind: "missing" };
  }
  if (configured.modelId === model.modelId) return { kind: "none" };
  if (!editing || modelCanEdit(configured.modelId)) return { kind: "model", model: configured };
  const other = await findEditModel(supabase, new Set([model.modelId, configured.modelId]));
  if (other) return { kind: "model", model: other };
  return { kind: "none" };
}

export async function generate(request: GenerateRequest, deps: GatewayDeps = {}): Promise<GenerateResult> {
  const prompt = request.prompt.trim();
  if (!prompt) throw new GatewayError("Write a prompt first.", 400);
  if (prompt.length > 100_000) throw new GatewayError("Prompts are limited to 100000 characters.", 400);
  if (!UUID.test(request.workspaceId) || !UUID.test(request.userId)) {
    throw new GatewayError("A workspace and a user are required.", 400);
  }

  const images = normalizeImages(request.images);
  const reference = request.assetType === "image" && request.imageInput === "reference";
  if (images.length > 0 && request.assetType !== "text" && request.assetType !== "image") {
    throw new GatewayError("Photos can only be read by a text model.", 400);
  }
  if (request.assetType === "image" && images.length > 1 && !reference) {
    throw new GatewayError("An edit takes one picture.", 400);
  }
  const requestedAspect = request.assetType === "image" ? request.imageAspectRatio?.trim() || null : null;
  const supabase = deps.supabase ?? (await serviceClient());
  const fetchImpl = deps.fetchImpl ?? fetch;
  const apiKey = deps.apiKey !== undefined ? deps.apiKey : await openRouterKey();
  const lookedUp = await getModel(supabase, request.assetType, request.qualityTier);
  const chosen = await modelForEdit(supabase, lookedUp, request.assetType === "image" && images.length > 0 && !reference);
  const model = chosen.model;
  const ctx: CallContext = {
    prompt,
    images,
    assetType: request.assetType,
    workspaceId: request.workspaceId,
    userId: request.userId,
    supabase,
    fetchImpl,
    apiKey,
    imageSeed: request.assetType === "image" ? normalizedImageSeed(request.imageSeed) : null,
    imageInput: reference ? "reference" : request.assetType === "image" && images.length > 0 ? "edit" : "none",
    referenceDropped: false,
  };

  const first = await attemptModel(model, ctx, requestedAspect);
  if (first.kind === "ok") return completeCall(model, first, ctx, null, null, chosen.switchedFrom);

  const priorRefusal = await recordRefusal(model, first, ctx);
  const editing = request.assetType === "image" && images.length > 0 && !reference;
  const fallback =
    request.retryImageFallback === false ? { kind: "none" as const } : await imageFallback(supabase, model, editing);
  if (fallback.kind === "none") throw declined(model.modelId, apiKey, priorRefusal);
  if (fallback.kind === "missing") {
    throw new GatewayError(
      scrub(`${model.modelId} declined this prompt, and the fallback model is not available.`, apiKey),
      422,
    );
  }
  if (reference && !modelAcceptsReferenceImages(fallback.model.modelId)) {
    ctx.images = [];
    ctx.referenceDropped = true;
  }
  // One retry, and never the same model. The fallback row's own fallback is ignored.
  // An edit retries only a model that can edit. The fallback keeps the requested
  // picture shape. Each model maps it onto a ratio it accepts.
  const second = await attemptModel(fallback.model, ctx, requestedAspect);
  if (second.kind === "refused") {
    await recordRefusal(fallback.model, second, ctx);
    throw new GatewayError(
      scrub(
        `${model.modelId} declined this prompt, and ${fallback.model.modelId} declined it too. No image was made.`,
        apiKey,
      ),
      422,
    );
  }
  return completeCall(fallback.model, second, ctx, model.modelId, priorRefusal, chosen.switchedFrom);
}
