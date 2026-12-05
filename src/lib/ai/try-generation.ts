// The Admin "Try a generation" form is the only caller of POST /api/generate.
// A signed-in person who is not an app admin is refused before any model call.
// The monthly cap and moderation fallback still live in the gateway.

import { GatewayError, type GenerateRequest, type GenerateResult } from "@/lib/ai/gateway";
import {
  ASSET_TYPES,
  QUALITY_TIERS,
  ModelConfigError,
  type AssetType,
  type QualityTier,
} from "@/lib/ai/models";

const MAX_PROMPT_LENGTH = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = {
  workspaceId: string;
  assetType: AssetType;
  qualityTier: QualityTier;
  prompt: string;
};

export type MemberCheck = "yes" | "no" | "error";

export type TryGenerationDeps = {
  userId: string | null;
  isAdmin: boolean;
  memberOf: (workspaceId: string) => Promise<MemberCheck>;
  generate: (request: GenerateRequest) => Promise<GenerateResult>;
};

function listed<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

function readBody(value: unknown): Body | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId : "";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!UUID.test(workspaceId) || !prompt) return null;
  if (!listed(body.assetType, ASSET_TYPES) || !listed(body.qualityTier, QUALITY_TIERS)) return null;
  return { workspaceId, assetType: body.assetType, qualityTier: body.qualityTier, prompt };
}

export async function tryGenerationResponse(request: Request, deps: TryGenerationDeps): Promise<Response> {
  if (!deps.userId) return Response.json({ ok: false, error: "Sign in first." }, { status: 401 });
  if (!deps.isAdmin) return Response.json({ ok: false, error: "Not allowed." }, { status: 403 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Send a JSON body." }, { status: 400 });
  }
  const body = readBody(payload);
  if (!body) {
    return Response.json(
      { ok: false, error: "Send a workspace, asset type, quality tier, and prompt." },
      { status: 400 },
    );
  }
  if (body.prompt.length > MAX_PROMPT_LENGTH) {
    return Response.json({ ok: false, error: "Prompts are limited to 1000 characters." }, { status: 400 });
  }

  const member = await deps.memberOf(body.workspaceId);
  if (member === "error") {
    return Response.json({ ok: false, error: "Could not check workspace membership." }, { status: 500 });
  }
  if (member === "no") {
    return Response.json({ ok: false, error: "You are not a member of that workspace." }, { status: 403 });
  }

  try {
    const result = await deps.generate({
      workspaceId: body.workspaceId,
      userId: deps.userId,
      assetType: body.assetType,
      qualityTier: body.qualityTier,
      prompt: body.prompt,
    });
    return Response.json({
      ok: true,
      generationId: result.generationId,
      reply: result.reply,
      modelId: result.modelId,
      costUsd: result.costUsd,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      imageCount: result.imageCount,
      ...(result.images && result.images.length > 0 ? { images: result.images } : {}),
      ...(result.fallbackNote ? { fallbackNote: result.fallbackNote } : {}),
      ...(result.warning ? { warning: result.warning } : {}),
      ...(result.costLogged === false ? { costLogged: false } : {}),
    });
  } catch (error) {
    if (error instanceof GatewayError) {
      return Response.json({ ok: false, error: error.message }, { status: error.status });
    }
    if (error instanceof ModelConfigError) {
      return Response.json({ ok: false, error: error.message }, { status: 400 });
    }
    return Response.json({ ok: false, error: "Could not generate." }, { status: 500 });
  }
}
