"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LogoDataError } from "@/lib/logo-copy";
import { prepareLogoPng } from "@/lib/logo-file";
import {
  addPostLink,
  addPostPhoto,
  continueLastDraft,
  emptyPostInputAction,
  LINK_ADDED_MESSAGE,
  LONG_NOTE_MESSAGE,
  parsePhotoBytes,
  PostInputError,
  removePostInspiration,
  SAVED_NOTICE,
  savePostNote,
  startBlankPost,
  type PostInputActionState,
} from "@/lib/post-inputs";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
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

function actionMessage(error: unknown): string {
  if (error instanceof PostInputError) return error.message;
  return "Couldn't save that. Try again.";
}

function noteField(error: unknown): PostInputActionState["field"] {
  return actionMessage(error) === LONG_NOTE_MESSAGE ? "note" : "file";
}

function refreshPostScreens() {
  revalidatePath("/");
  revalidatePath("/ideas");
  revalidatePath("/shape");
}

function rethrowRedirect(error: unknown): void {
  if (
    error &&
    typeof error === "object" &&
    "digest" in error &&
    String((error as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")
  ) {
    throw error;
  }
}

async function workspaceForFreshStart(formData: FormData): Promise<
  { supabase: SupabaseClient; workspaceId: string } | { supabase: SupabaseClient; workspaceId: null }
> {
  const requested = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (requested.workspaceId) return requested;
  const loaded = await listMyWorkspaces(requested.supabase);
  if (!loaded.ok) return { supabase: requested.supabase, workspaceId: null };
  const remembered = parseWorkspaceId((await cookies()).get(WORKSPACE_COOKIE)?.value);
  const decision = routeAfterSignIn(loaded.workspaces, remembered);
  if (decision.destination !== "enter") return { supabase: requested.supabase, workspaceId: null };
  return { supabase: requested.supabase, workspaceId: decision.workspaceId };
}

export async function startFreshPostAction(formData: FormData): Promise<void> {
  const access = await workspaceForFreshStart(formData);
  if (!access.workspaceId) redirect("/");
  try {
    await startBlankPost(access.supabase, access.workspaceId);
  } catch (error) {
    rethrowRedirect(error);
    refreshPostScreens();
    redirect("/?load=writing");
  }
  refreshPostScreens();
  redirect("/");
}

export async function continueDraftAction(formData: FormData): Promise<void> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) redirect("/workspaces");
  try {
    await continueLastDraft(access.supabase, access.workspaceId);
  } catch (error) {
    rethrowRedirect(error);
    refreshPostScreens();
    redirect("/?load=writing");
  }
  refreshPostScreens();
  redirect("/");
}

export async function saveNoteAction(formData: FormData): Promise<PostInputActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace.", field: "form" };
  try {
    const saved = await savePostNote(access.supabase, access.workspaceId, String(formData.get("note") ?? ""));
    revalidatePath("/");
    return saved ? { notice: SAVED_NOTICE } : emptyPostInputAction;
  } catch (error) {
    return { error: actionMessage(error), field: "note" };
  }
}

export async function addLinkAction(
  _previous: PostInputActionState,
  formData: FormData,
): Promise<PostInputActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace.", field: "form" };
  try {
    const added = await addPostLink(
      access.supabase,
      access.workspaceId,
      String(formData.get("note") ?? ""),
      String(formData.get("link") ?? ""),
    );
    revalidatePath("/");
    return added.readable === false ? { added: true } : { added: true, notice: LINK_ADDED_MESSAGE };
  } catch (error) {
    const message = actionMessage(error);
    return { error: message, field: message === LONG_NOTE_MESSAGE ? "note" : "link" };
  }
}

export async function addPhotoAction(formData: FormData): Promise<PostInputActionState> {
  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "Choose an image first.", field: "file" };
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace.", field: "form" };
  try {
    let bytes = parsePhotoBytes(new Uint8Array(await file.arrayBuffer()));
    let contentType = file.type;
    let fileName = file.name;
    const svg = contentType.trim().toLowerCase() === "image/svg+xml" || fileName.toLowerCase().endsWith(".svg");
    if (svg) {
      try {
        const prepared = await prepareLogoPng(bytes);
        bytes = prepared.bytes;
        contentType = "image/png";
        if (fileName.toLowerCase().endsWith(".svg")) fileName = `${fileName.slice(0, -4)}.png`;
      } catch (error) {
        throw error instanceof LogoDataError ? new PostInputError(error.message) : error;
      }
    }
    await addPostPhoto(access.supabase, {
      workspaceId: access.workspaceId,
      note: String(formData.get("note") ?? ""),
      bytes,
      contentType,
      fileName,
    });
  } catch (error) {
    return { error: actionMessage(error), field: noteField(error) };
  }
  revalidatePath("/");
  return emptyPostInputAction;
}

export async function removeInspirationAction(formData: FormData): Promise<PostInputActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace.", field: "form" };
  let noteError = "";
  try {
    await savePostNote(access.supabase, access.workspaceId, String(formData.get("note") ?? ""));
  } catch (error) {
    noteError = actionMessage(error);
  }
  try {
    await removePostInspiration(
      access.supabase,
      access.workspaceId,
      String(formData.get("inspirationId") ?? ""),
    );
  } catch (error) {
    return { error: actionMessage(error), field: "file" };
  }
  revalidatePath("/");
  return noteError ? { error: noteError, field: "note" } : emptyPostInputAction;
}
