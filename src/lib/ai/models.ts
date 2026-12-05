// Enabled row from model_configs. The gateway passes its server client.
// This module does not call OpenRouter and does not read OPENROUTER_MODEL.

import type { SupabaseClient } from "@supabase/supabase-js";

export const ASSET_TYPES = ["text", "image", "video", "audio"] as const;
export const QUALITY_TIERS = ["draft", "standard", "best"] as const;

export type AssetType = (typeof ASSET_TYPES)[number];
export type QualityTier = (typeof QUALITY_TIERS)[number];
export type RequestApi = "chat" | "images";

export type ModelChoice = {
  assetType: AssetType;
  qualityTier: QualityTier;
  modelId: string;
  maxCostUsd: number;
  maxOutputTokens: number;
  maxPromptUsdPerMillion: number;
  maxCompletionUsdPerMillion: number;
  maxImageUsd: number;
  // chat: OpenRouter chat completions. images: the Image API.
  requestApi: RequestApi;
  imageResolution: string | null;
  imageQuality: string | null;
  imageAspectRatio: string | null;
  // Another tier to try once when this image model declines a prompt for content moderation.
  // Null means there is no fallback. The gateway never follows that row's own fallback.
  fallbackQualityTier: QualityTier | null;
};

export class ModelConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelConfigError";
  }
}

type ModelConfigRow = {
  asset_type?: string;
  quality_tier?: string;
  model_id?: string;
  max_cost_usd?: number | string;
  max_output_tokens?: number | string;
  max_prompt_usd_per_million?: number | string;
  max_completion_usd_per_million?: number | string;
  max_image_usd?: number | string;
  enabled?: boolean;
  request_api?: string | null;
  image_resolution?: string | null;
  image_quality?: string | null;
  image_aspect_ratio?: string | null;
  fallback_quality_tier?: string | null;
};

const columns =
  "asset_type, quality_tier, model_id, max_cost_usd, max_output_tokens, max_prompt_usd_per_million, max_completion_usd_per_million, max_image_usd, enabled";

const columnsWithCall = `${columns}, request_api, image_resolution, image_quality`;
const columnsWithAspect = `${columnsWithCall}, image_aspect_ratio`;
const columnsWithFallback = `${columnsWithAspect}, fallback_quality_tier`;

function isListed(value: string, allowed: readonly string[]): boolean {
  return allowed.includes(value);
}

function positiveInt(value: unknown): number | null {
  if (typeof value === "string" && value.trim()) value = Number(value);
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) return null;
  return value;
}

function maxCostUsd(value: unknown): number | null {
  if (typeof value === "string" && value.trim() === "") return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

function rowOf(value: unknown): ModelConfigRow | null {
  if (!value || typeof value !== "object") return null;
  return value as ModelConfigRow;
}

type QueryError = { message?: string; code?: string };

// The call columns ship in a later migration. Until that SQL is applied,
// Postgres reports 42703 and PostgREST reports PGRST204. The message names the
// missing column. A missing aspect-ratio column keeps the earlier Image API
// columns. A missing request_api column keeps the chat path.
function missingCallColumn(error: QueryError): boolean {
  return /request_api|image_resolution|image_quality/.test(error.message ?? "");
}

function missingAspectColumn(error: QueryError): boolean {
  return /image_aspect_ratio/.test(error.message ?? "");
}

function missingFallbackColumn(error: QueryError): boolean {
  return /fallback_quality_tier/.test(error.message ?? "");
}

function requestApiOf(value: unknown): RequestApi {
  if (value === undefined || value === null || value === "") return "chat";
  if (value === "chat" || value === "images") return value;
  throw new ModelConfigError("Enabled model has an invalid call type.");
}

function imageSetting(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new ModelConfigError("Enabled model has an invalid image setting.");
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function isQualityTier(value: string): value is QualityTier {
  return isListed(value, QUALITY_TIERS);
}

function fallbackTierOf(value: unknown, qualityTier: QualityTier): QualityTier | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !isQualityTier(value)) {
    throw new ModelConfigError("Enabled model has an invalid fallback tier.");
  }
  if (value === qualityTier) {
    throw new ModelConfigError("Enabled model cannot fall back to its own tier.");
  }
  return value;
}

export async function getModel(
  supabase: SupabaseClient,
  assetType: AssetType,
  qualityTier: QualityTier,
): Promise<ModelChoice> {
  if (!isListed(assetType, ASSET_TYPES)) {
    throw new ModelConfigError("Unknown asset type.");
  }
  if (!isListed(qualityTier, QUALITY_TIERS)) {
    throw new ModelConfigError("Unknown quality tier.");
  }

  const lookup = (selected: string) =>
    supabase
      .from("model_configs")
      .select(selected)
      .eq("asset_type", assetType)
      .eq("quality_tier", qualityTier)
      .eq("enabled", true)
      .maybeSingle();

  let { data, error } = await lookup(columnsWithFallback);
  if (error && missingFallbackColumn(error)) {
    ({ data, error } = await lookup(columnsWithAspect));
  }
  if (error && missingAspectColumn(error) && !missingCallColumn(error)) {
    ({ data, error } = await lookup(columnsWithCall));
  }
  if (error && missingCallColumn(error)) {
    ({ data, error } = await lookup(columns));
  }

  if (error) {
    throw new ModelConfigError(`Model config lookup failed: ${error.message}`);
  }

  const row = rowOf(data);
  if (!row) {
    throw new ModelConfigError(`No enabled model for ${assetType}/${qualityTier}.`);
  }

  const modelId = typeof row.model_id === "string" ? row.model_id.trim() : "";
  const cost = maxCostUsd(row.max_cost_usd);
  const maxOutputTokens = positiveInt(row.max_output_tokens);
  const maxPromptUsdPerMillion = maxCostUsd(row.max_prompt_usd_per_million);
  const maxCompletionUsdPerMillion = maxCostUsd(row.max_completion_usd_per_million);
  const maxImageUsd = maxCostUsd(row.max_image_usd);
  const matches =
    row.enabled === true && row.asset_type === assetType && row.quality_tier === qualityTier;
  if (!matches) {
    throw new ModelConfigError(`Enabled model row did not match ${assetType}/${qualityTier}.`);
  }
  if (!modelId) {
    throw new ModelConfigError(`Enabled model for ${assetType}/${qualityTier} is missing a model id.`);
  }
  if (cost === null) {
    throw new ModelConfigError(`Enabled model for ${assetType}/${qualityTier} has an invalid max cost.`);
  }
  if (maxOutputTokens === null) {
    throw new ModelConfigError(`Enabled model for ${assetType}/${qualityTier} has an invalid output token cap.`);
  }
  if (
    maxPromptUsdPerMillion === null ||
    maxCompletionUsdPerMillion === null ||
    maxImageUsd === null
  ) {
    throw new ModelConfigError(`Enabled model for ${assetType}/${qualityTier} has an invalid price limit.`);
  }

  return {
    assetType,
    qualityTier,
    modelId,
    maxCostUsd: cost,
    maxOutputTokens,
    maxPromptUsdPerMillion,
    maxCompletionUsdPerMillion,
    maxImageUsd,
    requestApi: requestApiOf(row.request_api),
    imageResolution: imageSetting(row.image_resolution),
    imageQuality: imageSetting(row.image_quality),
    imageAspectRatio: imageSetting(row.image_aspect_ratio),
    fallbackQualityTier: fallbackTierOf(row.fallback_quality_tier, qualityTier),
  };
}
