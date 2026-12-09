// Loads this workspace's drafts for History.
// Pictures are signed here. The page does not call a model and does not delete anything.

import type { SupabaseClient } from "@supabase/supabase-js";
import { DRAFT_IMAGE_BUCKET, DRAFT_URL_SECONDS, isDraftImageUrl } from "@/lib/draft-image";
import { chosenPictureIdFromRow } from "@/lib/chosen-picture";
import { displayImagePath } from "@/lib/picture-logos";
import {
  assembleHistory,
  HISTORY_LOAD_MESSAGE,
  summarizeBrief,
  type HistoryDraftInput,
  type HistoryEntry,
  type HistoryPictureInput,
  type HistoryPieceInput,
} from "@/lib/history-view";
import { parseCalls } from "@/lib/piece-calls";
import { POST_MIGRATION_MESSAGE } from "@/lib/post-view";
import { pictureSourceOf } from "@/lib/user-photo";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type HistoryLoad = {
  entries: HistoryEntry[];
  error: string;
};

function errorText(error: unknown): string {
  if (error && typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  return "";
}

function missingStore(error: unknown): boolean {
  const text = errorText(error);
  return (
    /could not find the '(calls|alt_text|alt_stale|finished_image_path|logo_placements|logo_overlay_failed|chosen_picture_id|chosen_picture_kind|picture_source)' column/i.test(text) ||
    (/does not exist|schema cache/i.test(text) && /post_draft/i.test(text))
  );
}

function asUuid(value: unknown): string {
  return typeof value === "string" && UUID.test(value) ? value : "";
}

function tagsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const tags: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !item.startsWith("#")) continue;
    tags.push(item);
    if (tags.length >= 30) break;
  }
  return tags;
}

async function signedUrl(supabase: SupabaseClient, path: string | null): Promise<string | null> {
  if (!path) return null;
  const signed = await supabase.storage.from(DRAFT_IMAGE_BUCKET).createSignedUrl(path, DRAFT_URL_SECONDS);
  const url = signed.data?.signedUrl ?? "";
  if (signed.error || !isDraftImageUrl(url)) return null;
  return url;
}

function piece(row: Record<string, unknown>): HistoryPieceInput | null {
  const id = asUuid(row.id);
  const handleId = asUuid(row.handle_id);
  if (!id || !handleId) return null;
  return {
    id,
    createdAt: typeof row.created_at === "string" ? row.created_at : "",
    handleId,
    handleName: typeof row.handle_name === "string" ? row.handle_name : "",
    platform: typeof row.platform === "string" ? row.platform : "",
    caption: typeof row.caption === "string" ? row.caption : "",
    hashtags: tagsOf(row.hashtags),
    altText: typeof row.alt_text === "string" ? row.alt_text : "",
    calls: parseCalls(row.calls),
  };
}

export async function loadHistory(supabase: SupabaseClient, workspaceId: string): Promise<HistoryLoad> {
  if (!UUID.test(workspaceId)) return { entries: [], error: HISTORY_LOAD_MESSAGE };
  const listed = await supabase
    .from("post_drafts")
    .select(
      "id, workspace_id, created_at, status, variant, brief_version, post_brief_id, image_path, finished_image_path, calls, chosen_picture_kind, chosen_picture_id, picture_source",
    )
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  if (listed.error) return { entries: [], error: missingStore(listed.error) ? POST_MIGRATION_MESSAGE : HISTORY_LOAD_MESSAGE };
  const rows = Array.isArray(listed.data) ? listed.data : [];
  if (rows.length === 0) return { entries: [], error: "" };

  const draftIds = rows.map((row) => asUuid(row.id)).filter(Boolean);
  const briefIds = [...new Set(rows.map((row) => asUuid(row.post_brief_id)).filter(Boolean))];
  const [captions, takes, pictures, versions] = await Promise.all([
    supabase
      .from("post_draft_captions")
      .select("id, post_draft_id, workspace_id, handle_id, handle_name, platform, caption, hashtags, alt_text, created_at, calls")
      .eq("workspace_id", workspaceId)
      .in("post_draft_id", draftIds),
    supabase
      .from("post_draft_caption_takes")
      .select("id, post_draft_id, workspace_id, handle_id, handle_name, platform, caption, hashtags, alt_text, created_at, calls")
      .eq("workspace_id", workspaceId)
      .in("post_draft_id", draftIds),
    supabase
      .from("post_draft_pictures")
      .select("id, post_draft_id, workspace_id, image_path, finished_image_path, created_at, calls, alt_text, picture_source")
      .eq("workspace_id", workspaceId)
      .in("post_draft_id", draftIds),
    supabase
      .from("post_brief_versions")
      .select("post_brief_id, version, workspace_id, body")
      .eq("workspace_id", workspaceId)
      .in("post_brief_id", briefIds),
  ]);
  const failed = [captions.error, takes.error, pictures.error, versions.error].find(Boolean);
  if (failed) return { entries: [], error: missingStore(failed) ? POST_MIGRATION_MESSAGE : HISTORY_LOAD_MESSAGE };

  const captionRows = Array.isArray(captions.data) ? captions.data : [];
  const takeRows = Array.isArray(takes.data) ? takes.data : [];
  const pictureRows = Array.isArray(pictures.data) ? pictures.data : [];
  const versionRows = Array.isArray(versions.data) ? versions.data : [];

  const drafts: HistoryDraftInput[] = [];
  for (const row of rows) {
    const id = asUuid(row.id);
    const rowWorkspace = asUuid(row.workspace_id);
    if (!id || rowWorkspace !== workspaceId) continue;
    const briefId = asUuid(row.post_brief_id);
    const briefVersion = Number(row.brief_version);
    const version = versionRows.find(
      (item) => asUuid(item.post_brief_id) === briefId && Number(item.version) === briefVersion && asUuid(item.workspace_id) === workspaceId,
    );
    const imagePath = displayImagePath(
      typeof row.image_path === "string" ? row.image_path : null,
      typeof row.finished_image_path === "string" ? row.finished_image_path : null,
    );
    const pictureInputs: HistoryPictureInput[] = [];
    for (const picture of pictureRows) {
      if (asUuid(picture.post_draft_id) !== id || asUuid(picture.workspace_id) !== workspaceId) continue;
      const pictureId = asUuid(picture.id);
      const path =
        displayImagePath(
          typeof picture.image_path === "string" ? picture.image_path : "",
          typeof picture.finished_image_path === "string" ? picture.finished_image_path : null,
        ) ?? "";
      if (!pictureId || !path) continue;
      pictureInputs.push({
        id: pictureId,
        createdAt: typeof picture.created_at === "string" ? picture.created_at : "",
        path,
        url: await signedUrl(supabase, path),
        calls: parseCalls(picture.calls),
        altText: typeof picture.alt_text === "string" ? picture.alt_text : "",
        source: pictureSourceOf(picture.picture_source),
      });
    }
    const ownCaptions: HistoryPieceInput[] = [];
    for (const caption of captionRows) {
      if (asUuid(caption.post_draft_id) !== id || asUuid(caption.workspace_id) !== workspaceId) continue;
      const parsed = piece(caption);
      if (parsed) ownCaptions.push(parsed);
    }
    const ownTakes: HistoryPieceInput[] = [];
    for (const take of takeRows) {
      if (asUuid(take.post_draft_id) !== id || asUuid(take.workspace_id) !== workspaceId) continue;
      const parsed = piece(take);
      if (parsed) ownTakes.push(parsed);
    }
    drafts.push({
      id,
      workspaceId,
      createdAt: typeof row.created_at === "string" ? row.created_at : "",
      status: typeof row.status === "string" ? row.status : "",
      variant: Number.isInteger(Number(row.variant)) ? Number(row.variant) : 1,
      briefVersion: Number.isInteger(briefVersion) ? briefVersion : 1,
      imagePath,
      imageUrl: await signedUrl(supabase, imagePath),
      calls: parseCalls(row.calls),
      brief: version && asUuid(version.workspace_id) === workspaceId ? summarizeBrief(version.body) : null,
      captions: ownCaptions,
      takes: ownTakes,
      pictures: pictureInputs,
      chosenPictureId: chosenPictureIdFromRow(row.chosen_picture_kind, row.chosen_picture_id),
      pictureSource: pictureSourceOf(row.picture_source),
    });
  }

  const generationIds = new Set<string>();
  for (const draft of drafts) {
    const calls = [
      ...draft.calls,
      ...draft.captions.flatMap((caption) => caption.calls),
      ...draft.takes.flatMap((take) => take.calls),
      ...draft.pictures.flatMap((picture) => picture.calls),
    ];
    for (const call of calls) {
      if (UUID.test(call.generationId)) generationIds.add(call.generationId);
    }
  }
  const removedGenerationIds = new Set<string>();
  if (generationIds.size > 0) {
    const logged = await supabase
      .from("generations")
      .select("id, user_id")
      .eq("workspace_id", workspaceId)
      .in("id", [...generationIds]);
    if (logged.error) return { entries: [], error: HISTORY_LOAD_MESSAGE };
    for (const row of logged.data ?? []) {
      const id = asUuid(row.id);
      if (id && row.user_id === null) removedGenerationIds.add(id);
    }
  }

  return { entries: assembleHistory(workspaceId, drafts, removedGenerationIds), error: "" };
}
