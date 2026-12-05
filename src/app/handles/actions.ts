"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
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

async function memberClient(workspaceId: string): Promise<
  | { supabase: SupabaseClient; workspaceId: string }
  | { supabase: SupabaseClient; workspaceId: null }
> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  const id = parseWorkspaceId(workspaceId);
  const loaded = await listMyWorkspaces(supabase);
  if (!id || !loaded.ok || !loaded.workspaces.some((workspace) => workspace.id === id)) {
    return { supabase, workspaceId: null };
  }
  return { supabase, workspaceId: id };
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
