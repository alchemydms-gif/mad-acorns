"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GatewayError, SpendCapError } from "@/lib/ai/gateway";
import { applyShapeIntent, briefErrorMessage, saveBriefEdit } from "@/lib/brief-shape";
import { SAVE_MESSAGE, type ShapeActionResult } from "@/lib/brief-view";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId } from "@/lib/workspace-choice";
import { listMyWorkspaces } from "@/lib/workspaces";

const FIXTURE_COOKIE = "mad_acorns_shape_fixture";

const CANNED = JSON.stringify({
  tones: ["Calm"],
  postType: "Carousel",
  look: "Illustration",
  goal: "Share know-how",
  takeaway: "Model takeaway that should lose.",
  mustInclude: "Habaneros from the garden.",
  callToAction: "Ask a question",
  timing: "this weekend",
});

type FixtureMode = "off" | "ok" | "cap" | "moderation" | "provider" | "bad";

function fixtureMode(cookie: string | undefined): FixtureMode {
  if (process.env.MAD_ACORNS_SHAPE_FIXTURE !== "1" || process.env.NODE_ENV === "production") return "off";
  if (cookie === "cap" || cookie === "moderation" || cookie === "provider" || cookie === "bad") return cookie;
  return "ok";
}

function briefSaveFails(cookie: string | undefined): boolean {
  return process.env.MAD_ACORNS_SHAPE_FIXTURE === "1" && process.env.NODE_ENV !== "production" && cookie === "fail";
}

function fixtureReply() {
  return {
    generationId: "fixture",
    modelId: "fixture/brief",
    inputTokens: 1,
    outputTokens: 1,
    imageCount: null,
    costUsd: 0,
  };
}

function fixtureGenerate(mode: FixtureMode) {
  if (mode === "off") return undefined;
  return async () => {
    if (mode === "cap") throw new SpendCapError("This call could cost up to $0.15 and $0.00 is left this month.");
    if (mode === "moderation") throw new GatewayError("The model declined this prompt.", 422);
    if (mode === "provider") throw new GatewayError("The provider returned an error.", 502);
    return { ...fixtureReply(), reply: mode === "bad" ? "nope" : CANNED };
  };
}

async function memberClient(workspaceId: string): Promise<{ supabase: SupabaseClient; workspaceId: string; userId: string; fixture: FixtureMode } | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  const id = parseWorkspaceId(workspaceId);
  const loaded = await listMyWorkspaces(supabase);
  const fixture = fixtureMode((await cookies()).get(FIXTURE_COOKIE)?.value);
  if (!id || !loaded.ok || !loaded.workspaces.some((workspace) => workspace.id === id)) return null;
  return { supabase, workspaceId: id, userId: data.user.id, fixture };
}

function refresh() {
  revalidatePath("/shape");
  revalidatePath("/ideas");
}

export async function briefEditAction(formData: FormData): Promise<ShapeActionResult> {
  const fail = briefSaveFails((await cookies()).get("mad_acorns_brief_fixture")?.value);
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access) return { error: "Unknown workspace." };
  if (fail) return { error: SAVE_MESSAGE };
  let raw: unknown = {};
  const edit = formData.get("edit");
  if (typeof edit === "string" && edit) {
    try {
      raw = JSON.parse(edit);
    } catch {
      raw = {};
    }
  }
  try {
    const result = await saveBriefEdit(access.supabase, { workspaceId: access.workspaceId, raw });
    refresh();
    return result;
  } catch (error) {
    return { error: briefErrorMessage(error, SAVE_MESSAGE) };
  }
}

export async function shapeAction(formData: FormData): Promise<ShapeActionResult> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access) return { error: "Unknown workspace." };
  const file = formData.get("photo");
  const photo =
    file instanceof File && file.size > 0
      ? { bytes: new Uint8Array(await file.arrayBuffer()), contentType: file.type, fileName: file.name }
      : null;
  let raw: unknown = {};
  const answers = formData.get("answers");
  if (typeof answers === "string" && answers) {
    try {
      raw = JSON.parse(answers);
    } catch {
      raw = {};
    }
  }
  try {
    const result = await applyShapeIntent(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      intent: String(formData.get("intent") ?? ""),
      rawAnswers: raw,
      photo,
      generateImpl: fixtureGenerate(access.fixture),
    });
    refresh();
    return result;
  } catch (error) {
    return { error: briefErrorMessage(error, SAVE_MESSAGE) };
  }
}
