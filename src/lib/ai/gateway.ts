// Server-only OpenRouter entry point. Every model call goes through generate().
// SUPABASE_SERVICE_ROLE_KEY and OPENROUTER_API_KEY are read on the request,
// never from a NEXT_PUBLIC_ name, and never written to logs or responses.
// Chat rows use chat completions and provider.max_price. Image rows with
// request_api = images use the Image API. That API has no max_price field, so
// the ceiling is enforced here: a per-image row reserves the stored per-image
// ceiling and refuses before the call when that amount would exceed the row
// or the monthly cap. Image draft stores 25 percent above its published price.
// Image standard and best store a temporary flat ceiling until a measured
// call replaces it. A charge above the ceiling is still logged.
// A paid call retries the generations insert. If that still fails, the cost is
// written to the server log as generation_cost_unlogged and the caller is told.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getModel, type AssetType, type ModelChoice, type QualityTier } from "./models";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_IMAGES_URL = "https://openrouter.ai/api/v1/images";
// Qualities other models may send. GPT Image is limited to "high" below.
// "max" is never sent.
const IMAGE_QUALITIES = new Set(["low", "medium", "high", "xhigh"]);
const IMAGE_RESOLUTIONS = new Set(["512", "768", "1K", "1.5K", "2K", "2.5K", "3.5K", "4K", "8K"]);
// MAI-Image 2.7's aspect_ratio list. A null shape is omitted from the request.
const IMAGE_ASPECT_RATIOS = new Set(["1:1", "4:3", "3:4", "16:9", "9:16", "3:2", "2:3", "auto"]);
const MICRO = 1_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GENERATION_LOG_ATTEMPTS = 3;
const DUPLICATE_KEY = "23505";

export class GatewayError extends Error {
  readonly status: number;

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

export type GenerateRequest = {
  workspaceId: string;
  userId: string;
  assetType: AssetType;
  qualityTier: QualityTier;
  prompt: string;
};

export type GenerateResult = {
  generationId: string;
  modelId: string;
  reply: string;
  inputTokens: number | null;
  outputTokens: number | null;
  imageCount: number | null;
  costUsd: number;
  // Renderable picture addresses for the test form. Never written to generations.
  images?: string[];
  // Present only when OpenRouter charged us and the generations insert did not stick.
  costLogged?: false;
  warning?: string;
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

type ParsedCall = {
  reply: string;
  inputTokens: number | null;
  outputTokens: number | null;
  imageCount: number | null;
  costUsd: number;
  images: string[];
};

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
function reservationMicros(model: ModelChoice, prompt: string): number {
  const promptPrice = toMicros(model.maxPromptUsdPerMillion) ?? 0;
  const completionPrice = toMicros(model.maxCompletionUsdPerMillion) ?? 0;
  const imagePrice = model.assetType === "image" ? (toMicros(model.maxImageUsd) ?? 0) : 0;
  const promptCost = Math.ceil((promptPrice * prompt.length) / MICRO);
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

function imageRequestBody(model: ModelChoice, prompt: string): Record<string, unknown> {
  const quality = imageQualityToSend(model);
  const resolution = imageResolutionToSend(model);
  const aspectRatio = imageAspectRatioToSend(model);
  return {
    model: model.modelId,
    prompt,
    n: 1,
    response_format: "url",
    ...(resolution ? { resolution } : {}),
    ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
    ...(quality ? { quality } : {}),
  };
}

function chatRequestBody(model: ModelChoice, prompt: string, assetType: AssetType): Record<string, unknown> {
  return {
    model: model.modelId,
    messages: [{ role: "user", content: prompt }],
    max_tokens: model.maxOutputTokens,
    provider: { max_price: maxPrice(model) },
    usage: { include: true },
    ...(assetType === "image" ? { modalities: ["image", "text"] } : {}),
  };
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

function parseImageCall(payload: unknown): ParsedCall | null {
  if (!payload || typeof payload !== "object") return null;
  const data = (payload as { data?: unknown }).data;
  const usage = (payload as { usage?: Usage }).usage;
  if (!Array.isArray(data) || !usage || typeof usage !== "object") return null;
  const collected = collectRecords(data);
  const cost = toMicros(usage.cost);
  if (collected.count === 0 || cost === null) return null;
  return {
    reply: visibleReply("", collected),
    inputTokens: whole(usage.prompt_tokens),
    outputTokens: whole(usage.completion_tokens),
    imageCount: collected.count,
    costUsd: cost / MICRO,
    images: collected.srcs,
  };
}

function parseCall(payload: unknown, assetType: AssetType): ParsedCall | null {
  if (!payload || typeof payload !== "object") return null;
  const choices = (payload as { choices?: unknown }).choices;
  const usage = (payload as { usage?: Usage }).usage;
  if (!Array.isArray(choices) || !usage || typeof usage !== "object") return null;
  const message = (choices[0] as { message?: unknown } | undefined)?.message;
  const text = replyText(message);
  const collected = collectMessage(message);
  const cost = toMicros(usage.cost);
  if ((!text && collected.count === 0) || cost === null) return null;
  return {
    reply: visibleReply(text, collected),
    inputTokens: whole(usage.prompt_tokens),
    outputTokens: whole(usage.completion_tokens),
    imageCount: collected.count > 0 ? collected.count : assetType === "image" ? 0 : null,
    costUsd: cost / MICRO,
    images: collected.srcs,
  };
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
};

// Same primary key on every try. A lost response after a successful insert
// comes back as a duplicate key, which means the cost is already on the ledger.
async function saveGeneration(
  supabase: SupabaseClient,
  row: GenerationInsert,
): Promise<{ id: string } | { error: string }> {
  let lastError = "The generation log returned no id.";
  for (let attempt = 0; attempt < GENERATION_LOG_ATTEMPTS; attempt += 1) {
    const inserted = await supabase.from("generations").insert(row).select("id").single();
    if (inserted.error) {
      if (inserted.error.code === DUPLICATE_KEY) return { id: row.id };
      const message = inserted.error.message.trim();
      if (message) lastError = message;
      continue;
    }
    if (inserted.data?.id) return { id: inserted.data.id };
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
  };
  console.error(`generation_cost_unlogged ${JSON.stringify(line)}`);
}

function resultWarning(charged: number | null, ceiling: number, logged: boolean): string | undefined {
  const parts: string[] = [];
  if (charged !== null && charged > ceiling) {
    const over = `OpenRouter charged ${dollars(charged)}, over the ${dollars(ceiling)} ceiling for this model.`;
    parts.push(logged ? `${over} The real cost was logged.` : over);
  }
  if (!logged) {
    const amount = charged !== null ? ` (${dollars(charged)})` : "";
    parts.push(
      `This call was paid${amount} but the cost could not be saved to the generation log after ${GENERATION_LOG_ATTEMPTS} tries. It has not been counted toward the monthly cap. Search the server log for generation_cost_unlogged.`,
    );
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}

export async function generate(request: GenerateRequest, deps: GatewayDeps = {}): Promise<GenerateResult> {
  const prompt = request.prompt.trim();
  if (!prompt) throw new GatewayError("Write a prompt first.", 400);
  if (prompt.length > 100_000) throw new GatewayError("Prompts are limited to 100000 characters.", 400);
  if (!UUID.test(request.workspaceId) || !UUID.test(request.userId)) {
    throw new GatewayError("A workspace and a user are required.", 400);
  }

  const supabase = deps.supabase ?? (await serviceClient());
  const fetchImpl = deps.fetchImpl ?? fetch;
  const apiKey = deps.apiKey !== undefined ? deps.apiKey : await openRouterKey();
  const model = await getModel(supabase, request.assetType, request.qualityTier);
  const imageApi = request.assetType === "image" && model.requestApi === "images";
  if (request.assetType === "video" || request.assetType === "audio") {
    throw new CostCeilingError(
      request.assetType === "video"
        ? "OpenRouter does not enforce a price ceiling for video, so this call was not sent."
        : "OpenRouter has no per-audio price ceiling, so this call was not sent.",
    );
  }
  // Resolve size and quality before the money checks so a forbidden quality is never priced or sent.
  if (imageApi) {
    imageQualityToSend(model);
    imageResolutionToSend(model);
    imageAspectRatioToSend(model);
  }
  // Chat rows need token rates because provider.max_price is how OpenRouter caps them.
  // A per-image Image API row can leave the token rates at 0: the published bill is the one image.
  if (!imageApi && (model.maxPromptUsdPerMillion <= 0 || model.maxCompletionUsdPerMillion <= 0)) {
    throw new CostCeilingError("This model has no token price ceiling, so the call was not sent.");
  }
  if (request.assetType === "image" && model.maxImageUsd <= 0) {
    throw new CostCeilingError("This image model has no per-image price ceiling, so the call was not sent.");
  }

  const reserved = reservationMicros(model, prompt);
  const ceiling = toMicros(model.maxCostUsd);
  if (ceiling === null) throw new GatewayError("The model ceiling is not a valid number.");
  if (reserved > ceiling) {
    throw new CostCeilingError(
      `This call could cost up to ${dollars(reserved)}, over the ${dollars(ceiling)} ceiling for this model.`,
    );
  }

  const spend = await supabase
    .from("workspace_monthly_spend")
    .select("monthly_spend_cap_usd, spend_usd")
    .eq("workspace_id", request.workspaceId)
    .maybeSingle();
  if (spend.error) {
    throw new GatewayError(scrub(`Could not read this month's spend: ${spend.error.message}`, apiKey));
  }
  if (!spend.data) throw new GatewayError("That workspace has no spend record.", 404);

  const cap = toMicros(spend.data.monthly_spend_cap_usd);
  const spent = toMicros(spend.data.spend_usd);
  if (cap === null || spent === null) {
    throw new GatewayError("Spend figures are not valid numbers.");
  }
  // A cap of 0 refuses even a free model. Any positive reservation also loses to it.
  if (cap === 0 || spent + reserved > cap) {
    throw new SpendCapError(
      cap === 0
        ? "This workspace's monthly cap is $0, so generation is turned off."
        : `This call could cost up to ${dollars(reserved)} and ${dollars(Math.max(cap - spent, 0))} is left this month.`,
    );
  }
  if (!apiKey) throw new GatewayError("OPENROUTER_API_KEY is not set.", 503);

  const endpoint = imageApi ? OPENROUTER_IMAGES_URL : OPENROUTER_URL;
  const requestBody = imageApi
    ? imageRequestBody(model, prompt)
    : chatRequestBody(model, prompt, request.assetType);

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
      cache: "no-store",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not reach OpenRouter.";
    throw new GatewayError(scrub(message, apiKey));
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new GatewayError(scrub(`OpenRouter returned ${response.status} with an unreadable body.`, apiKey));
  }
  if (!response.ok) {
    throw new GatewayError(scrub(providerMessage(payload, response.status), apiKey));
  }

  const parsed = imageApi ? parseImageCall(payload) : parseCall(payload, request.assetType);
  if (!parsed) {
    const usage = payload && typeof payload === "object" ? (payload as { usage?: Usage }).usage : undefined;
    const sawCost = toMicros(usage?.cost) !== null;
    throw new GatewayError(
      sawCost && (imageApi || request.assetType === "image")
        ? EMPTY_IMAGE
        : "OpenRouter returned no usable reply or cost, so nothing was logged.",
    );
  }

  const generationId = crypto.randomUUID();
  const saved = await saveGeneration(supabase, {
    id: generationId,
    workspace_id: request.workspaceId,
    user_id: request.userId,
    model_id: model.modelId,
    prompt,
    input_tokens: parsed.inputTokens,
    output_tokens: parsed.outputTokens,
    image_count: parsed.imageCount,
    cost_usd: parsed.costUsd,
  });
  const logged = "id" in saved;
  if (!logged) {
    logUnrecordedCost(
      {
        generationId,
        workspaceId: request.workspaceId,
        userId: request.userId,
        modelId: model.modelId,
        prompt,
        inputTokens: parsed.inputTokens,
        outputTokens: parsed.outputTokens,
        imageCount: parsed.imageCount,
        costUsd: parsed.costUsd,
        error: saved.error,
      },
      apiKey,
    );
  }

  const charged = toMicros(parsed.costUsd);
  const warning = resultWarning(charged, ceiling, logged);
  const images = parsed.images.map((src) => scrub(src, apiKey)).filter((src) => src.length > 0);

  return {
    generationId: logged ? saved.id : "",
    modelId: model.modelId,
    reply: scrub(parsed.reply, apiKey),
    inputTokens: parsed.inputTokens,
    outputTokens: parsed.outputTokens,
    imageCount: parsed.imageCount,
    costUsd: parsed.costUsd,
    ...(images.length > 0 ? { images } : {}),
    ...(logged ? {} : { costLogged: false as const }),
    ...(warning ? { warning } : {}),
  };
}
