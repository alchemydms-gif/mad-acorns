// Stores the draft made from the current brief, and reads it back for the review screen.
// Pictures go in a private bucket. The page gets a short-lived signed link, same as other pictures.
// A redo adds a caption take or a new picture file. Earlier rows and files stay.
// The review screen shows the chosen picture, or the latest picture when nothing is chosen.
// /draft with no id is the latest open post. /draft/[id] reopens one saved post
// and its own brief version. Redo on that post does not read the open post input.
// This module calls makePost for the model work. It does not call OpenRouter itself.

import { Buffer } from "node:buffer";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CostCeilingError, GatewayError, SpendCapError } from "@/lib/ai/gateway";
import type { GenerateImageInput, GenerateRequest, GenerateResult } from "@/lib/ai/gateway";
import { DEFAULT_IMAGE_EDITOR, editorDifferenceNote, isPictureAltCall, versionMakerNote } from "@/lib/ai/image-edit";
import { getModel } from "@/lib/ai/models";
import { describePicture } from "@/lib/alt-text";
import { CAPTION_COST_ROW, IMAGE_COST_ROW, ceilingHeading, estimateCaptionOnlyCost } from "@/lib/brief-edit";
import { IMAGE_PROMPT_ROW } from "@/lib/image-prompt";
import { briefErrorMessage, loadShapeScreen } from "@/lib/brief-shape";
import { parseCreativeBrief, type BriefLogoSlot, type CreativeBrief } from "@/lib/brief-schema";
import { COST_UNAVAILABLE_MESSAGE, POST_CAP_MESSAGE } from "@/lib/brief-view";
import { captionNorm, pictureAspectRatio } from "@/lib/platform-norms";
import { INSPIRATION_BUCKET, PHOTO_MAX_BYTES, isPrivateInspirationUrl, openPostInput } from "@/lib/post-inputs";
import {
  PHOTO_MISSING_MESSAGE,
  callsWithReferencePhotos,
  photoSetupLine,
  photosForModel,
  postPhotoProblem,
  referencePhotosFromBrief,
  referencePhotosFromCalls,
  type ReferenceImage,
  type ReferencePhoto,
} from "@/lib/reference-photos";
import { photoCaptionCeilingUsd } from "@/lib/photo-caption";
import {
  briefForPhotoNote,
  callsWithPhotoFitChoice,
  captionBriefForChoice,
  photoFitChoiceFromCalls,
  photoFitNotice,
  photoFitsFromCalls,
  type PhotoFitChoice,
} from "@/lib/photo-fit";
import { loadUserPhotoBytes, loadVersionOnePhoto } from "@/lib/user-photo-store";
import { PHOTO_NOTE_LONG, parsePhotoNote } from "@/lib/photo-start";
import {
  CHOOSE_PHOTO_MESSAGE,
  DRAFT_PHOTO_MISSING,
  ORIGINAL_MAX_BYTES,
  BACK_TO_ORIGINAL_FAILED,
  BACK_TO_ORIGINAL_UNAVAILABLE,
  PHOTO_REDO_STAYS,
  PHOTO_SAVE_MESSAGE,
  pathInWorkspace,
  pictureSourceOf,
  redoBothPiece,
  type OriginalBucket,
  type PictureSource,
} from "@/lib/user-photo";
import {
  ADJUST_FAILED,
  ADJUST_INVALID,
  ADJUST_PHOTO_ONLY,
  adjustmentRevision,
  adjustmentWrites,
  identityAdjustments,
  parsePhotoAdjustments,
  type PhotoAdjustments,
} from "@/lib/photo-adjust";
import { renderAdjustedPhoto } from "@/lib/photo-adjust-render";
import {
  callsWithPictureMatch,
  makePost,
  pictureMatchFromStored,
  redoCaptionAndImage,
  redoCaptionPiece,
  redoImagePiece,
  type StagedDraftPhoto,
  type MadeCaption,
  type MadeImage,
  type PictureMatch,
  type StoredPiece,
} from "@/lib/make-post";
import { listHandles } from "@/lib/handles";
import { DRAFT_IMAGE_BUCKET, DRAFT_URL_SECONDS, finishedImageUpload, isDraftImageUrl, withCacheBust } from "@/lib/draft-image";
import { LOGO_PLACE_FAILED, LOGO_PLACE_INVALID, type LogoCorner } from "@/lib/logo-copy";
import { isLogoSignedUrl, LOGO_BUCKET, LOGO_URL_SECONDS } from "@/lib/logos";
import { LOGO_OVERLAY_FAILED, overlayLogos, replacePlacedLogos, type StoredLogoPlacement } from "@/lib/logo-overlay";
import { matchPlacementEdits, placementKey, placementRevision, parsePlacementEdits } from "@/lib/logo-placement";
import {
  cornersOf,
  displayImagePath,
  exactPhotoIds,
  intentPlacements,
  loadOverlaySources,
  logoNoteFor,
  normalizeLogoSlots,
  parseStoredPlacements,
  slotsFromPlacements,
} from "@/lib/picture-logos";
import {
  chosenPictureIdForView,
  ORIGINAL_PICTURE_CHOICE,
  pictureChoiceFromRow,
  resolveChosenPicture,
  UNSET_PICTURE_CHOICE,
  type PictureChoice,
} from "@/lib/chosen-picture";
import { callsPayload, parseCalls, type HistoryCall } from "@/lib/piece-calls";
import {
  ORIGINAL_PICTURE_ID,
  ceilingMicros,
  imageFileFromEdit,
  resolvePicturePath,
  runPictureEdit,
  type PictureEditMode,
} from "@/lib/picture-edit";
import { pictureTakePrompts, type PictureTakes } from "@/lib/picture-take";
import { drawTextOnImage } from "@/lib/picture-text-draw";
import {
  decorationsForVersion,
  hasAppDrawnText,
  parseTextLayers,
  readTextLayers,
  TEXT_PLACE_FAILED,
  TEXT_PLACE_INVALID,
  textRevision,
  type TextLayer,
} from "@/lib/picture-text";
import { readPictureTier, type PictureTier } from "@/lib/picture-tier";
import { imageFromBytes } from "@/lib/test-edits";
import {
  ALT_RETRY_FAILED,
  captionIsAhead,
  draftProgress,
  DRAFT_NOT_FOUND_MESSAGE,
  NO_BRIEF_MESSAGE,
  PICTURE_FORMAT_MESSAGE,
  PICTURE_LINK_MESSAGE,
  altRewriteLabel,
  notesEditLabel,
  piecePrompts,
  preciseEditLabel,
  POST_CAP_OFF_MESSAGE,
  POST_LOAD_MESSAGE,
  POST_MIGRATION_MESSAGE,
  POST_SAVE_MESSAGE,
  REDO_MISSING_MESSAGE,
  pictureRedoUsd,
  redoBothLabel,
  redoControlLabel,
  versionLabel,
  type DraftProgress,
  type DraftVariantView,
  type DraftView,
  type PlacedLogoView,
} from "@/lib/post-view";

export { DRAFT_IMAGE_BUCKET, DRAFT_URL_SECONDS, isDraftImageUrl };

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
  finished_image_path: string | null;
  logo_placements: StoredLogoPlacement[];
  logo_overlay_failed: boolean;
  text_layers: TextLayer[];
  photo_adjustments: PhotoAdjustments;
  calls: HistoryCall[];
  rawCalls: unknown;
  photoFitChoice: PhotoFitChoice;
  photoNote: string;
  referencePhotos: ReferencePhoto[];
  choice: PictureChoice;
  picture_source: PictureSource;
  original_bucket: OriginalBucket | null;
  original_image_path: string | null;
};

type CaptionRow = {
  id: string;
  post_draft_id: string;
  handle_id: string;
  handle_name: string;
  platform: string;
  caption: string;
  hashtags: unknown;
  alt_text: string;
  calls: HistoryCall[];
  pictureMatch: PictureMatch;
  photoFits: boolean;
};

type CaptionTakeRow = CaptionRow & {
  id: string;
  created_at: string;
};

type PictureRow = {
  id: string;
  post_draft_id: string;
  image_path: string;
  finished_image_path: string | null;
  logo_placements: StoredLogoPlacement[];
  logo_overlay_failed: boolean;
  text_layers: TextLayer[];
  photo_adjustments: PhotoAdjustments;
  created_at: string;
  calls: HistoryCall[];
  referencePhotos: ReferencePhoto[];
  alt_text: string;
  alt_stale: boolean;
  picture_source: PictureSource;
  original_bucket: OriginalBucket | null;
  original_image_path: string | null;
};

type ShownCaption = {
  id: string;
  createdAt: string;
  handleId: string;
  handleName: string;
  platform: string;
  caption: string;
  hashtags: string[];
  altText: string;
  calls: HistoryCall[];
  pictureMatch: PictureMatch;
  photoFits: boolean;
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
  const text = errorText(error);
  if (/could not find the '(calls|alt_text|alt_stale|finished_image_path|logo_placements|logo_overlay_failed|text_layers|photo_adjustments|chosen_picture_id|chosen_picture_kind|picture_source|original_bucket|original_image_path)' column/i.test(text)) return true;
  return /post_drafts|post_draft_captions|post_draft_caption_takes|post_draft_pictures|post-draft-images/i.test(text);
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

/** A picture file that belongs to this draft. Another draft's photo is refused. */
export function imagePathOnDraft(workspaceId: string, draftId: string, path: string): boolean {
  if (!UUID.test(workspaceId) || !UUID.test(draftId) || path.includes("..") || path.includes("\\")) return false;
  const prefix = `${workspaceId}/${draftId}/`;
  if (!path.startsWith(prefix)) return false;
  const name = path.slice(prefix.length);
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(name);
}

export function draftImagePath(workspaceId: string, draftId: string, extension: MadeImage["extension"]): string {
  if (!UUID.test(workspaceId) || !UUID.test(draftId)) throw new PostDraftError(POST_SAVE_MESSAGE);
  return `${workspaceId}/${draftId}/picture.${extension}`;
}

export function draftRedoImagePath(
  workspaceId: string,
  draftId: string,
  pictureId: string,
  extension: MadeImage["extension"],
): string {
  if (!UUID.test(workspaceId) || !UUID.test(draftId) || !UUID.test(pictureId)) throw new PostDraftError(POST_SAVE_MESSAGE);
  return `${workspaceId}/${draftId}/${pictureId}.${extension}`;
}

export function draftFinishedImagePath(workspaceId: string, draftId: string, extension: MadeImage["extension"]): string {
  if (!UUID.test(workspaceId) || !UUID.test(draftId)) throw new PostDraftError(POST_SAVE_MESSAGE);
  return `${workspaceId}/${draftId}/picture-finished.${extension}`;
}

export function draftRedoFinishedImagePath(
  workspaceId: string,
  draftId: string,
  pictureId: string,
  extension: MadeImage["extension"],
): string {
  if (!UUID.test(workspaceId) || !UUID.test(draftId) || !UUID.test(pictureId)) throw new PostDraftError(POST_SAVE_MESSAGE);
  return `${workspaceId}/${draftId}/${pictureId}-finished.${extension}`;
}

function readLogoState(item: {
  finished_image_path?: unknown;
  logo_placements?: unknown;
  logo_overlay_failed?: unknown;
}): { finished_image_path: string | null; logo_placements: StoredLogoPlacement[]; logo_overlay_failed: boolean } {
  return {
    finished_image_path: typeof item.finished_image_path === "string" ? item.finished_image_path : null,
    logo_placements: parseStoredPlacements(item.logo_placements),
    logo_overlay_failed: item.logo_overlay_failed === true,
  };
}

function readTextState(item: { text_layers?: unknown }): TextLayer[] {
  return readTextLayers(item.text_layers);
}

function readAdjustments(item: { photo_adjustments?: unknown }): PhotoAdjustments {
  const parsed = parsePhotoAdjustments(item.photo_adjustments);
  return parsed.ok ? parsed.adjustments : identityAdjustments();
}

function readOriginal(item: { original_bucket?: unknown; original_image_path?: unknown }): {
  original_bucket: OriginalBucket | null;
  original_image_path: string | null;
} {
  const bucket = item.original_bucket === "post-photo-originals" || item.original_bucket === "post-inspiration-images" ? item.original_bucket : null;
  const path = typeof item.original_image_path === "string" ? item.original_image_path : null;
  if (!bucket || !path) return { original_bucket: null, original_image_path: null };
  return { original_bucket: bucket, original_image_path: path };
}

type PictureDecor = { placements: StoredLogoPlacement[]; text: TextLayer[]; adjustments?: PhotoAdjustments };

export function decorationsFromDraft(
  row: { logo_placements: StoredLogoPlacement[]; text_layers: TextLayer[]; photo_adjustments?: PhotoAdjustments; choice: PictureChoice },
  pictures: readonly { id: string; created_at: string; logo_placements: StoredLogoPlacement[]; text_layers: TextLayer[]; photo_adjustments?: PhotoAdjustments }[],
  pictureId = "",
): PictureDecor {
  return decorationsForVersion({
    pictureId,
    original: { placements: row.logo_placements, text: row.text_layers, adjustments: row.photo_adjustments },
    pictures: pictures.map((picture) => ({
      id: picture.id,
      createdAt: picture.created_at,
      placements: picture.logo_placements,
      text: picture.text_layers,
      adjustments: picture.photo_adjustments,
    })),
    choice: row.choice,
  });
}

async function slotsForBrief(supabase: SupabaseClient, located: Located): Promise<BriefLogoSlot[]> {
  const exact = exactPhotoIds(located.brief);
  if (Array.isArray(located.brief.logos)) {
    return normalizeLogoSlots({ chosen: located.brief.logos, exactPhotoIds: exact, handle: null });
  }
  let handle: {
    defaultLogoId: string | null;
    logoCorner: LogoCorner;
    logoSizePercent: number;
    logoMarginPercent: number;
  } | null = null;
  try {
    const handles = await listHandles(supabase, located.workspaceId);
    const first = located.brief.handles[0]?.id ?? "";
    const found = handles.find((item) => item.id === first);
    if (found) {
      handle = {
        defaultLogoId: found.defaultLogoId,
        logoCorner: found.logoCorner,
        logoSizePercent: found.logoSizePercent,
        logoMarginPercent: found.logoMarginPercent,
      };
    }
  } catch {
    handle = null;
  }
  return normalizeLogoSlots({ chosen: null, exactPhotoIds: exact, handle });
}

async function drawOnClean(
  supabase: SupabaseClient,
  located: Located,
  slots: readonly BriefLogoSlot[],
  bytes: Uint8Array,
  contentType: MadeImage["contentType"],
): Promise<{ placements: StoredLogoPlacement[]; failed: boolean; finished: Uint8Array | null }> {
  const intent = intentPlacements(slots);
  try {
    const sources = await loadOverlaySources(supabase, located.workspaceId, located.brief, slots);
    if (!sources) return { placements: intent, failed: true, finished: null };
    const drawn = await overlayLogos({ clean: bytes, contentType, sources });
    if (!drawn.ok || !drawn.separateFile) {
      return { placements: drawn.placements.length > 0 ? drawn.placements : intent, failed: true, finished: null };
    }
    return { placements: drawn.placements, failed: false, finished: drawn.finished };
  } catch {
    return { placements: intent, failed: true, finished: null };
  }
}

async function drawPlaced(
  supabase: SupabaseClient,
  located: Located,
  bytes: Uint8Array,
  contentType: MadeImage["contentType"],
  stored: readonly StoredLogoPlacement[],
): Promise<{ placements: StoredLogoPlacement[]; failed: boolean; finished: Uint8Array | null }> {
  if (stored.length === 0) return { placements: [], failed: false, finished: null };
  const slots = slotsFromPlacements(stored);
  const sources = await loadOverlaySources(supabase, located.workspaceId, located.brief, slots);
  if (!sources || sources.length !== stored.length) return { placements: [...stored], failed: true, finished: null };
  const items = [];
  for (let index = 0; index < stored.length; index += 1) {
    const placement = stored[index];
    const source = sources[index];
    if (!placement || !source) return { placements: [...stored], failed: true, finished: null };
    const same =
      source.corner === placement.corner &&
      source.source === placement.source &&
      (placement.source === "library" ? source.logoId === placement.logoId : source.photoId === placement.photoId);
    if (!same || source.versions.length === 0) return { placements: [...stored], failed: true, finished: null };
    items.push({ placement, versions: source.versions, x: placement.x, y: placement.y, width: placement.width });
  }
  const drawn = await replacePlacedLogos({ clean: bytes, contentType, items });
  if (!drawn.ok || !drawn.separateFile) return { placements: drawn.ok ? drawn.placements : [...stored], failed: true, finished: null };
  return { placements: drawn.placements, failed: false, finished: drawn.finished };
}

// Logos first, then app text, both on a copy of the clean picture.
// briefLogosWhenEmpty draws the handle's usual logo when this version has none yet.
async function paintPicture(
  supabase: SupabaseClient,
  located: Located,
  bytes: Uint8Array,
  contentType: MadeImage["contentType"],
  decor: PictureDecor,
  briefLogosWhenEmpty: boolean,
): Promise<{ placements: StoredLogoPlacement[]; text: TextLayer[]; logoFailed: boolean; textFailed: boolean; finished: Uint8Array | null }> {
  let working = bytes;
  let placements: StoredLogoPlacement[] = [];
  let logoFailed = false;
  let separate = false;
  if (decor.placements.length > 0) {
    const drawn = await drawPlaced(supabase, located, bytes, contentType, decor.placements);
    placements = drawn.placements;
    logoFailed = drawn.failed;
    if (drawn.finished) {
      working = drawn.finished;
      separate = true;
    }
  } else if (briefLogosWhenEmpty) {
    const slots = await slotsForBrief(supabase, located);
    if (slots.length > 0) {
      const drawn = await drawOnClean(supabase, located, slots, bytes, contentType);
      placements = drawn.placements;
      logoFailed = drawn.failed;
      if (drawn.finished) {
        working = drawn.finished;
        separate = true;
      }
    }
  }
  let text = decor.text;
  let textFailed = false;
  if (hasAppDrawnText(decor.text)) {
    const painted = await drawTextOnImage({ base: working, contentType, layers: decor.text });
    if (!painted.ok) textFailed = true;
    else {
      working = painted.bytes;
      text = painted.layers;
      separate = true;
    }
  } else {
    text = [];
  }
  return { placements, text, logoFailed, textFailed, finished: separate ? working : null };
}

type Timed = { id: string; createdAt: string };

export function newerPiece<T extends Timed>(rows: readonly T[]): T | null {
  let best: T | null = null;
  for (const row of rows) {
    if (!best || row.createdAt > best.createdAt || (row.createdAt === best.createdAt && row.id > best.id)) best = row;
  }
  return best;
}

export function shownCaption<T>(original: T | null, takes: readonly (T & Timed)[]): T | null {
  return newerPiece(takes) ?? original;
}

export function shownImagePath(
  original: string | null,
  pictures: readonly { id: string; createdAt: string; path: string }[],
  choice: PictureChoice = UNSET_PICTURE_CHOICE,
): string | null {
  const current = resolveChosenPicture(
    original ? { id: ORIGINAL_PICTURE_CHOICE, createdAt: "", path: original } : null,
    pictures,
    choice,
  );
  return current?.path ?? null;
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
    .select(
      "id, variant, status, notice, image_path, finished_image_path, logo_placements, logo_overlay_failed, text_layers, photo_adjustments, calls, chosen_picture_kind, chosen_picture_id, picture_source, original_bucket, original_image_path",
    )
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
      ...readLogoState(item),
      text_layers: readTextState(item),
      photo_adjustments: readAdjustments(item),
      calls: parseCalls(item.calls),
      ...photoFitFields(item.calls),
      referencePhotos: referencePhotosFromCalls(item.calls),
      choice: pictureChoiceFromRow(item.chosen_picture_kind, item.chosen_picture_id),
      picture_source: pictureSourceOf(item.picture_source),
      ...readOriginal(item),
    });
  }
  return rows;
}

function photoFitFields(calls: unknown): { rawCalls: unknown; photoFitChoice: PhotoFitChoice; photoNote: string } {
  const choice = photoFitChoiceFromCalls(calls);
  return { rawCalls: calls, photoFitChoice: choice.choice, photoNote: choice.note };
}

function photoFitCostHeading(photoCaptionUsd: number | null, handleCount: number): string | null {
  if (photoCaptionUsd === null) return null;
  const priced = estimateCaptionOnlyCost(photoCaptionUsd, 1, Math.max(handleCount, 1));
  return priced ? ceilingHeading(priced) : null;
}

function withPhotoNote(located: Located, row: DraftRow): Located {
  const brief = captionBriefForChoice(located.brief, row.photoFitChoice, row.photoNote);
  return brief === located.brief ? located : { ...located, brief };
}

async function captionRows(supabase: SupabaseClient, located: Located, draftIds: string[]): Promise<CaptionRow[]> {
  if (draftIds.length === 0) return [];
  const listed = await supabase
    .from("post_draft_captions")
    .select("id, post_draft_id, handle_id, handle_name, platform, caption, hashtags, alt_text, calls")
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
        id: asUuid(item.id) || handleId,
        post_draft_id: postDraftId,
        handle_id: handleId,
        handle_name: typeof item.handle_name === "string" ? item.handle_name : "",
        platform: typeof item.platform === "string" ? item.platform : "",
        caption: item.caption,
        hashtags: item.hashtags,
        alt_text: typeof item.alt_text === "string" ? item.alt_text : "",
        calls: parseCalls(item.calls),
        pictureMatch: pictureMatchFromStored(item.calls, item.caption),
        photoFits: photoFitsFromCalls(item.calls),
      },
    ];
  });
}

async function takeRows(supabase: SupabaseClient, located: Located, draftIds: string[]): Promise<CaptionTakeRow[]> {
  if (draftIds.length === 0) return [];
  const listed = await supabase
    .from("post_draft_caption_takes")
    .select("id, post_draft_id, handle_id, handle_name, platform, caption, hashtags, alt_text, created_at, calls")
    .eq("workspace_id", located.workspaceId)
    .in("post_draft_id", draftIds);
  if (listed.error) throw saveError(listed.error);
  if (!Array.isArray(listed.data)) return [];
  return listed.data.flatMap((item) => {
    const id = asUuid(item.id);
    const postDraftId = asUuid(item.post_draft_id);
    const handleId = asUuid(item.handle_id);
    if (!id || !postDraftId || !handleId || typeof item.caption !== "string") return [];
    return [
      {
        id,
        post_draft_id: postDraftId,
        handle_id: handleId,
        handle_name: typeof item.handle_name === "string" ? item.handle_name : "",
        platform: typeof item.platform === "string" ? item.platform : "",
        caption: item.caption,
        hashtags: item.hashtags,
        alt_text: typeof item.alt_text === "string" ? item.alt_text : "",
        calls: parseCalls(item.calls),
        pictureMatch: pictureMatchFromStored(item.calls, item.caption),
        photoFits: photoFitsFromCalls(item.calls),
        created_at: typeof item.created_at === "string" ? item.created_at : "",
      },
    ];
  });
}

async function pictureRows(supabase: SupabaseClient, located: Located, draftIds: string[]): Promise<PictureRow[]> {
  if (draftIds.length === 0) return [];
  const listed = await supabase
    .from("post_draft_pictures")
    .select(
      "id, post_draft_id, image_path, finished_image_path, logo_placements, logo_overlay_failed, text_layers, photo_adjustments, created_at, calls, alt_text, alt_stale, picture_source, original_bucket, original_image_path",
    )
    .eq("workspace_id", located.workspaceId)
    .in("post_draft_id", draftIds);
  if (listed.error) throw saveError(listed.error);
  if (!Array.isArray(listed.data)) return [];
  return listed.data.flatMap((item) => {
    const id = asUuid(item.id);
    const postDraftId = asUuid(item.post_draft_id);
    if (!id || !postDraftId || typeof item.image_path !== "string") return [];
    return [
      {
        id,
        post_draft_id: postDraftId,
        image_path: item.image_path,
        ...readLogoState(item),
        text_layers: readTextState(item),
        photo_adjustments: readAdjustments(item),
        created_at: typeof item.created_at === "string" ? item.created_at : "",
        calls: parseCalls(item.calls),
        referencePhotos: referencePhotosFromCalls(item.calls),
        alt_text: typeof item.alt_text === "string" ? item.alt_text : "",
        alt_stale: item.alt_stale === true,
        picture_source: pictureSourceOf(item.picture_source),
        ...readOriginal(item),
      },
    ];
  });
}

function shownPictureSource(row: DraftRow, pictures: readonly PictureRow[]): PictureSource {
  if (row.choice.kind === "original") return row.picture_source;
  if (row.choice.kind === "picture") {
    return pictures.find((picture) => picture.id === row.choice.pictureId)?.picture_source ?? "ai";
  }
  const newest = [...pictures].sort(
    (left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id),
  );
  return newest.at(-1)?.picture_source ?? row.picture_source;
}

function piecesFrom(rows: DraftRow[], captions: CaptionRow[], firstHandleId: string): StoredPiece[] {
  return rows.map((row) => {
    const mine = captions.filter((caption) => caption.post_draft_id === row.id);
    const driving = mine.find((caption) => caption.handle_id === firstHandleId);
    return {
      variant: row.variant,
      handleIds: mine.map((caption) => caption.handle_id),
      hasImage: Boolean(row.image_path),
      drivingMatch: driving?.pictureMatch ?? null,
    };
  });
}

function latestTime(values: readonly string[]): string {
  return values.filter((value) => value.trim()).sort().at(-1) ?? "";
}

function takesForDraft(original: readonly HistoryCall[], pictures: readonly PictureRow[], draftId: string): PictureTakes {
  return pictureTakePrompts(
    original,
    pictures
      .filter((picture) => picture.post_draft_id === draftId)
      .map((picture) => ({ id: picture.id, createdAt: picture.created_at, calls: picture.calls })),
  );
}

function shownDrivingMatch(
  brief: CreativeBrief,
  originals: readonly CaptionRow[],
  takes: readonly CaptionTakeRow[],
  draftId: string,
): PictureMatch | null {
  const firstId = brief.handles[0]?.id ?? "";
  if (!firstId) return null;
  const original = originals.find((caption) => caption.post_draft_id === draftId && caption.handle_id === firstId) ?? null;
  const shown = shownCaption(
    original ? captionFields(original) : null,
    takes
      .filter((take) => take.post_draft_id === draftId && take.handle_id === firstId)
      .map((take) => captionFields(take)),
  );
  return shown?.pictureMatch ?? null;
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

/**
 * The picture the vision call will see. It is this draft's stored file.
 * A new photo is written to that path and read back before any model call.
 * An existing photo is read from the draft row. No other photo is substituted.
 * Nothing is reserved on the monthly cap here. A missing photo returns before generate().
 */
async function draftPhotoForVision(
  supabase: SupabaseClient,
  located: Located,
  variant: number,
  photo: { bytes: Uint8Array; fileName: string } | null,
): Promise<StagedDraftPhoto> {
  const draftId = await ensureDraft(supabase, located, variant);
  const current = await supabase
    .from("post_drafts")
    .select("image_path, picture_source")
    .eq("workspace_id", located.workspaceId)
    .eq("id", draftId)
    .maybeSingle();
  if (current.error) throw saveError(current.error);
  const imagePath = typeof current.data?.image_path === "string" ? current.data.image_path : "";
  const source = pictureSourceOf(current.data?.picture_source);
  if (imagePath) {
    if (source !== "user_photo") return { error: DRAFT_PHOTO_MISSING };
    const loaded = await loadVersionOnePhoto(supabase, located.workspaceId, "user_photo", imagePath);
    if (!loaded || "error" in loaded) return { error: DRAFT_PHOTO_MISSING };
    return { image: loaded.image, path: imagePath, fileName: photo?.fileName || "Photo" };
  }
  if (!photo) return { error: DRAFT_PHOTO_MISSING };
  const path = draftImagePath(located.workspaceId, draftId, "jpg");
  const uploaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(path, photo.bytes, {
    contentType: "image/jpeg",
    upsert: true,
  });
  if (uploaded.error) return { error: PHOTO_SAVE_MESSAGE };
  const loaded = await loadVersionOnePhoto(supabase, located.workspaceId, "user_photo", path);
  if (!loaded || "error" in loaded) return { error: DRAFT_PHOTO_MISSING };
  return { image: loaded.image, path, fileName: photo.fileName || "Photo" };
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
      calls: callsWithPictureMatch(caption.calls, caption.pictureMatch, caption.photoFits),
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
    const painted = await paintPicture(supabase, located, image.bytes, image.contentType, { placements: [], text: [] }, true);
    const uploaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(path, image.bytes, {
      contentType: image.contentType,
      upsert: true,
    });
    if (uploaded.error) throw saveError(uploaded.error);
    let finishedPath: string | null = null;
    if (painted.finished) {
      finishedPath = draftFinishedImagePath(located.workspaceId, draftId, image.extension);
      const finished = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(
        finishedPath,
        painted.finished,
        finishedImageUpload(image.contentType),
      );
      if (finished.error) finishedPath = null;
    }
    const saved = await supabase
      .from("post_drafts")
      .update({
        image_path: path,
        image_content_type: image.contentType,
        picture_source: image.source === "user_photo" ? "user_photo" : "ai",
        original_bucket: image.source === "user_photo" ? image.originalBucket ?? null : null,
        original_image_path: image.source === "user_photo" ? image.originalPath ?? null : null,
        calls: callsWithReferencePhotos(callsPayload(image.calls), image.referencePhotos ?? []),
        text_layers: painted.text,
        finished_image_path: finishedPath,
        logo_placements: painted.placements,
        logo_overlay_failed: painted.logoFailed || (painted.placements.length > 0 && !finishedPath),
      })
      .eq("workspace_id", located.workspaceId)
      .eq("id", draftId)
      .select("id");
    if (saved.error || !Array.isArray(saved.data) || saved.data.length !== 1) {
      await supabase.storage.from(DRAFT_IMAGE_BUCKET).remove([path, ...(finishedPath ? [finishedPath] : [])]);
      throw saveError(saved.error);
    }
  }
  await markStatus(supabase, located, draftId);
}

async function writeNotice(supabase: SupabaseClient, located: Located, notice: string, onlyDraftId?: string): Promise<void> {
  const noted = onlyDraftId
    ? await supabase
        .from("post_drafts")
        .update({ notice: clipNotice(notice) })
        .eq("workspace_id", located.workspaceId)
        .eq("post_brief_id", located.briefId)
        .eq("brief_version", located.version)
        .eq("id", onlyDraftId)
        .select("id")
    : await supabase
        .from("post_drafts")
        .update({ notice: clipNotice(notice) })
        .eq("workspace_id", located.workspaceId)
        .eq("post_brief_id", located.briefId)
        .eq("brief_version", located.version)
        .select("id");
  if (noted.error) throw saveError(noted.error);
  if (onlyDraftId && (!Array.isArray(noted.data) || noted.data.length !== 1)) throw saveError(noted.error);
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

async function viewFrom(
  supabase: SupabaseClient,
  located: Located,
  rows: DraftRow[],
  pinnedDraftId: string,
): Promise<DraftView | null> {
  if (rows.length === 0) return null;
  const draftIds = rows.map((row) => row.id);
  const captions = await captionRows(supabase, located, draftIds);
  const takes = await takeRows(supabase, located, draftIds);
  const pictures = await pictureRows(supabase, located, draftIds);
  const ceilings = await loadRedoCeilings(supabase);
  const captionUsd = located.brief.pictureSource === "user_photo" ? ceilings.photoCaptionUsd : ceilings.captionUsd;
  const photoFitCost = photoFitCostHeading(ceilings.photoCaptionUsd, located.brief.handles.length);
  const editPrices = await loadPictureEditPrices(supabase);
  const variants: DraftVariantView[] = [];
  let pictureNote = "";
  const adjustBaseUrl = await photoAdjustBaseUrl(supabase, located.workspaceId, located.brief);
  for (const row of rows) {
    const mine = captions.filter((caption) => caption.post_draft_id === row.id);
    const ordered = located.brief.handles.flatMap((handle) => {
      const original = mine.find((caption) => caption.handle_id === handle.id) ?? null;
      const shown = shownCaption(
        original ? captionFields(original) : null,
        takes
          .filter((take) => take.post_draft_id === row.id && take.handle_id === handle.id)
          .map(captionFields),
      );
      return shown ? [shown] : [];
    });
    const ownPictures = pictures.filter((picture) => picture.post_draft_id === row.id);
    const ownTakes = takes.filter((take) => take.post_draft_id === row.id);
    const orderedPictures = [...ownPictures].sort(
      (left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id),
    );
    const imagePath = shownImagePath(
      displayImagePath(row.image_path, row.finished_image_path),
      orderedPictures.map((picture) => ({
        id: picture.id,
        createdAt: picture.created_at,
        path: displayImagePath(picture.image_path, picture.finished_image_path) ?? picture.image_path,
      })),
      row.choice,
    );
    const shownPicture = resolveChosenPicture(
      row.image_path ? { id: ORIGINAL_PICTURE_CHOICE, createdAt: "", calls: row.calls } : null,
      orderedPictures.map((picture) => ({ id: picture.id, createdAt: picture.created_at, calls: picture.calls })),
      row.choice,
    );
    const versionIds = [
      ...(row.image_path ? [ORIGINAL_PICTURE_CHOICE] : []),
      ...orderedPictures.map((picture) => picture.id),
    ];
    const imageUrl = await signedImage(supabase, imagePath);
    if (imagePath && !imageUrl) pictureNote = PICTURE_LINK_MESSAGE;
    const pictureVersions = await versionViews(supabase, row, ownPictures, adjustBaseUrl);
    variants.push({
      draftId: row.id,
      variant: row.variant,
      label: versionLabel(row.variant),
      status: row.status,
      hasImage: Boolean(imagePath),
      imageUrl,
      ratio: pictureAspectRatio(located.brief),
      imagePrompts: imagePath ? piecePrompts(shownPicture?.calls ?? []) : [],
      chosenPictureId: chosenPictureIdForView(versionIds, row.choice),
      pictures: pictureVersions,
      captionAhead:
        Boolean(imagePath) &&
        captionIsAhead(
          latestTime(ownTakes.map((take) => take.created_at)),
          latestTime(ownPictures.map((picture) => picture.created_at)),
        ),
      captions: ordered.map((caption) => ({
        handleId: caption.handleId,
        handleName: caption.handleName,
        platform: caption.platform,
        caption: caption.caption,
        hashtags: caption.hashtags,
        altText: caption.altText,
        limit: captionNorm(caption.platform).captionCharacters,
        prompts: piecePrompts(caption.calls),
      })),
      photoFit: photoFitNotice({
        pictureSource: shownPictureSource(row, ownPictures),
        ideaSource: located.brief.idea.source,
        choice: row.photoFitChoice,
        fits: ordered[0]?.photoFits !== false,
        ideaTitle: located.brief.idea.title,
        costHeading: photoFitCost,
      }),
    });
  }
  const progress = draftProgress(located.brief.variations, variants);
  const notice = rows.map((row) => row.notice.trim()).find(Boolean) ?? "";
  return {
    draftId: pinnedDraftId,
    hook: located.brief.idea.hook,
    notice,
    canFinish: pinnedDraftId ? false : progress !== "ready",
    pictureNote,
    captionRedoLabel: redoControlLabel("caption", captionUsd),
    imageRedoLabel: redoControlLabel("image", pictureRedoUsd(ceilings.imageUsd, ceilings.rewriteUsd)),
    notesEditLabel: notesEditLabel(editPrices.notesUsd),
    preciseEditLabel: preciseEditLabel(editPrices.preciseUsd),
    redoBothLabel: redoBothLabel(ceilings.captionUsd, ceilings.imageUsd, ceilings.rewriteUsd ?? 0),
    altRewriteLabel: altRewriteLabel(ceilings.rewriteUsd),
    variants,
  };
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
  return viewFrom(supabase, located, await draftRows(supabase, located), "");
}

type PinnedDraft = { located: Located; row: DraftRow };

// One saved post, by id, in this workspace. The brief is the version stored on
// the row, not the newest version and not the open post input.
async function readPinnedDraft(supabase: SupabaseClient, workspaceId: string, draftId: string): Promise<PinnedDraft | null> {
  if (!UUID.test(workspaceId) || !UUID.test(draftId)) return null;
  const found = await supabase
    .from("post_drafts")
    .select(
      "id, workspace_id, post_brief_id, post_input_id, brief_version, variant, status, notice, image_path, finished_image_path, logo_placements, logo_overlay_failed, text_layers, photo_adjustments, calls, chosen_picture_kind, chosen_picture_id, picture_source, original_bucket, original_image_path",
    )
    .eq("workspace_id", workspaceId)
    .eq("id", draftId)
    .maybeSingle();
  if (found.error) throw saveError(found.error);
  const data = found.data;
  if (!data || asUuid(data.workspace_id) !== workspaceId || asUuid(data.id) !== draftId) return null;
  const briefId = asUuid(data.post_brief_id);
  const postInputId = asUuid(data.post_input_id);
  const version = Number(data.brief_version);
  const row = {
    id: draftId,
    variant: Number(data.variant),
    status: data.status === "ready" ? "ready" : "partial",
    notice: typeof data.notice === "string" ? data.notice : "",
    image_path: typeof data.image_path === "string" ? data.image_path : null,
    ...readLogoState(data),
    text_layers: readTextState(data),
    photo_adjustments: readAdjustments(data),
    calls: parseCalls(data.calls),
    ...photoFitFields(data.calls),
    referencePhotos: referencePhotosFromCalls(data.calls),
    choice: pictureChoiceFromRow(data.chosen_picture_kind, data.chosen_picture_id),
    picture_source: pictureSourceOf(data.picture_source),
    ...readOriginal(data),
  } satisfies DraftRow;
  if (!briefId || !postInputId || !Number.isInteger(row.variant) || !Number.isInteger(version) || version < 1) return null;
  const versionRow = await supabase
    .from("post_brief_versions")
    .select("workspace_id, post_brief_id, version, body")
    .eq("workspace_id", workspaceId)
    .eq("post_brief_id", briefId)
    .eq("version", version)
    .maybeSingle();
  if (versionRow.error) throw saveError(versionRow.error);
  const saved = versionRow.data;
  if (!saved || asUuid(saved.workspace_id) !== workspaceId || asUuid(saved.post_brief_id) !== briefId) return null;
  if (Number(saved.version) !== version) return null;
  const brief = parseCreativeBrief(saved.body);
  if (!brief) return null;
  return { located: { workspaceId, briefId, postInputId, version, brief }, row };
}

async function openPhotoMismatch(supabase: SupabaseClient, pinned: PinnedDraft): Promise<boolean> {
  const captions = await captionRows(supabase, pinned.located, [pinned.row.id]);
  const takes = await takeRows(supabase, pinned.located, [pinned.row.id]);
  const ordered = pinned.located.brief.handles.flatMap((handle) => {
    const original = captions.find((caption) => caption.handle_id === handle.id) ?? null;
    const shown = shownCaption(
      original ? captionFields(original) : null,
      takes.filter((take) => take.handle_id === handle.id).map(captionFields),
    );
    return shown ? [shown] : [];
  });
  return (
    photoFitNotice({
      pictureSource: pinned.row.picture_source,
      ideaSource: pinned.located.brief.idea.source,
      choice: pinned.row.photoFitChoice,
      fits: ordered[0]?.photoFits !== false,
      ideaTitle: pinned.located.brief.idea.title,
      costHeading: null,
    }) !== null
  );
}

async function rememberPhotoFitChoice(
  supabase: SupabaseClient,
  pinned: PinnedDraft,
  choice: "kept" | "photo",
  note = "",
): Promise<void> {
  const updated = await supabase
    .from("post_drafts")
    .update({ calls: callsWithPhotoFitChoice(pinned.row.rawCalls, choice, note) })
    .eq("workspace_id", pinned.located.workspaceId)
    .eq("id", pinned.row.id)
    .select("id");
  if (updated.error || !Array.isArray(updated.data) || updated.data.length !== 1) throw saveError(updated.error);
}

export async function keepPhotoIdea(
  supabase: SupabaseClient,
  input: { workspaceId: string; draftId: string },
): Promise<{ error: string | null }> {
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, input.workspaceId, input.draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return { error: DRAFT_NOT_FOUND_MESSAGE };
  if (pinned.row.photoFitChoice !== "open") return { error: null };
  if (!(await openPhotoMismatch(supabase, pinned))) return { error: null };
  await rememberPhotoFitChoice(supabase, pinned, "kept");
  return { error: null };
}

export async function writeCaptionFromPhoto(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    userId: string;
    draftId: string;
    note: string;
    generateImpl?: GenerateFn;
  },
): Promise<{ error: string | null; saved: boolean }> {
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, input.workspaceId, input.draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return { error: DRAFT_NOT_FOUND_MESSAGE, saved: false };
  if (pinned.row.photoFitChoice !== "open") return { error: null, saved: true };
  if (!(await openPhotoMismatch(supabase, pinned))) return { error: null, saved: false };
  const parsed = parsePhotoNote(typeof input.note === "string" ? input.note : "");
  if ("error" in parsed) return { error: PHOTO_NOTE_LONG, saved: false };
  const photoBrief = briefForPhotoNote(pinned.located.brief, parsed.note);
  if (!photoBrief || photoBrief.handles.length === 0) return { error: CHOOSE_PHOTO_MESSAGE, saved: false };
  if (pinned.row.picture_source !== "user_photo" || !pinned.row.image_path) {
    return { error: DRAFT_PHOTO_MISSING, saved: false };
  }
  const loaded = await loadVersionOnePhoto(supabase, input.workspaceId, "user_photo", pinned.row.image_path);
  if (!loaded || "error" in loaded) return { error: DRAFT_PHOTO_MISSING, saved: false };
  const written: MadeCaption[] = [];
  let warning = "";
  for (const handle of photoBrief.handles) {
    let made: MadeCaption | null = null;
    const result = await redoCaptionPiece({
      brief: photoBrief,
      workspaceId: pinned.located.workspaceId,
      userId: input.userId,
      variant: pinned.row.variant,
      handleId: handle.id,
      photo: loaded.image,
      photoFileName: photoBrief.userPhoto?.fileName ?? "",
      photoPath: pinned.row.image_path,
      generateImpl: input.generateImpl,
      onCaption: async (caption) => {
        made = caption;
      },
    });
    if (!made) return { error: result.error, saved: false };
    if (result.error) warning = result.error;
    written.push(made);
  }
  await rememberPhotoFitChoice(supabase, pinned, "photo", parsed.note);
  for (const caption of written) {
    await saveCaptionTake(supabase, pinned.located, pinned.row.id, caption);
  }
  await writeNotice(supabase, pinned.located, warning, pinned.row.id);
  return { error: warning || null, saved: true };
}

export async function loadDraftById(
  supabase: SupabaseClient,
  workspaceId: string,
  draftId: string,
): Promise<DraftView | null> {
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, workspaceId, draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return null;
  return viewFrom(supabase, pinned.located, [pinned.row], pinned.row.id);
}

function captionFields(row: CaptionRow & { id?: string; created_at?: string }): ShownCaption {
  return {
    id: row.id ?? row.handle_id,
    createdAt: row.created_at ?? "",
    handleId: row.handle_id,
    handleName: row.handle_name,
    platform: row.platform,
    caption: row.caption,
    hashtags: tagsOf(row.hashtags),
    altText: row.alt_text,
    calls: row.calls,
    pictureMatch: row.pictureMatch,
    photoFits: row.photoFits,
  };
}

function modelOf(calls: readonly HistoryCall[]): string {
  for (let index = calls.length - 1; index >= 0; index -= 1) {
    const call = calls[index];
    if (call?.modelId && !call.refused && !isPictureAltCall(call)) return call.modelId;
  }
  return "";
}

async function signedLogo(supabase: SupabaseClient, placement: StoredLogoPlacement): Promise<string | null> {
  const path = placement.filePath;
  if (!path || path.includes("..")) return null;
  const bucket = placement.source === "exact" ? INSPIRATION_BUCKET : LOGO_BUCKET;
  const signed = await supabase.storage.from(bucket).createSignedUrl(path, LOGO_URL_SECONDS);
  const url = signed.data?.signedUrl ?? "";
  if (signed.error || !url) return null;
  const ok = placement.source === "exact" ? isPrivateInspirationUrl(url) : isLogoSignedUrl(url);
  return ok ? url : null;
}

async function logoViews(supabase: SupabaseClient, placements: readonly StoredLogoPlacement[]): Promise<PlacedLogoView[] | undefined> {
  if (placements.length === 0) return undefined;
  const views: PlacedLogoView[] = [];
  for (const placement of placements) {
    const imageUrl = await signedLogo(supabase, placement);
    if (!imageUrl) return undefined;
    views.push({
      key: placementKey(placement),
      name: placement.name || "Logo",
      corner: placement.corner,
      sizePercent: placement.sizePercent,
      marginPercent: placement.marginPercent,
      x: placement.x,
      y: placement.y,
      width: placement.width,
      height: placement.height,
      imageUrl,
      lowContrast: placement.lowContrast,
    });
  }
  return views;
}

async function photoAdjustBaseUrl(supabase: SupabaseClient, workspaceId: string, brief: CreativeBrief): Promise<string | null> {
  const photo = brief.pictureSource === "user_photo" ? brief.userPhoto : null;
  if (!photo || !pathInWorkspace(workspaceId, photo.shrunkPath)) return null;
  const signed = await supabase.storage.from(INSPIRATION_BUCKET).createSignedUrl(photo.shrunkPath, DRAFT_URL_SECONDS);
  const url = signed.data?.signedUrl ?? "";
  if (signed.error || !isPrivateInspirationUrl(url)) return null;
  return url;
}

async function versionViews(
  supabase: SupabaseClient,
  row: DraftRow,
  pictures: readonly PictureRow[],
  adjustBaseUrl: string | null,
): Promise<DraftVariantView["pictures"]> {
  const later = pictures
    .filter((picture) => picture.post_draft_id === row.id)
    .sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
  const sources = [
    ...(row.image_path
      ? [
          {
            id: ORIGINAL_PICTURE_ID,
            path: displayImagePath(row.image_path, row.finished_image_path) ?? row.image_path,
            cleanPath: row.image_path,
            placements: row.logo_placements,
            textLayers: row.text_layers,
            adjustments: row.photo_adjustments,
            calls: row.calls,
            photos: row.referencePhotos,
            altText: "",
            altStale: false,
            logoNote: logoNoteFor(row.logo_placements, row.logo_overlay_failed),
            logoOverlayFailed: row.logo_overlay_failed,
            source: row.picture_source,
          },
        ]
      : []),
    ...later.map((picture) => ({
      id: picture.id,
      path: displayImagePath(picture.image_path, picture.finished_image_path) ?? picture.image_path,
      cleanPath: picture.image_path,
      placements: picture.logo_placements,
      textLayers: picture.text_layers,
      adjustments: picture.photo_adjustments,
      calls: picture.calls,
      photos: picture.referencePhotos,
      altText: picture.alt_text,
      altStale: picture.alt_stale,
      logoNote: logoNoteFor(picture.logo_placements, picture.logo_overlay_failed),
      logoOverlayFailed: picture.logo_overlay_failed,
      source: picture.picture_source,
    })),
  ];
  const views: DraftVariantView["pictures"] = [];
  for (const source of sources) {
    const modelId = modelOf(source.calls);
    const signed = await signedImage(supabase, source.path);
    const finished = source.path !== source.cleanPath;
    const stamp = `${placementRevision(source.placements)}-${textRevision(source.textLayers)}-${adjustmentRevision(source.adjustments)}`;
    const imageUrl = signed && (finished || source.source === "user_photo") ? withCacheBust(signed, stamp) : signed;
    views.push({
      id: source.id,
      imageUrl,
      cleanImageUrl: await signedImage(supabase, source.cleanPath),
      logos: source.logoOverlayFailed ? undefined : await logoViews(supabase, source.placements),
      textLayers: source.textLayers,
      adjustments: source.adjustments,
      adjustBaseUrl: source.source === "user_photo" ? adjustBaseUrl : null,
      modelId,
      prompts: piecePrompts(source.calls),
      switchNote: source.source === "user_photo" ? "" : editorDifferenceNote(DEFAULT_IMAGE_EDITOR.modelId, modelId),
      versionNote: versionMakerNote(source.calls),
      photoNote: photoSetupLine(source.photos),
      altText: source.altText,
      altStale: source.altStale,
      logoNote: source.logoNote,
      logoOverlayFailed: source.logoOverlayFailed,
      source: source.source,
    });
  }
  return views;
}

export async function loadPictureEditPrices(
  supabase: SupabaseClient,
): Promise<{ notesUsd: number | null; preciseUsd: number | null; notesMicros: number; preciseMicros: number }> {
  try {
    const flux = await getModel(supabase, "image", DEFAULT_IMAGE_EDITOR.qualityTier);
    const gpt = await getModel(supabase, "image", "best");
    const fluxMicros = ceilingMicros(flux.maxCostUsd, flux.modelId);
    const gptMicros = ceilingMicros(gpt.maxCostUsd, gpt.modelId);
    if (fluxMicros <= 0 || gptMicros <= 0) {
      return { notesUsd: null, preciseUsd: null, notesMicros: 0, preciseMicros: 0 };
    }
    // The button shows the alt-text read as well. The monthly cap is reserved
    // inside generate() for the picture call, so a failed read does not block the edit.
    let altMicros = 0;
    try {
      altMicros = Math.round((await getModel(supabase, IMAGE_PROMPT_ROW.assetType, IMAGE_PROMPT_ROW.qualityTier)).maxCostUsd * 1_000_000);
    } catch {
      altMicros = 0;
    }
    return {
      notesMicros: fluxMicros + gptMicros,
      preciseMicros: gptMicros,
      notesUsd: (fluxMicros + gptMicros + altMicros) / 1_000_000,
      preciseUsd: (gptMicros + altMicros) / 1_000_000,
    };
  } catch {
    return { notesUsd: null, preciseUsd: null, notesMicros: 0, preciseMicros: 0 };
  }
}

function pictureEditFailure(error: unknown): string {
  if (error instanceof SpendCapError || error instanceof PostDraftError) return makeErrorMessage(error);
  if (error instanceof CostCeilingError || error instanceof GatewayError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return "The picture didn't come back. Try again in a moment.";
}

const PICTURE_CLOSED = "Couldn't open that picture. Refresh this page.";

async function loadEditImage(
  supabase: SupabaseClient,
  workspaceId: string,
  draftId: string,
  originalPath: string | null,
  pictureId: string,
): Promise<{ image: GenerateImageInput } | { error: string }> {
  const listed = await supabase
    .from("post_draft_pictures")
    .select("id, image_path, created_at")
    .eq("workspace_id", workspaceId)
    .eq("post_draft_id", draftId);
  if (listed.error) throw saveError(listed.error);
  const pictures = (Array.isArray(listed.data) ? listed.data : []).flatMap((item) => {
    const id = asUuid(item.id);
    const path = typeof item.image_path === "string" ? item.image_path : "";
    if (!id || !path) return [];
    return [{ id, path, createdAt: typeof item.created_at === "string" ? item.created_at : "" }];
  });
  const path = resolvePicturePath(originalPath, pictures, pictureId);
  if (!path || !imagePathOnDraft(workspaceId, draftId, path)) return { error: REDO_MISSING_MESSAGE };
  const downloaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).download(path);
  if (downloaded.error || !downloaded.data) return { error: PICTURE_CLOSED };
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  return imageFromBytes(bytes, "");
}

type SavedAlt = { text: string; stale: boolean };

async function withPictureAlt(input: {
  workspaceId: string;
  userId: string;
  bytes: Uint8Array;
  contentType: string;
  previousAlt: string;
  hint: string;
  calls: HistoryCall[];
  generateImpl?: GenerateFn;
}): Promise<{ calls: HistoryCall[]; alt: SavedAlt; warning: string }> {
  const loaded = imageFromBytes(input.bytes, input.contentType);
  if ("error" in loaded) {
    return { calls: input.calls, alt: { text: input.previousAlt, stale: true }, warning: "" };
  }
  const described = await describePicture({
    workspaceId: input.workspaceId,
    userId: input.userId,
    image: loaded.image,
    previousAlt: input.previousAlt,
    hint: input.hint,
    generateImpl: input.generateImpl,
  });
  return {
    calls: callsPayload([...input.calls, ...described.calls]),
    alt: { text: described.altText, stale: described.stale },
    warning: described.warning,
  };
}

function newestPictureAlt(pictures: readonly PictureRow[]): string {
  const latest = newerPiece(pictures.map((picture) => ({ ...picture, createdAt: picture.created_at })));
  return latest?.alt_text.trim() ?? "";
}

function altForChoice(pictures: readonly PictureRow[], choice: PictureChoice, captionAlt: string): string {
  if (choice.kind === "original") return captionAlt;
  if (choice.kind === "picture" && choice.pictureId) {
    const match = pictures.find((picture) => picture.id === choice.pictureId);
    if (match) return match.alt_text.trim() || captionAlt;
  }
  return newestPictureAlt(pictures) || captionAlt;
}

function firstCaptionAlt(
  brief: CreativeBrief,
  originals: readonly CaptionRow[],
  takes: readonly CaptionTakeRow[],
  draftId: string,
): string {
  const firstId = brief.handles[0]?.id ?? "";
  if (!firstId) return "";
  const original = originals.find((caption) => caption.post_draft_id === draftId && caption.handle_id === firstId) ?? null;
  const shown = shownCaption(
    original ? captionFields(original) : null,
    takes
      .filter((take) => take.post_draft_id === draftId && take.handle_id === firstId)
      .map((take) => captionFields(take)),
  );
  return shown?.altText.trim() ?? "";
}

export async function applyPictureEdit(
  supabase: SupabaseClient,
  input: {
    located: Located;
    draftId: string;
    image: GenerateImageInput;
    note: string;
    mode: PictureEditMode;
    userId: string;
    previousAlt?: string;
    noticeDraftId?: string;
    carried?: PictureDecor;
    generateImpl?: GenerateFn;
    fetchImpl?: typeof fetch;
  },
): Promise<{ error: string | null; saved: boolean }> {
  const prices = await loadPictureEditPrices(supabase);
  const carried = input.carried ?? { placements: [], text: [] };
  // Notes may also retry on GPT Image. That retry reserves its own hold after
  // FLUX returns. A missing price stops the edit before any call. The monthly
  // cap itself is reserved inside generate(), once per paid call.
  const needed = input.mode === "notes" ? prices.notesMicros - prices.preciseMicros : prices.preciseMicros;
  if (needed <= 0) return { error: COST_UNAVAILABLE_MESSAGE, saved: false };
  const run = await runPictureEdit({
    workspaceId: input.located.workspaceId,
    userId: input.userId,
    note: input.note,
    ratio: pictureAspectRatio(input.located.brief),
    image: input.image,
    mode: input.mode,
    logoCorners: cornersOf(carried.placements.length > 0 ? slotsFromPlacements(carried.placements) : await slotsForBrief(supabase, input.located)),
    hasAppText: hasAppDrawnText(carried.text),
    generateImpl: input.generateImpl,
  });
  if (!run.ok) return { error: pictureEditFailure(run.error), saved: false };
  const file = await imageFileFromEdit(run.imageSrc, input.fetchImpl ?? fetch);
  if (!file) return { error: PICTURE_FORMAT_MESSAGE, saved: false };
  const described = await withPictureAlt({
    workspaceId: input.located.workspaceId,
    userId: input.userId,
    bytes: file.bytes,
    contentType: file.contentType,
    previousAlt: input.previousAlt ?? "",
    hint: input.note,
    calls: run.calls,
    generateImpl: input.generateImpl,
  });
  try {
    await saveRedoImage(
      supabase,
      input.located,
      input.draftId,
      {
        variant: 1,
        ...file,
        calls: described.calls,
      },
      described.alt,
      carried,
    );
  } catch (error) {
    return { error: pictureEditFailure(error), saved: false };
  }
  await writeNotice(supabase, input.located, run.warning, input.noticeDraftId);
  return { error: run.warning || null, saved: true };
}

async function editOnDraft(
  supabase: SupabaseClient,
  input: {
    located: Located;
    draftId: string;
    originalPath: string | null;
    pictureId: string;
    note: string;
    mode: PictureEditMode;
    userId: string;
    source: { logo_placements: StoredLogoPlacement[]; text_layers: TextLayer[]; choice: PictureChoice };
    noticeDraftId?: string;
    generateImpl?: GenerateFn;
  },
): Promise<{ error: string | null; saved: boolean }> {
  if (!input.originalPath && input.pictureId === ORIGINAL_PICTURE_ID) return { error: REDO_MISSING_MESSAGE, saved: false };
  const picturesForSource = await pictureRows(supabase, input.located, [input.draftId]);
  if (input.pictureId !== ORIGINAL_PICTURE_ID && !picturesForSource.some((picture) => picture.id === input.pictureId)) {
    return { error: REDO_MISSING_MESSAGE, saved: false };
  }
  const carried = decorationsFromDraft(input.source, picturesForSource, input.pictureId);
  let loaded: { image: GenerateImageInput } | { error: string };
  try {
    loaded = await loadEditImage(supabase, input.located.workspaceId, input.draftId, input.originalPath, input.pictureId);
  } catch (error) {
    return { error: pictureEditFailure(error), saved: false };
  }
  if ("error" in loaded) return { error: loaded.error, saved: false };
  let previousAlt = "";
  try {
    const captions = await captionRows(supabase, input.located, [input.draftId]);
    const takes = await takeRows(supabase, input.located, [input.draftId]);
    const pictures = await pictureRows(supabase, input.located, [input.draftId]);
    const chosen = input.pictureId === ORIGINAL_PICTURE_ID ? null : pictures.find((picture) => picture.id === input.pictureId);
    previousAlt = chosen?.alt_text.trim() || firstCaptionAlt(input.located.brief, captions, takes, input.draftId);
  } catch (error) {
    return { error: pictureEditFailure(error), saved: false };
  }
  return applyPictureEdit(supabase, { ...input, image: loaded.image, previousAlt, carried });
}

export async function editDraftById(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    userId: string;
    draftId: string;
    pictureId: string;
    note: string;
    mode: PictureEditMode;
    generateImpl?: GenerateFn;
  },
): Promise<{ error: string | null; saved: boolean }> {
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, input.workspaceId, input.draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return { error: DRAFT_NOT_FOUND_MESSAGE, saved: false };
  return editOnDraft(supabase, {
    located: pinned.located,
    draftId: pinned.row.id,
    originalPath: pinned.row.image_path,
    pictureId: input.pictureId,
    note: input.note,
    mode: input.mode,
    userId: input.userId,
    source: pinned.row,
    noticeDraftId: pinned.row.id,
    generateImpl: input.generateImpl,
  });
}

export async function editCurrentPicture(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    userId: string;
    variant: number;
    pictureId: string;
    note: string;
    mode: PictureEditMode;
    generateImpl?: GenerateFn;
  },
): Promise<{ error: string | null; saved: boolean }> {
  const located = await locate(supabase, input.workspaceId);
  if (!located) throw new PostDraftError(NO_BRIEF_MESSAGE);
  if (!Number.isInteger(input.variant) || input.variant < 1 || input.variant > 5) {
    return { error: REDO_MISSING_MESSAGE, saved: false };
  }
  const rows = await draftRows(supabase, located);
  const row = rows.find((item) => item.variant === input.variant);
  if (!row) return { error: REDO_MISSING_MESSAGE, saved: false };
  return editOnDraft(supabase, {
    located,
    draftId: row.id,
    originalPath: row.image_path,
    pictureId: input.pictureId,
    note: input.note,
    mode: input.mode,
    userId: input.userId,
    source: row,
    generateImpl: input.generateImpl,
  });
}

// Selects the uploaded photo again. No model call and no charge.
// Crop, turn, brightness, text, and logo stay on that version.
// The uploaded original file is not read or written.
export async function restoreOriginalPhoto(
  supabase: SupabaseClient,
  input: { workspaceId: string; draftId: string },
): Promise<{ error: string | null }> {
  if (!UUID.test(input.draftId)) return { error: REDO_MISSING_MESSAGE };
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, input.workspaceId, input.draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return { error: DRAFT_NOT_FOUND_MESSAGE };
  if (
    pinned.row.picture_source !== "user_photo" ||
    !pinned.row.image_path ||
    !imagePathOnDraft(pinned.located.workspaceId, pinned.row.id, pinned.row.image_path)
  ) {
    return { error: BACK_TO_ORIGINAL_UNAVAILABLE };
  }
  const pictures = await pictureRows(supabase, pinned.located, [pinned.row.id]);
  if (!pictures.some((picture) => picture.picture_source !== "user_photo")) {
    return { error: BACK_TO_ORIGINAL_UNAVAILABLE };
  }
  const updated = await supabase
    .from("post_drafts")
    .update({ chosen_picture_kind: "original", chosen_picture_id: null })
    .eq("workspace_id", pinned.located.workspaceId)
    .eq("id", pinned.row.id)
    .select("id");
  if (updated.error || !Array.isArray(updated.data) || updated.data.length !== 1) {
    return { error: BACK_TO_ORIGINAL_FAILED };
  }
  return { error: null };
}

export async function loadRedoCeilings(
  supabase: SupabaseClient,
): Promise<{ captionUsd: number | null; imageUsd: number | null; rewriteUsd: number | null; photoCaptionUsd: number | null }> {
  const pictureTier = await readPictureTier(supabase);
  let captionUsd: number | null = null;
  let imageUsd: number | null = null;
  let rewriteUsd: number | null = null;
  let photoCaptionUsd: number | null = null;
  try {
    captionUsd = (await getModel(supabase, CAPTION_COST_ROW.assetType, CAPTION_COST_ROW.qualityTier)).maxCostUsd;
  } catch {
    captionUsd = null;
  }
  try {
    imageUsd = (await getModel(supabase, IMAGE_COST_ROW.assetType, pictureTier)).maxCostUsd;
  } catch {
    imageUsd = null;
  }
  try {
    rewriteUsd = (await getModel(supabase, IMAGE_PROMPT_ROW.assetType, IMAGE_PROMPT_ROW.qualityTier)).maxCostUsd;
  } catch {
    rewriteUsd = null;
  }
  try {
    const vision = await getModel(supabase, "text", "standard");
    photoCaptionUsd = photoCaptionCeilingUsd(vision.maxCostUsd, rewriteUsd ?? 0);
  } catch {
    photoCaptionUsd = null;
  }
  return { captionUsd, imageUsd, rewriteUsd, photoCaptionUsd };
}

function shownReferencePhotos(
  original: readonly ReferencePhoto[],
  pictures: readonly PictureRow[],
  choice: PictureChoice = UNSET_PICTURE_CHOICE,
): ReferencePhoto[] {
  if (choice.kind === "original") return [...original];
  if (choice.kind === "picture" && choice.pictureId) {
    const match = pictures.find((picture) => picture.id === choice.pictureId);
    if (match) return [...match.referencePhotos];
  }
  const ordered = [...pictures].sort(
    (left, right) => right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id),
  );
  for (const picture of ordered) {
    if (picture.referencePhotos.length > 0) return picture.referencePhotos;
  }
  return [...original];
}

async function referenceImagesFor(
  supabase: SupabaseClient,
  workspaceId: string,
  photos: readonly ReferencePhoto[],
): Promise<{ images: ReferenceImage[] } | { error: string }> {
  const images: ReferenceImage[] = [];
  for (const photo of photos) {
    if (!photo.path.startsWith(`${workspaceId}/`) || photo.path.includes("..")) return { error: PHOTO_MISSING_MESSAGE };
    const downloaded = await supabase.storage.from(INSPIRATION_BUCKET).download(photo.path);
    if (downloaded.error || !downloaded.data) return { error: PHOTO_MISSING_MESSAGE };
    const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    if (bytes.byteLength < 1 || bytes.byteLength > PHOTO_MAX_BYTES) return { error: PHOTO_MISSING_MESSAGE };
    images.push({ ...photo, base64: Buffer.from(bytes).toString("base64") });
  }
  return { images };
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
  const existing = piecesFrom(rows, captions, located.brief.handles[0]?.id ?? "");
  let saved = existing.some((piece) => piece.handleIds.length > 0 || piece.hasImage);
  const usePhoto = located.brief.pictureSource === "user_photo";
  const chosenPhotos = usePhoto ? [] : referencePhotosFromBrief(located.brief.inspiration.items);
  const photoProblem = usePhoto ? null : postPhotoProblem(chosenPhotos);
  if (photoProblem) return { error: photoProblem, hasDraft: saved };
  const prepared = usePhoto
    ? { images: [] as ReferenceImage[] }
    : await referenceImagesFor(supabase, input.workspaceId, photosForModel(chosenPhotos));
  if ("error" in prepared) return { error: prepared.error, hasDraft: saved };
  const loadedPhoto = usePhoto
    ? await loadUserPhotoBytes(supabase, input.workspaceId, "user_photo", located.brief.userPhoto)
    : null;
  const hasStoredPhoto = existing.some((piece) => piece.hasImage);
  if (loadedPhoto && "error" in loadedPhoto && !hasStoredPhoto) return { error: loadedPhoto.error, hasDraft: saved };
  const stagedSource = loadedPhoto && "photo" in loadedPhoto ? loadedPhoto.photo : null;
  const stagedName = located.brief.userPhoto?.fileName || stagedSource?.fileName || "Photo";
  let result;
  try {
    result = await makePost({
      brief: located.brief,
      workspaceId: input.workspaceId,
      userId: input.userId,
      existing,
      pictureTier: await readPictureTier(supabase),
      referenceImages: prepared.images,
      logoCorners: cornersOf(await slotsForBrief(supabase, located)),
      userPhoto: stagedSource ? { ...stagedSource, fileName: stagedName } : null,
      readStagedPhoto: usePhoto
        ? (variant) =>
            draftPhotoForVision(
              supabase,
              located,
              variant,
              stagedSource ? { bytes: stagedSource.bytes, fileName: stagedName } : null,
            )
        : undefined,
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

function clipField(value: string, max: number): string {
  return Array.from(value).slice(0, max).join("");
}

async function saveCaptionTake(supabase: SupabaseClient, located: Located, draftId: string, caption: MadeCaption): Promise<void> {
  const inserted = await supabase
    .from("post_draft_caption_takes")
    .insert({
      workspace_id: located.workspaceId,
      post_draft_id: draftId,
      handle_id: caption.handleId,
      handle_name: clipField(caption.handleName, 80),
      platform: clipField(caption.platform, 40),
      caption: caption.caption,
      hashtags: caption.hashtags,
      alt_text: caption.altText,
      calls: callsWithPictureMatch(caption.calls, caption.pictureMatch, caption.photoFits),
    })
    .select("id");
  if (inserted.error || !Array.isArray(inserted.data) || inserted.data.length !== 1) throw saveError(inserted.error);
}

async function saveRedoImage(
  supabase: SupabaseClient,
  located: Located,
  draftId: string,
  image: MadeImage,
  alt: SavedAlt,
  carried: PictureDecor,
): Promise<void> {
  const pictureId = crypto.randomUUID();
  const path = draftRedoImagePath(located.workspaceId, draftId, pictureId, image.extension);
  const painted = await paintPicture(supabase, located, image.bytes, image.contentType, carried, true);
  const uploaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(path, image.bytes, {
    contentType: image.contentType,
    upsert: false,
  });
  if (uploaded.error) throw saveError(uploaded.error);
  let finishedPath: string | null = null;
  if (painted.finished) {
    finishedPath = draftRedoFinishedImagePath(located.workspaceId, draftId, pictureId, image.extension);
    const finished = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(
      finishedPath,
      painted.finished,
      finishedImageUpload(image.contentType),
    );
    if (finished.error) finishedPath = null;
  }
  const inserted = await supabase
    .from("post_draft_pictures")
    .insert({
      id: pictureId,
      workspace_id: located.workspaceId,
      post_draft_id: draftId,
      image_path: path,
      image_content_type: image.contentType,
      picture_source: "ai",
      calls: callsWithReferencePhotos(callsPayload(image.calls), image.referencePhotos ?? []),
      alt_text: clipField(alt.text, 500),
      alt_stale: alt.stale,
      text_layers: painted.text,
      photo_adjustments: carried.adjustments ?? identityAdjustments(),
      finished_image_path: finishedPath,
      logo_placements: painted.placements,
      logo_overlay_failed: painted.logoFailed || (painted.placements.length > 0 && !finishedPath),
    })
    .select("id");
  if (inserted.error || !Array.isArray(inserted.data) || inserted.data.length !== 1) {
    await supabase.storage.from(DRAFT_IMAGE_BUCKET).remove([path, ...(finishedPath ? [finishedPath] : [])]);
    throw saveError(inserted.error);
  }
  // The new picture is the one on screen. An older "Use this version" choice would hide it.
  const cleared = await supabase
    .from("post_drafts")
    .update({ chosen_picture_kind: "unset", chosen_picture_id: null })
    .eq("workspace_id", located.workspaceId)
    .eq("id", draftId)
    .select("id");
  if (cleared.error || !Array.isArray(cleared.data) || cleared.data.length !== 1) throw saveError(cleared.error);
}

export async function applyDraftRedo(
  supabase: SupabaseClient,
  input: {
    located: Located;
    draftId: string;
    variant: number;
    piece: "image" | "caption" | "both";
    handleId: string;
    storedHandles: readonly string[];
    hasImage: boolean;
    priorMatch: PictureMatch | null;
    previousAlt?: string;
    pictureTakes?: PictureTakes;
    referenceImages?: readonly ReferenceImage[];
    photo?: GenerateImageInput | null;
    photoFileName?: string;
    photoPath?: string;
    noticeDraftId?: string;
    userId: string;
    pictureTier: PictureTier;
    carried?: PictureDecor;
    generateImpl?: GenerateFn;
  },
): Promise<{ error: string | null; saved: boolean }> {
  const located = input.located;
  const saveDescribed = async (image: MadeImage) => {
    const hint = [...image.calls].reverse().find((call) => call.prompt.trim())?.prompt ?? "";
    const described = await withPictureAlt({
      workspaceId: located.workspaceId,
      userId: input.userId,
      bytes: image.bytes,
      contentType: image.contentType,
      previousAlt: input.previousAlt ?? "",
      hint,
      calls: image.calls,
      generateImpl: input.generateImpl,
    });
    await saveRedoImage(supabase, located, input.draftId, { ...image, calls: described.calls }, described.alt, input.carried ?? { placements: [], text: [] });
  };
  const carried = input.carried ?? { placements: [], text: [] };
  const hasAppText = hasAppDrawnText(carried.text);
  const logoCorners = input.piece === "caption" ? [] : cornersOf(carried.placements.length > 0 ? slotsFromPlacements(carried.placements) : await slotsForBrief(supabase, located));
  if (input.piece === "both") {
    const handle = located.brief.handles.find((item) => item.id === input.handleId);
    if (!handle || !input.storedHandles.includes(input.handleId) || !input.hasImage) {
      return { error: REDO_MISSING_MESSAGE, saved: false };
    }
    const result = await redoCaptionAndImage({
      brief: located.brief,
      workspaceId: located.workspaceId,
      userId: input.userId,
      variant: input.variant,
      handleId: input.handleId,
      priorMatch: input.priorMatch,
      pictureTier: input.pictureTier,
      pictureTakes: input.pictureTakes,
      referenceImages: input.referenceImages,
      logoCorners,
      hasAppText,
      photo: input.photo,
      photoFileName: input.photoFileName,
      photoPath: input.photoPath,
      generateImpl: input.generateImpl,
      onCaption: async (caption) => {
        await saveCaptionTake(supabase, located, input.draftId, caption);
      },
      onImage: saveDescribed,
    });
    if (!result.captionSaved) return { error: result.error, saved: false };
    await writeNotice(supabase, located, result.error ?? "", input.noticeDraftId);
    return { error: result.error, saved: true };
  }

  if (input.piece === "caption") {
    const handle = located.brief.handles.find((item) => item.id === input.handleId);
    if (!handle || !input.storedHandles.includes(input.handleId)) return { error: REDO_MISSING_MESSAGE, saved: false };
    let saved = false;
    const result = await redoCaptionPiece({
      brief: located.brief,
      workspaceId: located.workspaceId,
      userId: input.userId,
      variant: input.variant,
      handleId: input.handleId,
      photo: input.photo,
      photoFileName: input.photoFileName,
      photoPath: input.photoPath,
      generateImpl: input.generateImpl,
      onCaption: async (caption) => {
        await saveCaptionTake(supabase, located, input.draftId, caption);
        saved = true;
      },
    });
    if (!saved) return { error: result.error, saved: false };
    await writeNotice(supabase, located, result.error ?? "", input.noticeDraftId);
    return { error: result.error, saved: true };
  }

  if (!input.hasImage) return { error: REDO_MISSING_MESSAGE, saved: false };
  let saved = false;
  const result = await redoImagePiece({
    brief: located.brief,
    workspaceId: located.workspaceId,
    userId: input.userId,
    variant: input.variant,
    pictureTier: input.pictureTier,
    match: input.priorMatch,
    pictureTakes: input.pictureTakes,
    referenceImages: input.referenceImages,
    logoCorners,
    hasAppText,
    generateImpl: input.generateImpl,
    onImage: async (image) => {
      await saveDescribed(image);
      saved = true;
    },
  });
  if (!saved) return { error: result.error, saved: false };
  await writeNotice(supabase, located, result.error ?? "", input.noticeDraftId);
  return { error: result.error, saved: true };
}

export async function redoDraftById(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    userId: string;
    draftId: string;
    piece: "image" | "caption" | "both";
    handleId: string;
    pictureId?: string;
    generateImpl?: GenerateFn;
  },
): Promise<{ error: string | null; saved: boolean }> {
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, input.workspaceId, input.draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return { error: DRAFT_NOT_FOUND_MESSAGE, saved: false };
  const captions = await captionRows(supabase, pinned.located, [pinned.row.id]);
  const takes = await takeRows(supabase, pinned.located, [pinned.row.id]);
  const pictures = await pictureRows(supabase, pinned.located, [pinned.row.id]);
  const pictureSource = pinned.row.picture_source === "user_photo" ? "user_photo" : shownPictureSource(pinned.row, pictures);
  if (pictureSource === "user_photo" && input.piece === "image") return { error: PHOTO_REDO_STAYS, saved: false };
  const piece = redoBothPiece(pictureSource, input.piece);
  const requireDraftPhoto = pinned.row.picture_source === "user_photo" && piece !== "image";
  const photo = await loadVersionOnePhoto(
    supabase,
    input.workspaceId,
    requireDraftPhoto ? "user_photo" : pictureSource,
    pinned.row.image_path,
  );
  if (requireDraftPhoto && (!photo || "error" in photo)) return { error: DRAFT_PHOTO_MISSING, saved: false };
  if (photo && "error" in photo) return { error: photo.error, saved: false };
  const references =
    piece === "caption"
      ? { images: [] as ReferenceImage[] }
      : await referenceImagesFor(
          supabase,
          input.workspaceId,
          shownReferencePhotos(pinned.row.referencePhotos, pictures, pinned.row.choice),
        );
  if ("error" in references) return { error: references.error, saved: false };
  const carried = decorForRedo(pinned.row, pictures, input.pictureId ?? "");
  if (!carried) return { error: REDO_MISSING_MESSAGE, saved: false };
  return applyDraftRedo(supabase, {
    located: piece === "image" ? pinned.located : withPhotoNote(pinned.located, pinned.row),
    draftId: pinned.row.id,
    variant: pinned.row.variant,
    piece,
    handleId: input.handleId,
    storedHandles: captions.map((caption) => caption.handle_id),
    hasImage: Boolean(pinned.row.image_path),
    priorMatch: shownDrivingMatch(pinned.located.brief, captions, takes, pinned.row.id),
    previousAlt: altForChoice(pictures, pinned.row.choice, firstCaptionAlt(pinned.located.brief, captions, takes, pinned.row.id)),
    pictureTakes: takesForDraft(pinned.row.calls, pictures, pinned.row.id),
    referenceImages: references.images,
    photo: photo && "image" in photo ? photo.image : null,
    photoFileName: pinned.located.brief.userPhoto?.fileName ?? "",
    photoPath: requireDraftPhoto ? pinned.row.image_path ?? "" : "",
    noticeDraftId: pinned.row.id,
    userId: input.userId,
    pictureTier: await readPictureTier(supabase),
    carried,
    generateImpl: input.generateImpl,
  });
}

function decorForRedo(row: DraftRow, pictures: readonly PictureRow[], pictureId: string): PictureDecor | null {
  if (pictureId && pictureId !== ORIGINAL_PICTURE_ID && !pictures.some((picture) => picture.id === pictureId)) return null;
  return decorationsFromDraft(row, pictures, pictureId);
}

export async function redoCurrentPiece(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    userId: string;
    piece: "image" | "caption" | "both";
    variant: number;
    handleId: string;
    pictureId?: string;
    generateImpl?: GenerateFn;
  },
): Promise<{ error: string | null; saved: boolean }> {
  const located = await locate(supabase, input.workspaceId);
  if (!located) throw new PostDraftError(NO_BRIEF_MESSAGE);
  if (!Number.isInteger(input.variant) || input.variant < 1 || input.variant > 5) {
    return { error: REDO_MISSING_MESSAGE, saved: false };
  }
  const rows = await draftRows(supabase, located);
  const row = rows.find((item) => item.variant === input.variant);
  if (!row) return { error: REDO_MISSING_MESSAGE, saved: false };
  const captions = await captionRows(supabase, located, [row.id]);
  const takes = await takeRows(supabase, located, [row.id]);
  const pictures = await pictureRows(supabase, located, [row.id]);
  const pictureSource = row.picture_source === "user_photo" ? "user_photo" : shownPictureSource(row, pictures);
  if (pictureSource === "user_photo" && input.piece === "image") return { error: PHOTO_REDO_STAYS, saved: false };
  const piece = redoBothPiece(pictureSource, input.piece);
  const requireDraftPhoto = row.picture_source === "user_photo" && piece !== "image";
  const photo = await loadVersionOnePhoto(
    supabase,
    input.workspaceId,
    requireDraftPhoto ? "user_photo" : pictureSource,
    row.image_path,
  );
  if (requireDraftPhoto && (!photo || "error" in photo)) return { error: DRAFT_PHOTO_MISSING, saved: false };
  if (photo && "error" in photo) return { error: photo.error, saved: false };
  const references =
    piece === "caption"
      ? { images: [] as ReferenceImage[] }
      : await referenceImagesFor(supabase, input.workspaceId, shownReferencePhotos(row.referencePhotos, pictures, row.choice));
  if ("error" in references) return { error: references.error, saved: false };
  const carried = decorForRedo(row, pictures, input.pictureId ?? "");
  if (!carried) return { error: REDO_MISSING_MESSAGE, saved: false };
  return applyDraftRedo(supabase, {
    located: piece === "image" ? located : withPhotoNote(located, row),
    draftId: row.id,
    variant: row.variant,
    piece,
    handleId: input.handleId,
    storedHandles: captions.map((caption) => caption.handle_id),
    hasImage: Boolean(row.image_path),
    priorMatch: shownDrivingMatch(located.brief, captions, takes, row.id),
    previousAlt: altForChoice(pictures, row.choice, firstCaptionAlt(located.brief, captions, takes, row.id)),
    pictureTakes: takesForDraft(row.calls, pictures, row.id),
    referenceImages: references.images,
    photo: photo && "image" in photo ? photo.image : null,
    photoFileName: located.brief.userPhoto?.fileName ?? "",
    photoPath: requireDraftPhoto ? row.image_path ?? "" : "",
    userId: input.userId,
    pictureTier: await readPictureTier(supabase),
    carried,
    generateImpl: input.generateImpl,
  });
}

function contentTypeOfPath(path: string): MadeImage["contentType"] {
  if (path.endsWith(".webp")) return "image/webp";
  if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
  return "image/png";
}

export async function retryLogoOverlay(
  supabase: SupabaseClient,
  input: { workspaceId: string; draftId: string; pictureId: string },
): Promise<{ error: string | null; saved: boolean }> {
  if (!UUID.test(input.draftId)) return { error: REDO_MISSING_MESSAGE, saved: false };
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, input.workspaceId, input.draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return { error: DRAFT_NOT_FOUND_MESSAGE, saved: false };
  const pictures = await pictureRows(supabase, pinned.located, [pinned.row.id]);
  let later: PictureRow | null = null;
  if (input.pictureId !== ORIGINAL_PICTURE_ID) {
    later = pictures.find((picture) => picture.id === input.pictureId) ?? null;
    if (!later) return { error: REDO_MISSING_MESSAGE, saved: false };
  }
  const cleanPath = later?.image_path ?? pinned.row.image_path;
  if (!cleanPath) return { error: REDO_MISSING_MESSAGE, saved: false };
  const stored = later?.logo_placements ?? pinned.row.logo_placements;
  const slots = stored.length > 0 ? slotsFromPlacements(stored) : await slotsForBrief(supabase, pinned.located);
  if (slots.length === 0) return { error: LOGO_OVERLAY_FAILED, saved: false };
  const downloaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).download(cleanPath);
  if (downloaded.error || !downloaded.data) return { error: PICTURE_CLOSED, saved: false };
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const contentType = contentTypeOfPath(cleanPath);
  const drawn = await drawOnClean(supabase, pinned.located, slots, bytes, contentType);
  const keptText = later?.text_layers ?? pinned.row.text_layers;
  let finishedBytes = drawn.finished;
  let textLayers = keptText;
  if (drawn.finished && hasAppDrawnText(keptText)) {
    const painted = await drawTextOnImage({ base: drawn.finished, contentType, layers: keptText });
    if (!painted.ok) return { error: TEXT_PLACE_FAILED, saved: false };
    finishedBytes = painted.bytes;
    textLayers = painted.layers;
  }
  const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  let finishedPath: string | null = null;
  if (finishedBytes) {
    finishedPath =
      later === null
        ? draftFinishedImagePath(pinned.located.workspaceId, pinned.row.id, extension)
        : draftRedoFinishedImagePath(pinned.located.workspaceId, pinned.row.id, later.id, extension);
    const uploaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(finishedPath, finishedBytes, finishedImageUpload(contentType));
    if (uploaded.error) finishedPath = null;
  }
  const failed = drawn.failed || !finishedPath;
  const patch = {
    finished_image_path: finishedPath,
    logo_placements: drawn.placements,
    logo_overlay_failed: failed,
    text_layers: textLayers,
  };
  const updated =
    later === null
      ? await supabase.from("post_drafts").update(patch).eq("workspace_id", pinned.located.workspaceId).eq("id", pinned.row.id).select("id")
      : await supabase
          .from("post_draft_pictures")
          .update(patch)
          .eq("workspace_id", pinned.located.workspaceId)
          .eq("id", later.id)
          .select("id");
  if (updated.error || !Array.isArray(updated.data) || updated.data.length !== 1) {
    return { error: pictureEditFailure(updated.error), saved: false };
  }
  if (failed) return { error: LOGO_OVERLAY_FAILED, saved: false };
  return { error: null, saved: true };
}

// Moves logos that are already on one picture version. Draws them again on
// that version's clean file. Does not call a model, reserve spend, or change
// any other version.
export async function saveLogoPlacements(
  supabase: SupabaseClient,
  input: { workspaceId: string; draftId: string; pictureId: string; edits: unknown },
): Promise<{ error: string | null; saved: boolean }> {
  const parsed = parsePlacementEdits(input.edits);
  if (!parsed.ok) return { error: LOGO_PLACE_INVALID, saved: false };
  if (!UUID.test(input.draftId)) return { error: REDO_MISSING_MESSAGE, saved: false };
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, input.workspaceId, input.draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return { error: DRAFT_NOT_FOUND_MESSAGE, saved: false };
  const pictures = await pictureRows(supabase, pinned.located, [pinned.row.id]);
  let later: PictureRow | null = null;
  if (input.pictureId !== ORIGINAL_PICTURE_ID) {
    later = pictures.find((picture) => picture.id === input.pictureId) ?? null;
    if (!later) return { error: REDO_MISSING_MESSAGE, saved: false };
  }
  const stored = later?.logo_placements ?? pinned.row.logo_placements;
  const matched = matchPlacementEdits(stored, parsed.edits);
  if (!matched.ok) return { error: LOGO_PLACE_INVALID, saved: false };
  const cleanPath = later?.image_path ?? pinned.row.image_path;
  if (!cleanPath) return { error: REDO_MISSING_MESSAGE, saved: false };
  const slots = slotsFromPlacements(stored);
  const sources = await loadOverlaySources(supabase, pinned.located.workspaceId, pinned.located.brief, slots);
  if (!sources || sources.length !== matched.pairs.length) return { error: LOGO_PLACE_FAILED, saved: false };
  const items = [];
  for (let index = 0; index < matched.pairs.length; index += 1) {
    const pair = matched.pairs[index];
    const source = sources[index];
    if (!pair || !source) return { error: LOGO_PLACE_FAILED, saved: false };
    const same =
      source.corner === pair.placement.corner &&
      source.source === pair.placement.source &&
      (pair.placement.source === "library" ? source.logoId === pair.placement.logoId : source.photoId === pair.placement.photoId);
    if (!same || source.versions.length === 0) return { error: LOGO_PLACE_FAILED, saved: false };
    items.push({
      placement: pair.placement,
      versions: source.versions,
      x: pair.edit.x,
      y: pair.edit.y,
      width: pair.edit.width,
    });
  }
  const downloaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).download(cleanPath);
  if (downloaded.error || !downloaded.data) return { error: PICTURE_CLOSED, saved: false };
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const contentType = contentTypeOfPath(cleanPath);
  const drawn = await replacePlacedLogos({ clean: bytes, contentType, items });
  if (!drawn.ok || !drawn.separateFile) return { error: LOGO_PLACE_FAILED, saved: false };
  const keptText = later?.text_layers ?? pinned.row.text_layers;
  let finishedBytes: Uint8Array = drawn.finished;
  let textLayers = keptText;
  if (hasAppDrawnText(keptText)) {
    const painted = await drawTextOnImage({ base: drawn.finished, contentType, layers: keptText });
    if (!painted.ok) return { error: TEXT_PLACE_FAILED, saved: false };
    finishedBytes = painted.bytes;
    textLayers = painted.layers;
  }
  const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  const finishedPath =
    later === null
      ? draftFinishedImagePath(pinned.located.workspaceId, pinned.row.id, extension)
      : draftRedoFinishedImagePath(pinned.located.workspaceId, pinned.row.id, later.id, extension);
  const uploaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(finishedPath, finishedBytes, finishedImageUpload(contentType));
  if (uploaded.error) return { error: LOGO_PLACE_FAILED, saved: false };
  const patch = {
    finished_image_path: finishedPath,
    logo_placements: drawn.placements,
    logo_overlay_failed: false,
    text_layers: textLayers,
  };
  const updated =
    later === null
      ? await supabase.from("post_drafts").update(patch).eq("workspace_id", pinned.located.workspaceId).eq("id", pinned.row.id).select("id")
      : await supabase
          .from("post_draft_pictures")
          .update(patch)
          .eq("workspace_id", pinned.located.workspaceId)
          .eq("post_draft_id", pinned.row.id)
          .eq("id", later.id)
          .select("id");
  if (updated.error || !Array.isArray(updated.data) || updated.data.length !== 1) {
    return { error: pictureEditFailure(updated.error), saved: false };
  }
  return { error: null, saved: true };
}

// Draws text onto the clean picture, with any logos already on that version.
// Does not call a model and does not reserve monthly spend.
export async function saveTextLayers(
  supabase: SupabaseClient,
  input: { workspaceId: string; draftId: string; pictureId: string; layers: unknown },
): Promise<{ error: string | null; saved: boolean }> {
  const parsed = parseTextLayers(input.layers);
  if (!parsed.ok) return { error: TEXT_PLACE_INVALID, saved: false };
  if (!UUID.test(input.draftId)) return { error: REDO_MISSING_MESSAGE, saved: false };
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, input.workspaceId, input.draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return { error: DRAFT_NOT_FOUND_MESSAGE, saved: false };
  const pictures = await pictureRows(supabase, pinned.located, [pinned.row.id]);
  let later: PictureRow | null = null;
  if (input.pictureId !== ORIGINAL_PICTURE_ID) {
    later = pictures.find((picture) => picture.id === input.pictureId) ?? null;
    if (!later) return { error: REDO_MISSING_MESSAGE, saved: false };
  }
  const cleanPath = later?.image_path ?? pinned.row.image_path;
  if (!cleanPath) return { error: REDO_MISSING_MESSAGE, saved: false };
  const stored = later?.logo_placements ?? pinned.row.logo_placements;
  const downloaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).download(cleanPath);
  if (downloaded.error || !downloaded.data) return { error: PICTURE_CLOSED, saved: false };
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const contentType = contentTypeOfPath(cleanPath);
  const painted = await paintPicture(
    supabase,
    pinned.located,
    bytes,
    contentType,
    { placements: stored, text: parsed.layers },
    false,
  );
  const needsFile = hasAppDrawnText(parsed.layers) || stored.length > 0;
  if (needsFile && (painted.logoFailed || painted.textFailed || !painted.finished)) return { error: TEXT_PLACE_FAILED, saved: false };
  const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  let finishedPath: string | null = null;
  if (painted.finished) {
    finishedPath =
      later === null
        ? draftFinishedImagePath(pinned.located.workspaceId, pinned.row.id, extension)
        : draftRedoFinishedImagePath(pinned.located.workspaceId, pinned.row.id, later.id, extension);
    const uploaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(finishedPath, painted.finished, finishedImageUpload(contentType));
    if (uploaded.error) return { error: TEXT_PLACE_FAILED, saved: false };
  }
  const patch = {
    finished_image_path: finishedPath,
    logo_placements: painted.placements,
    logo_overlay_failed: painted.logoFailed,
    text_layers: painted.text,
  };
  const updated =
    later === null
      ? await supabase.from("post_drafts").update(patch).eq("workspace_id", pinned.located.workspaceId).eq("id", pinned.row.id).select("id")
      : await supabase
          .from("post_draft_pictures")
          .update(patch)
          .eq("workspace_id", pinned.located.workspaceId)
          .eq("post_draft_id", pinned.row.id)
          .eq("id", later.id)
          .select("id");
  if (updated.error || !Array.isArray(updated.data) || updated.data.length !== 1) {
    return { error: pictureEditFailure(updated.error), saved: false };
  }
  return { error: null, saved: true };
}

async function downloadCapped(supabase: SupabaseClient, bucket: string, path: string, maxBytes: number): Promise<Uint8Array | null> {
  const downloaded = await supabase.storage.from(bucket).download(path);
  if (downloaded.error || !downloaded.data) return null;
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  if (bytes.byteLength < 1 || bytes.byteLength > maxBytes) return null;
  return bytes;
}

// Renders the clean JPEG from the untouched original plus the settings, then
// draws the existing text and logos on top. Does not call a model, does not
// rewrite the caption, and does not upload the original.
export async function savePhotoAdjustments(
  supabase: SupabaseClient,
  input: { workspaceId: string; draftId: string; pictureId: string; adjustments: unknown },
): Promise<{ error: string | null; saved: boolean }> {
  const parsed = parsePhotoAdjustments(input.adjustments);
  if (!parsed.ok) return { error: ADJUST_INVALID, saved: false };
  if (!UUID.test(input.draftId)) return { error: REDO_MISSING_MESSAGE, saved: false };
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, input.workspaceId, input.draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return { error: DRAFT_NOT_FOUND_MESSAGE, saved: false };
  const pictures = await pictureRows(supabase, pinned.located, [pinned.row.id]);
  let later: PictureRow | null = null;
  if (input.pictureId !== ORIGINAL_PICTURE_ID) {
    later = pictures.find((picture) => picture.id === input.pictureId) ?? null;
    if (!later) return { error: REDO_MISSING_MESSAGE, saved: false };
  }
  const source = later?.picture_source ?? pinned.row.picture_source;
  if (source !== "user_photo") return { error: ADJUST_PHOTO_ONLY, saved: false };
  const cleanPath = later?.image_path ?? pinned.row.image_path;
  if (!cleanPath || !cleanPath.endsWith(".jpg")) return { error: ADJUST_FAILED, saved: false };
  const originalBucket = later?.original_bucket ?? pinned.row.original_bucket;
  const originalPath = later?.original_image_path ?? pinned.row.original_image_path;
  if (!originalBucket || !originalPath || !pathInWorkspace(pinned.located.workspaceId, originalPath)) {
    return { error: ADJUST_FAILED, saved: false };
  }
  const original = await downloadCapped(supabase, originalBucket, originalPath, ORIGINAL_MAX_BYTES);
  let rendered = original ? await renderAdjustedPhoto(original, parsed.adjustments) : { ok: false as const };
  if (!rendered.ok) {
    const shrunkPath = pinned.located.brief.userPhoto?.shrunkPath ?? "";
    const shrunk =
      pathInWorkspace(pinned.located.workspaceId, shrunkPath)
        ? await downloadCapped(supabase, INSPIRATION_BUCKET, shrunkPath, PHOTO_MAX_BYTES)
        : null;
    rendered = shrunk ? await renderAdjustedPhoto(shrunk, parsed.adjustments) : { ok: false };
  }
  if (!rendered.ok) return { error: ADJUST_FAILED, saved: false };
  const stored = later?.logo_placements ?? pinned.row.logo_placements;
  const keptText = later?.text_layers ?? pinned.row.text_layers;
  const painted = await paintPicture(
    supabase,
    pinned.located,
    rendered.bytes,
    "image/jpeg",
    { placements: stored, text: keptText },
    false,
  );
  const needsFile = hasAppDrawnText(keptText) || stored.length > 0;
  if (needsFile && (painted.logoFailed || painted.textFailed || !painted.finished)) return { error: ADJUST_FAILED, saved: false };
  const finishedPath = painted.finished
    ? later === null
      ? draftFinishedImagePath(pinned.located.workspaceId, pinned.row.id, "jpg")
      : draftRedoFinishedImagePath(pinned.located.workspaceId, pinned.row.id, later.id, "jpg")
    : null;
  const writes = adjustmentWrites({ cleanPath, finishedPath });
  if (writes.some((write) => write.bucket !== DRAFT_IMAGE_BUCKET || write.path === originalPath)) {
    return { error: ADJUST_FAILED, saved: false };
  }
  const cleanUpload = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(cleanPath, rendered.bytes, {
    contentType: "image/jpeg",
    upsert: true,
    cacheControl: "0",
  });
  if (cleanUpload.error) return { error: ADJUST_FAILED, saved: false };
  if (finishedPath && painted.finished) {
    const finishedUpload = await supabase.storage.from(DRAFT_IMAGE_BUCKET).upload(
      finishedPath,
      painted.finished,
      finishedImageUpload("image/jpeg"),
    );
    if (finishedUpload.error) return { error: ADJUST_FAILED, saved: false };
  }
  const patch = {
    photo_adjustments: parsed.adjustments,
    finished_image_path: finishedPath,
    logo_placements: painted.placements,
    logo_overlay_failed: painted.logoFailed,
    text_layers: painted.text,
  };
  const updated =
    later === null
      ? await supabase.from("post_drafts").update(patch).eq("workspace_id", pinned.located.workspaceId).eq("id", pinned.row.id).select("id")
      : await supabase
          .from("post_draft_pictures")
          .update(patch)
          .eq("workspace_id", pinned.located.workspaceId)
          .eq("post_draft_id", pinned.row.id)
          .eq("id", later.id)
          .select("id");
  if (updated.error || !Array.isArray(updated.data) || updated.data.length !== 1) {
    return { error: pictureEditFailure(updated.error), saved: false };
  }
  return { error: null, saved: true };
}

export async function rewritePictureAlt(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    userId: string;
    draftId: string;
    pictureId: string;
    generateImpl?: GenerateFn;
  },
): Promise<{ error: string | null; saved: boolean }> {
  if (!UUID.test(input.draftId) || !UUID.test(input.pictureId)) return { error: REDO_MISSING_MESSAGE, saved: false };
  let pinned: PinnedDraft | null;
  try {
    pinned = await readPinnedDraft(supabase, input.workspaceId, input.draftId);
  } catch (error) {
    if (missingDraftStore(error)) throw new PostDraftError(POST_MIGRATION_MESSAGE);
    throw error;
  }
  if (!pinned) return { error: DRAFT_NOT_FOUND_MESSAGE, saved: false };
  const pictures = await pictureRows(supabase, pinned.located, [pinned.row.id]);
  const picture = pictures.find((item) => item.id === input.pictureId);
  if (!picture) return { error: REDO_MISSING_MESSAGE, saved: false };
  const downloaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).download(picture.image_path);
  if (downloaded.error || !downloaded.data) return { error: PICTURE_CLOSED, saved: false };
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const hint = [...picture.calls].reverse().find((call) => call.prompt.trim())?.prompt ?? "";
  const described = await withPictureAlt({
    workspaceId: pinned.located.workspaceId,
    userId: input.userId,
    bytes,
    contentType: "",
    previousAlt: picture.alt_text,
    hint,
    calls: picture.calls,
    generateImpl: input.generateImpl,
  });
  if (described.warning) return { error: described.warning, saved: false };
  const updated = await supabase
    .from("post_draft_pictures")
    .update({
      alt_text: clipField(described.alt.text, 500),
      alt_stale: described.alt.stale,
      calls: callsWithReferencePhotos(described.calls, picture.referencePhotos),
    })
    .eq("workspace_id", pinned.located.workspaceId)
    .eq("id", picture.id)
    .select("id");
  if (updated.error || !Array.isArray(updated.data) || updated.data.length !== 1) {
    return { error: pictureEditFailure(updated.error), saved: false };
  }
  if (described.alt.stale) return { error: ALT_RETRY_FAILED, saved: false };
  return { error: null, saved: true };
}

export function draftLoadMessage(error: unknown): string {
  return makeErrorMessage(error) || POST_LOAD_MESSAGE;
}
