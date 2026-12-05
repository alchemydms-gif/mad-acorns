"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addPostLink,
  addPostPhoto,
  emptyPostInputAction,
  LINK_ADDED_MESSAGE,
  LONG_NOTE_MESSAGE,
  parsePhotoBytes,
  PostInputError,
  removePostInspiration,
  SAVED_NOTICE,
  savePostNote,
  type PostInputActionState,
} from "@/lib/post-inputs";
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

function actionMessage(error: unknown): string {
  if (error instanceof PostInputError) return error.message;
  return "Couldn't save that. Try again.";
}

function noteField(error: unknown): PostInputActionState["field"] {
  return actionMessage(error) === LONG_NOTE_MESSAGE ? "note" : "file";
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
    const bytes = parsePhotoBytes(new Uint8Array(await file.arrayBuffer()));
    await addPostPhoto(access.supabase, {
      workspaceId: access.workspaceId,
      note: String(formData.get("note") ?? ""),
      bytes,
      contentType: file.type,
      fileName: file.name,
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
