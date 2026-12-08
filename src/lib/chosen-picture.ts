// Which picture version is in use on a post.
// Nothing saved, or a saved picture that is gone, falls back to the newest picture.
// Choosing a version does not call a model and does not write a generations row.

import type { SupabaseClient } from "@supabase/supabase-js";
import { DRAFT_NOT_FOUND_MESSAGE } from "@/lib/post-view";

export const ORIGINAL_PICTURE_CHOICE = "original";

export const CHOOSE_PICTURE_REFUSED = "That version isn't on this post.";
export const CHOOSE_PICTURE_FAILED = "Couldn't save that version. Try again.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PictureChoice = {
  kind: "unset" | "original" | "picture";
  pictureId: string | null;
};

export const UNSET_PICTURE_CHOICE: PictureChoice = { kind: "unset", pictureId: null };

type Timed = { id: string; createdAt: string };

export function pictureChoiceFromRow(kind: unknown, pictureId: unknown): PictureChoice {
  const id = typeof pictureId === "string" && UUID.test(pictureId) ? pictureId : null;
  if (kind === "original") return { kind: "original", pictureId: null };
  if (kind === "picture" && id) return { kind: "picture", pictureId: id };
  return UNSET_PICTURE_CHOICE;
}

export function pictureChoiceFromId(chosenPictureId: string | null | undefined): PictureChoice {
  if (chosenPictureId === ORIGINAL_PICTURE_CHOICE) return { kind: "original", pictureId: null };
  if (chosenPictureId && UUID.test(chosenPictureId)) return { kind: "picture", pictureId: chosenPictureId };
  return UNSET_PICTURE_CHOICE;
}

/** The id stored for the draft screen. Null means "use the newest picture". */
export function chosenPictureIdFromRow(kind: unknown, pictureId: unknown): string | null {
  const choice = pictureChoiceFromRow(kind, pictureId);
  if (choice.kind === "original") return ORIGINAL_PICTURE_CHOICE;
  if (choice.kind === "picture") return choice.pictureId;
  return null;
}

export function chosenPictureIdForView(versionIds: readonly string[], choice: PictureChoice): string | null {
  if (choice.kind === "original" && versionIds.includes(ORIGINAL_PICTURE_CHOICE)) return ORIGINAL_PICTURE_CHOICE;
  if (choice.kind === "picture" && choice.pictureId && versionIds.includes(choice.pictureId)) return choice.pictureId;
  return null;
}

export function newerPicture<T extends Timed>(rows: readonly T[]): T | null {
  let best: T | null = null;
  for (const row of rows) {
    if (!best || row.createdAt > best.createdAt || (row.createdAt === best.createdAt && row.id > best.id)) best = row;
  }
  return best;
}

/**
 * The picture in use. A saved choice wins while that version is still on the post.
 * Otherwise the newest later picture, then the first picture.
 */
export function resolveChosenPicture<T extends Timed>(
  original: T | null,
  later: readonly T[],
  choice: PictureChoice,
): T | null {
  if (choice.kind === "original" && original) return original;
  if (choice.kind === "picture" && choice.pictureId) {
    const match = later.find((picture) => picture.id === choice.pictureId);
    if (match) return match;
  }
  return newerPicture(later) ?? original;
}

/**
 * The later picture to treat as current, or null when the first picture is current
 * (an explicit original choice, or no later picture). A missing saved id falls
 * back to the newest later picture.
 */
export function chosenLaterRow<T extends Timed>(later: readonly T[], choice: PictureChoice): T | null {
  if (choice.kind === "original") return null;
  if (choice.kind === "picture" && choice.pictureId) {
    const match = later.find((picture) => picture.id === choice.pictureId);
    if (match) return match;
  }
  return newerPicture(later);
}

function errorText(error: unknown): string {
  if (error && typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  return "";
}

export async function choosePictureVersion(
  supabase: SupabaseClient,
  input: { workspaceId: string; draftId: string; pictureId: string },
): Promise<{ error: string | null }> {
  if (!UUID.test(input.workspaceId) || !UUID.test(input.draftId)) {
    return { error: DRAFT_NOT_FOUND_MESSAGE };
  }
  const pictureId = input.pictureId.trim();
  const original = pictureId === ORIGINAL_PICTURE_CHOICE;
  if (!original && !UUID.test(pictureId)) return { error: CHOOSE_PICTURE_REFUSED };

  const draft = await supabase
    .from("post_drafts")
    .select("id, workspace_id, image_path")
    .eq("workspace_id", input.workspaceId)
    .eq("id", input.draftId)
    .maybeSingle();
  if (draft.error) throw new Error(errorText(draft.error) || CHOOSE_PICTURE_FAILED);
  const row = draft.data;
  if (!row || row.workspace_id !== input.workspaceId || row.id !== input.draftId) {
    return { error: DRAFT_NOT_FOUND_MESSAGE };
  }

  if (original) {
    if (typeof row.image_path !== "string" || !row.image_path) return { error: CHOOSE_PICTURE_REFUSED };
    const updated = await supabase
      .from("post_drafts")
      .update({ chosen_picture_kind: "original", chosen_picture_id: null })
      .eq("workspace_id", input.workspaceId)
      .eq("id", input.draftId)
      .select("id");
    if (updated.error) throw new Error(errorText(updated.error) || CHOOSE_PICTURE_FAILED);
    if (!Array.isArray(updated.data) || updated.data.length !== 1) return { error: CHOOSE_PICTURE_FAILED };
    return { error: null };
  }

  const picture = await supabase
    .from("post_draft_pictures")
    .select("id, post_draft_id, workspace_id")
    .eq("workspace_id", input.workspaceId)
    .eq("post_draft_id", input.draftId)
    .eq("id", pictureId)
    .maybeSingle();
  if (picture.error) throw new Error(errorText(picture.error) || CHOOSE_PICTURE_FAILED);
  const found = picture.data;
  if (!found || found.id !== pictureId || found.post_draft_id !== input.draftId || found.workspace_id !== input.workspaceId) {
    return { error: CHOOSE_PICTURE_REFUSED };
  }

  const updated = await supabase
    .from("post_drafts")
    .update({ chosen_picture_kind: "picture", chosen_picture_id: pictureId })
    .eq("workspace_id", input.workspaceId)
    .eq("id", input.draftId)
    .select("id");
  if (updated.error) throw new Error(errorText(updated.error) || CHOOSE_PICTURE_FAILED);
  if (!Array.isArray(updated.data) || updated.data.length !== 1) return { error: CHOOSE_PICTURE_FAILED };
  return { error: null };
}
