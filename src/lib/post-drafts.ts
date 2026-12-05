// Stores the draft made from the current brief, and reads it back for the review screen.
// Pictures go in a private bucket. The page gets a short-lived signed link, same as other pictures.
// This module calls makePost for the model work. It does not call OpenRouter itself.

import type { SupabaseClient } from "@supabase/supabase-js";
import { SpendCapError } from "@/lib/ai/gateway";
import type { GenerateRequest, GenerateResult } from "@/lib/ai/gateway";
import { briefErrorMessage, loadShapeScreen } from "@/lib/brief-shape";
import type { CreativeBrief } from "@/lib/brief-schema";
import { POST_CAP_MESSAGE } from "@/lib/brief-view";
import { aspectRatio, captionNorm } from "@/lib/platform-norms";
import { openPostInput } from "@/lib/post-inputs";
import {
  makePost,
  type MadeCaption,
  type MadeImage,
  type StoredPiece,
} from "@/lib/make-post";
import { readPictureTier } from "@/lib/picture-tier";
import {
  draftProgress,
  NO_BRIEF_MESSAGE,
  PICTURE_LINK_MESSAGE,
  POST_CAP_OFF_MESSAGE,
  POST_LOAD_MESSAGE,
  POST_MIGRATION_MESSAGE,
  POST_SAVE_MESSAGE,
  versionLabel,
  type DraftProgress,
  type DraftVariantView,
  type DraftView,
} from "@/lib/post-view";

export const DRAFT_IMAGE_BUCKET = "post-draft-images";
export const DRAFT_URL_SECONDS = 15 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTICE_MAX = 400;

export class PostDraftError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PostDraftError";
  }
}

type Located = {
  workspaceId: string;
  briefId: string;
  postInputId: string;
  version: number;
  brief: CreativeBrief;
};

type DraftRow = {
  id: string;
  variant: number;
  status: "partial" | "ready";
  notice: string;
  image_path: string | null;
};

type CaptionRow = {
  post_draft_id: string;
  handle_id: string;
  handle_name: string;
  platform: string;
  caption: string;
  hashtags: unknown;
  alt_text: string;
};

type GenerateFn = (request: GenerateRequest) => Promise<GenerateResult>;

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  return "";
}

function missingDraftStore(error: unknown): boolean {
  return /post_drafts|post_draft_captions|post-draft-images/i.test(errorText(error));
}

export function makeErrorMessage(error: unknown): string {
  if (error instanceof PostDraftError) return error.message;
  if (error instanceof SpendCapError) {
    return /monthly cap is \$0/.test(error.message) ? POST_CAP_OFF_MESSAGE : POST_CAP_MESSAGE;
  }
  if (missingDraftStore(error)) return POST_MIGRATION_MESSAGE;
  return briefErrorMessage(error, POST_SAVE_MESSAGE);
}

function asUuid(value: unknown): string {
  return typeof value === "string" && UUID.test(value) ? value : "";
}

export function draftImagePath(workspaceId: string, draftId: string, extension: MadeImage["extension"]): string {
  if (!UUID.test(workspaceId) || !UUID.test(draftId)) throw new PostDraftError(POST_SAVE_MESSAGE);
  return `${workspaceId}/${draftId}/picture.${extension}`;
}

export function isDraftImageUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.pathname.includes("/object/public/")) return false;
  if (!url.pathname.includes(`/object/sign/${DRAFT_IMAGE_BUCKET}/`)) return false;
  const token = url.searchParams.get("token");
  return typeof token === "string" && token.length > 0;
}

function saveError(error: unknown): PostDraftError {
  return new PostDraftError(missingDraftStore(error) ? POST_MIGRATION_MESSAGE : POST_SAVE_MESSAGE);
}

function clipNotice(value: string): string {
  return Array.from(value).slice(0, NOTICE_MAX).join("");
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

async function locate(supabase: SupabaseClient, workspaceId: string): Promise<Located | null> {
  const screen = await loadShapeScreen(supabase, workspaceId);
  if (!screen?.brief || screen.step !== "saved" || screen.version < 1) return null;
  const open = await openPostInput(supabase, workspaceId);
  if (!open) return null;
  const row = await supabase
    .from("post_briefs")
    .select("id, post_input_id, version")
    .eq("workspace_id", workspaceId)
    .eq("post_input_id", open.id)
    .maybeSingle();
  if (row.error) throw saveError(row.error);
  const briefId = asUuid(row.data?.id);
  const postInputId = asUuid(row.data?.post_input_id);
  if (!briefId || !postInputId || Number(row.data?.version) !== screen.version) return null;
  return { workspaceId, briefId, postInputId, version: screen.version, brief: screen.brief };
}

async function draftRows(supabase: SupabaseClient, located: Located): Promise<DraftRow[]> {
  const listed = await supabase
    .from("post_drafts")
    .select("id, variant, status, notice, image_path")
    .eq("workspace_id", located.workspaceId)
    .eq("post_brief_id", located.briefId)
    .eq("brief_version", located.version)
    .order("variant", { ascending: true });
  if (listed.error) throw saveError(listed.error);
  if (!Array.isArray(listed.data)) return [];
  const rows: DraftRow[] = [];
  for (const item of listed.data) {
    const id = asUuid(item.id);
    const variant = Number(item.variant);
    if (!id || !Number.isInteger(variant)) continue;
    rows.push({
      id,
      variant,
      status: item.status === "ready" ? "ready" : "partial",
      notice: typeof item.notice === "string" ? item.notice : "",
      image_path: typeof item.image_path === "string" ? item.image_path : null,
    });
  }
  return rows;
}

async function captionRows(supabase: SupabaseClient, located: Located, draftIds: string[]): Promise<CaptionRow[]> {
  if (draftIds.length === 0) return [];
  const listed = await supabase
    .from("post_draft_captions")
    .select("post_draft_id, handle_id, handle_name, platform, caption, hashtags, alt_text")
    .eq("workspace_id", located.workspaceId)
    .in("post_draft_id", draftIds);
  if (listed.error) throw saveError(listed.error);
  if (!Array.isArray(listed.data)) return [];
  return listed.data.flatMap((item) => {
    const postDraftId = asUuid(item.post_draft_id);
    const handleId = asUuid(item.handle_id);
    if (!postDraftId || !handleId || typeof item.caption !== "string") return [];
    return [
      {
        post_draft_id: postDraftId,
        handle_id: handleId,
        handle_name: typeof item.handle_name === "string" ? item.handle_name : "",
        platform: typeof item.platform === "string" ? item.platform : "",
        caption: item.caption,
        hashtags: item.hashtags,
        alt_text: typeof item.alt_text === "string" ? item.alt_text : "",
      },
    ];
  });
}

function piecesFrom(rows: DraftRow[], captions: CaptionRow[]): StoredPiece[] {
  return rows.map((row) => ({
    variant: row.variant,
    handleIds: captions.filter((caption) => caption.post_draft_id === row.id).map((caption) => caption.handle_id),
    hasImage: Boolean(row.image_path),
  }));
}

async function ensureDraft(supabase: SupabaseClient, located: Located, variant: number): Promise<string> {
  const found = await supabase
    .from("post_drafts")
    .select("id")
    .eq("workspace_id", located.workspaceId)
    .eq("post_brief_id", located.briefId)
    .eq("brief_version", located.version)
    .eq("variant", variant)
    .maybeSingle();
  if (found.error) throw saveError(found.error);
  const existing = asUuid(found.data?.id);
  if (existing) return existing;
  const inserted = await supabase
    .from("post_drafts")
    .insert({
      workspace_id: located.workspaceId,
      post_brief_id: located.briefId,
      post_input_id: located.postInputId,
      brief_version: located.version,
      variant,
      status: "partial",
      notice: "",
    })
    .select("id")
    .single();
  const created = asUuid(inserted.data?.id);
  if (created) return created;
  if (inserted.error?.code === "23505") {
    const again = await supabase
      .from("post_drafts")
      .select("id")
      .eq("workspace_id", located.workspaceId)
      .eq("post_brief_id", located.briefId)
      .eq("brief_version", located.version)
      .eq("variant", variant)
      .maybeSingle();
    const raced = asUuid(again.data?.id);
    if (raced) return raced;
  }
  throw saveError(inserted.error);
}

async function markStatus(supabase: SupabaseClient, located: Located, draftId: string): Promise<void> {
  const captions = await supabase
    .from("post_draft_captions")
    .select("handle_id")
    .eq("workspace_id", located.workspaceId)
    .eq("post_draft_id", draftId);
  if (captions.error) throw saveError(captions.error);
  const draft = await supabase
    .from("post_drafts")
    .select("image_path")
    .eq("workspace_id", located.workspaceId)
    .eq("id", draftId)
    .maybeSingle();
  if (draft.error) throw saveError(draft.error);
  const have = new Set(
    (Array.isArray(captions.data) ? captions.data : []).map((row) => asUuid(row.handle_id)).filter(Boolean),
  );
  const ready =
    located.brief.handles.every((handle) => have.has(handle.id)) && typeof draft.data?.image_path === "string";
  const updated = await supabase
    .from("post_drafts")
    .update({ status: ready ? "ready" : "partial" })
    .eq("workspace_id", located.workspaceId)
    .eq("id", draftId)
    .select("id");
  if (updated.error || !Array.isArray(updated.data) || updated.data.length !== 1) throw saveError(updated.error);
}

async function persistCaption(supabase: SupabaseClient, located: Located, caption: MadeCaption): Promise<void> {
  const draftId = await ensureDraft(supabase, located, caption.variant);
  const found = await supabase
    .from("post_draft_captions")
    .select("id")
    .eq("workspace_id", located.workspaceId)
    .eq("post_draft_id", draftId)
    .eq("handle_id", caption.handleId)
    .maybeSingle();
  if (found.error) throw saveError(found.error);
  if (!found.data) {
    const inserted = await supabase.from("post_draft_captions").insert({
      workspace_id: located.workspaceId,
      post_draft_id: draftId,
      handle_id: caption.handleId,
      handle_name: Array.from(caption.handleName).slice(0, 80).join(""),
      platform: Array.from(caption.platform).slice(0, 40).join(""),
      caption: caption.caption,
      hashtags: caption.hashtags,
      alt_text: caption.altText,
    });
    if (inserted.error && inserted.error.code !== "23505") throw saveError(inserted.error);
  }
  await markStatus(supabase, located, draftId);
}

async function persistImage(supabase: SupabaseClient, located: Located, image: MadeImage): Promise<void> {
  const draftId = await ensureDraft(supabase, located, image.variant);
  const current = await supabase
    .from("post_drafts")
    .select("image_path")
    .eq("workspace_id", located.workspaceId)
    .eq("id", draftId)
    .maybeSingle();
  if (current.error) throw saveError(current.error);
  if (typeof current.data?.image_path !== "string") {
    const path = draftImagePath(located.workspaceId, draftId, image.extension);
    const uploaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(path, image.bytes, {
      contentType: image.contentType,
      upsert: true,
    });
    if (uploaded.error) throw saveError(uploaded.error);
    const saved = await supabase
      .from("post_drafts")
      .update({ image_path: path, image_content_type: image.contentType })
      .eq("workspace_id", located.workspaceId)
      .eq("id", draftId)
      .select("id");
    if (saved.error || !Array.isArray(saved.data) || saved.data.length !== 1) {
      await supabase.storage.from(DRAFT_IMAGE_BUCKET).remove([path]);
      throw saveError(saved.error);
    }
  }
  await markStatus(supabase, located, draftId);
}

async function writeNotice(supabase: SupabaseClient, located: Located, notice: string): Promise<void> {
  const noted = await supabase
    .from("post_drafts")
    .update({ notice: clipNotice(notice) })
    .eq("workspace_id", located.workspaceId)
    .eq("post_brief_id", located.briefId)
    .eq("brief_version", located.version)
    .select("id");
  if (noted.error) throw saveError(noted.error);
}

export async function loadDraftProgress(
  supabase: SupabaseClient,
  workspaceId: string,
  version: number,
  variations: number,
): Promise<DraftProgress> {
  if (version < 1) return "none";
  const open = await openPostInput(supabase, workspaceId);
  if (!open) return "none";
  const brief = await supabase
    .from("post_briefs")
    .select("id, version")
    .eq("workspace_id", workspaceId)
    .eq("post_input_id", open.id)
    .maybeSingle();
  if (brief.error) throw saveError(brief.error);
  const briefId = asUuid(brief.data?.id);
  if (!briefId || Number(brief.data?.version) !== version) return "none";
  const listed = await supabase
    .from("post_drafts")
    .select("status")
    .eq("workspace_id", workspaceId)
    .eq("post_brief_id", briefId)
    .eq("brief_version", version);
  if (listed.error) {
    if (missingDraftStore(listed.error)) return "none";
    throw saveError(listed.error);
  }
  const variants = Array.isArray(listed.data) ? listed.data.map((row) => ({ status: String(row.status ?? "") })) : [];
  return draftProgress(variations, variants);
}

async function signedImage(supabase: SupabaseClient, path: string | null): Promise<string | null> {
  if (!path) return null;
  const signed = await supabase.storage.from(DRAFT_IMAGE_BUCKET).createSignedUrl(path, DRAFT_URL_SECONDS);
  const url = signed.data?.signedUrl ?? "";
  if (signed.error || !isDraftImageUrl(url)) return null;
  return url;
}

export async function loadDraftView(supabase: SupabaseClient, workspaceId: string): Promise<DraftView | null> {
  let located: Located | null;
  try {
    located = await locate(supabase, workspaceId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!located) return null;
  const rows = await draftRows(supabase, located);
  if (rows.length === 0) return null;
  const captions = await captionRows(
    supabase,
    located,
    rows.map((row) => row.id),
  );
  const variants: DraftVariantView[] = [];
  let pictureNote = "";
  for (const row of rows) {
    const mine = captions.filter((caption) => caption.post_draft_id === row.id);
    const ordered = located.brief.handles
      .map((handle) => mine.find((caption) => caption.handle_id === handle.id))
      .filter((caption): caption is CaptionRow => Boolean(caption));
    const imageUrl = await signedImage(supabase, row.image_path);
    if (row.image_path && !imageUrl) pictureNote = PICTURE_LINK_MESSAGE;
    variants.push({
      variant: row.variant,
      label: versionLabel(row.variant),
      status: row.status,
      hasImage: Boolean(row.image_path),
      imageUrl,
      captions: ordered.map((caption) => ({
        handleId: caption.handle_id,
        handleName: caption.handle_name,
        platform: caption.platform,
        caption: caption.caption,
        hashtags: tagsOf(caption.hashtags),
        altText: caption.alt_text,
        limit: captionNorm(caption.platform).captionCharacters,
        ratio: aspectRatio(caption.platform, located.brief.postType),
      })),
    });
  }
  const progress = draftProgress(located.brief.variations, variants);
  const notice = rows.map((row) => row.notice.trim()).find(Boolean) ?? "";
  return {
    hook: located.brief.idea.hook,
    notice,
    canFinish: progress !== "ready",
    pictureNote,
    variants,
  };
}

export async function makeCurrentPost(
  supabase: SupabaseClient,
  input: { workspaceId: string; userId: string; generateImpl?: GenerateFn },
): Promise<{ error: string | null; hasDraft: boolean }> {
  const located = await locate(supabase, input.workspaceId);
  if (!located) throw new PostDraftError(NO_BRIEF_MESSAGE);
  const rows = await draftRows(supabase, located);
  const captions = await captionRows(
    supabase,
    located,
    rows.map((row) => row.id),
  );
  const existing = piecesFrom(rows, captions);
  let saved = existing.some((piece) => piece.handleIds.length > 0 || piece.hasImage);
  let result;
  try {
    result = await makePost({
      brief: located.brief,
      workspaceId: input.workspaceId,
      userId: input.userId,
      existing,
      pictureTier: await readPictureTier(supabase),
      generateImpl: input.generateImpl,
      onCaption: async (caption) => {
        await persistCaption(supabase, located, caption);
        saved = true;
      },
      onImage: async (image) => {
        await persistImage(supabase, located, image);
        saved = true;
      },
    });
  } catch (error) {
    const message = makeErrorMessage(error);
    if (saved) await writeNotice(supabase, located, message);
    return { error: message, hasDraft: saved };
  }
  if (saved || result.complete) await writeNotice(supabase, located, result.error ?? "");
  return { error: result.error, hasDraft: saved || result.complete };
}

export function draftLoadMessage(error: unknown): string {
  return makeErrorMessage(error) || POST_LOAD_MESSAGE;
}
