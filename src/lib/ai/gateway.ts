// Server-only OpenRouter entry point. Every model call goes through generate().
// SUPABASE_SERVICE_ROLE_KEY and OPENROUTER_API_KEY are read on the request,
// never from a NEXT_PUBLIC_ name, and never written to logs or responses.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getModel, type AssetType, type ModelChoice, type QualityTier } from "./models";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const MICRO = 1_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
};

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
      if (!part || typeof part !== "object" || (part as { type?: string }).type === "image_url") return "";
      const text = (part as { text?: unknown }).text;
      return typeof text === "string" ? text : "";
    })
    .join("")
    .trim();
}

function imageCountOf(message: unknown): number {
  if (!message || typeof message !== "object") return 0;
  const images = (message as { images?: unknown }).images;
  if (Array.isArray(images)) return images.length;
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return 0;
  return content.filter((part) => {
    const type = part && typeof part === "object" ? (part as { type?: string }).type : "";
    return type === "image_url" || type === "image";
  }).length;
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

function parseCall(payload: unknown, assetType: AssetType): ParsedCall | null {
  if (!payload || typeof payload !== "object") return null;
  const choices = (payload as { choices?: unknown }).choices;
  const usage = (payload as { usage?: Usage }).usage;
  if (!Array.isArray(choices) || !usage || typeof usage !== "object") return null;
  const message = (choices[0] as { message?: unknown } | undefined)?.message;
  const text = replyText(message);
  const images = imageCountOf(message);
  const cost = toMicros(usage.cost);
  if ((!text && images === 0) || cost === null) return null;
  return {
    reply: text || "Image ready.",
    inputTokens: whole(usage.prompt_tokens),
    outputTokens: whole(usage.completion_tokens),
    imageCount: images > 0 ? images : assetType === "image" ? 0 : null,
    costUsd: cost / MICRO,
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
  if (request.assetType === "video" || request.assetType === "audio") {
    throw new CostCeilingError(
      request.assetType === "video"
        ? "OpenRouter does not enforce a price ceiling for video, so this call was not sent."
        : "OpenRouter has no per-audio price ceiling, so this call was not sent.",
    );
  }
  if (model.maxPromptUsdPerMillion <= 0 || model.maxCompletionUsdPerMillion <= 0) {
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

  let response: Response;
  try {
    response = await fetchImpl(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: model.modelId,
        messages: [{ role: "user", content: prompt }],
        max_tokens: model.maxOutputTokens,
        provider: { max_price: maxPrice(model) },
        usage: { include: true },
        ...(request.assetType === "image" ? { modalities: ["image", "text"] } : {}),
      }),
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

  const parsed = parseCall(payload, request.assetType);
  if (!parsed) {
    throw new GatewayError("OpenRouter returned no usable reply or cost, so nothing was logged.");
  }

  const inserted = await supabase
    .from("generations")
    .insert({
      workspace_id: request.workspaceId,
      user_id: request.userId,
      model_id: model.modelId,
      prompt,
      input_tokens: parsed.inputTokens,
      output_tokens: parsed.outputTokens,
      image_count: parsed.imageCount,
      cost_usd: parsed.costUsd,
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data?.id) {
    throw new GatewayError(
      scrub(
        `The model answered, but the generation log could not be saved. ${inserted.error?.message ?? ""}`.trim(),
        apiKey,
      ),
      500,
    );
  }

  const charged = toMicros(parsed.costUsd);
  const warning =
    charged !== null && charged > ceiling
      ? `OpenRouter charged ${dollars(charged)}, over the ${dollars(ceiling)} ceiling for this model. The real cost was logged.`
      : undefined;

  return {
    generationId: inserted.data.id,
    modelId: model.modelId,
    reply: scrub(parsed.reply, apiKey),
    inputTokens: parsed.inputTokens,
    outputTokens: parsed.outputTokens,
    imageCount: parsed.imageCount,
    costUsd: parsed.costUsd,
    ...(warning ? { warning } : {}),
  };
}
