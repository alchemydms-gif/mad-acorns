import { connection } from "next/server";
import { GatewayError, generate } from "@/lib/ai/gateway";
import {
  ASSET_TYPES,
  QUALITY_TIERS,
  ModelConfigError,
  type AssetType,
  type QualityTier,
} from "@/lib/ai/models";
import { createClient } from "@/lib/supabase/server";
import { viewerIsAdmin } from "@/lib/workspaces";

const MAX_PROMPT_LENGTH = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = {
  workspaceId: string;
  assetType: AssetType;
  qualityTier: QualityTier;
  prompt: string;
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

export async function POST(request: Request) {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return Response.json({ ok: false, error: "Sign in first." }, { status: 401 });
  // This route is the Admin test form. The monthly cap still runs inside generate().
  if (!(await viewerIsAdmin(supabase))) {
    return Response.json({ ok: false, error: "Only the app admin can try a generation." }, { status: 403 });
  }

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

  const member = await supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("workspace_id", body.workspaceId)
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (member.error) {
    return Response.json({ ok: false, error: "Could not check workspace membership." }, { status: 500 });
  }
  if (!member.data) {
    return Response.json({ ok: false, error: "You are not a member of that workspace." }, { status: 403 });
  }

  try {
    const result = await generate({
      workspaceId: body.workspaceId,
      userId: data.user.id,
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
