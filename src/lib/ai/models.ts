// Enabled row from model_configs. The gateway (next PR) passes its server
// client. This module does not call OpenRouter and does not read OPENROUTER_MODEL.

import type { SupabaseClient } from "@supabase/supabase-js";

export const ASSET_TYPES = ["text", "image", "video", "audio"] as const;
export const QUALITY_TIERS = ["draft", "standard", "best"] as const;

export type AssetType = (typeof ASSET_TYPES)[number];
export type QualityTier = (typeof QUALITY_TIERS)[number];

export type ModelChoice = {
  assetType: AssetType;
  qualityTier: QualityTier;
  modelId: string;
  maxCostUsd: number;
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
  enabled?: boolean;
};

const columns = "asset_type, quality_tier, model_id, max_cost_usd, enabled";

function isListed(value: string, allowed: readonly string[]): boolean {
  return allowed.includes(value);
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

  const { data, error } = await supabase
    .from("model_configs")
    .select(columns)
    .eq("asset_type", assetType)
    .eq("quality_tier", qualityTier)
    .eq("enabled", true)
    .maybeSingle();

  if (error) {
    throw new ModelConfigError(`Model config lookup failed: ${error.message}`);
  }

  const row = rowOf(data);
  if (!row) {
    throw new ModelConfigError(`No enabled model for ${assetType}/${qualityTier}.`);
  }

  const modelId = typeof row.model_id === "string" ? row.model_id.trim() : "";
  const cost = maxCostUsd(row.max_cost_usd);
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

  return { assetType, qualityTier, modelId, maxCostUsd: cost };
}
