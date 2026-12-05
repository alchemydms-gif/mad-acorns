"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CostCeilingError, GatewayError, type GenerateRequest } from "@/lib/ai/gateway";
import { learnHandleStyle, styleErrorMessage } from "@/lib/style-learn";
import {
  addHandleScreenshot,
  listHandleScreenshots,
  parseScreenshotBytes,
  parseScreenshotContentType,
  removeHandleScreenshot,
} from "@/lib/handle-screenshots";
import {
  emptyHandleAction,
  firstProfileProblem,
  handleActionMessage,
  labelSaveField,
  nameProblem,
  type HandleActionState,
} from "@/lib/handle-form";
import { createHandle, deleteHandle, getHandle, updateHandle } from "@/lib/handles";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId } from "@/lib/workspace-choice";
import { listMyWorkspaces } from "@/lib/workspaces";

const FIXTURE_COOKIE = "mad_acorns_style_fixture";

const FIRST_STYLE = JSON.stringify({
  voice: "Short and jokey, a little self-deprecating",
  typicalLength: "a few sentences",
  emojiAndHashtags: "one or two emojis and a few hashtags",
  structure: "a joke, then the story, then a question",
  recurringPhrases: "trust me",
  avoid: "long lectures",
});

const SECOND_STYLE = JSON.stringify({
  voice: "Chattier, one thought per post",
  typicalLength: "one line",
  emojiAndHashtags: "rarely uses emoji or hashtags",
  structure: "one thought, then a stop",
  recurringPhrases: "none",
  avoid: "hashtag piles",
});

type FixtureMode = "off" | "ok" | "cap" | "moderation" | "provider" | "bad";

function fixtureMode(cookie: string | undefined): FixtureMode {
  if (process.env.MAD_ACORNS_STYLE_FIXTURE !== "1" || process.env.NODE_ENV === "production") return "off";
  if (cookie === "cap" || cookie === "moderation" || cookie === "provider" || cookie === "bad") return cookie;
  return "ok";
}

function fixtureGenerate(mode: FixtureMode) {
  if (mode === "off") return undefined;
  return async (request: GenerateRequest) => {
    if (mode === "cap") {
      throw new CostCeilingError("This call could cost up to $9.00, over the $0.04 ceiling for this model.");
    }
    if (mode === "moderation") throw new GatewayError("The model declined this prompt.", 422);
    if (mode === "provider") throw new GatewayError("OpenRouter returned 503.", 502);
    return {
      generationId: "fixture",
      modelId: "fixture/style",
      reply: mode === "bad" ? "nope" : request.prompt.includes("SECOND") ? SECOND_STYLE : FIRST_STYLE,
      inputTokens: 1,
      outputTokens: 1,
      imageCount: null,
      costUsd: 0,
    };
  };
}

async function memberClient(workspaceId: string): Promise<
  | { supabase: SupabaseClient; workspaceId: string; userId: string; workspaceIds: string[] }
  | { supabase: SupabaseClient; workspaceId: null; userId: null; workspaceIds: string[] }
> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  const id = parseWorkspaceId(workspaceId);
  const loaded = await listMyWorkspaces(supabase);
  const workspaceIds = loaded.ok ? loaded.workspaces.map((workspace) => workspace.id) : [];
  if (!id || !loaded.ok || !workspaceIds.includes(id)) {
    return { supabase, workspaceId: null, userId: null, workspaceIds };
  }
  return { supabase, workspaceId: id, userId: data.user.id, workspaceIds };
}

function refreshHandles() {
  revalidatePath("/handles");
}

export async function addHandleAction(
  _previous: HandleActionState,
  formData: FormData,
): Promise<HandleActionState> {
  const name = String(formData.get("name") ?? "");
  const platform = String(formData.get("platform") ?? "");
  const nameError = nameProblem(name);
  if (nameError) return { error: nameError, field: "name" };

  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace.", field: "form" };

  let createdId = "";
  try {
    const created = await createHandle(access.supabase, {
      workspaceId: access.workspaceId,
      platform,
      name,
    });
    createdId = created.id;
  } catch (error) {
    return { error: handleActionMessage(error), field: labelSaveField(error) };
  }
  refreshHandles();
  redirect(`/handles?handle=${createdId}`);
}

export async function renameHandleAction(
  _previous: HandleActionState,
  formData: FormData,
): Promise<HandleActionState> {
  const handleId = String(formData.get("handleId") ?? "");
  const name = String(formData.get("name") ?? "");
  const platform = String(formData.get("platform") ?? "");
  const nameError = nameProblem(name);
  if (nameError) return { error: nameError, field: "name" };

  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace.", field: "form" };

  try {
    const existing = await getHandle(access.supabase, handleId);
    if (!existing || existing.workspaceId !== access.workspaceId) {
      return { error: "No handle with that id.", field: "form" };
    }
    await updateHandle(access.supabase, existing.id, { platform, name });
  } catch (error) {
    return { error: handleActionMessage(error), field: labelSaveField(error) };
  }
  refreshHandles();
  redirect(`/handles?handle=${parseWorkspaceId(handleId) ?? ""}`);
}

export async function deleteHandleAction(formData: FormData): Promise<void> {
  const handleId = String(formData.get("handleId") ?? "");
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) redirect("/handles");
  try {
    const existing = await getHandle(access.supabase, handleId);
    if (existing && existing.workspaceId === access.workspaceId) {
      await deleteHandle(access.supabase, existing.id);
    }
  } catch {
    redirect(`/handles?notice=remove`);
  }
  refreshHandles();
  redirect("/handles");
}

export async function saveProfileAction(
  _previous: HandleActionState,
  formData: FormData,
): Promise<HandleActionState> {
  const handleId = String(formData.get("handleId") ?? "");
  const learnedSummary = formData.has("learnedSummary")
    ? String(formData.get("learnedSummary") ?? "")
    : undefined;
  const examples = String(formData.get("examples") ?? "");
  const audience = String(formData.get("audience") ?? "");
  const defaultTones = formData.getAll("tone").map(String);
  const wordsToAvoid = formData.getAll("avoid").map(String);
  const problem = firstProfileProblem({
    learnedSummary,
    examples,
    audience,
    defaultTones,
    wordsToAvoid,
  });
  if (problem) return { error: problem.error, field: problem.field };

  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace.", field: "form" };

  try {
    const existing = await getHandle(access.supabase, handleId);
    if (!existing || existing.workspaceId !== access.workspaceId) {
      return { error: "No handle with that id.", field: "form" };
    }
    await updateHandle(access.supabase, existing.id, {
      ...(learnedSummary !== undefined ? { learnedSummary } : {}),
      examples,
      audience,
      defaultTones,
      wordsToAvoid,
    });
  } catch (error) {
    return { error: handleActionMessage(error), field: "form" };
  }
  refreshHandles();
  return { saved: true };
}

export async function addScreenshotAction(formData: FormData): Promise<HandleActionState> {
  const handleId = String(formData.get("handleId") ?? "");
  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "Choose an image first.", field: "file" };

  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace.", field: "file" };

  try {
    const contentType = parseScreenshotContentType(file.type);
    const bytes = parseScreenshotBytes(new Uint8Array(await file.arrayBuffer()));
    const existing = await getHandle(access.supabase, handleId);
    if (!existing || existing.workspaceId !== access.workspaceId) {
      return { error: "No handle with that id.", field: "file" };
    }
    await addHandleScreenshot(access.supabase, {
      workspaceId: access.workspaceId,
      handleId: existing.id,
      bytes,
      contentType,
    });
  } catch (error) {
    return { error: handleActionMessage(error), field: "file" };
  }
  refreshHandles();
  return emptyHandleAction;
}

export async function removeScreenshotAction(formData: FormData): Promise<HandleActionState> {
  const handleId = String(formData.get("handleId") ?? "");
  const screenshotId = String(formData.get("screenshotId") ?? "");
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace.", field: "file" };

  try {
    const shots = await listHandleScreenshots(access.supabase, access.workspaceId, handleId);
    if (!shots.some((shot) => shot.id === screenshotId)) {
      return { error: "No screenshot with that id.", field: "file" };
    }
    await removeHandleScreenshot(access.supabase, screenshotId);
  } catch (error) {
    return { error: handleActionMessage(error), field: "file" };
  }
  refreshHandles();
  return emptyHandleAction;
}

export async function learnStyleAction(
  _previous: HandleActionState,
  formData: FormData,
): Promise<HandleActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId || !access.userId) return { error: "Unknown workspace.", field: "learn" };
  const fixture = fixtureMode((await cookies()).get(FIXTURE_COOKIE)?.value);
  try {
    const learned = await learnHandleStyle(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      handleId: String(formData.get("handleId") ?? ""),
      examples: String(formData.get("examples") ?? ""),
      memberWorkspaceIds: access.workspaceIds,
      generateImpl: fixtureGenerate(fixture),
    });
    refreshHandles();
    return { learned };
  } catch (error) {
    return { error: styleErrorMessage(error), field: "learn" };
  }
}
