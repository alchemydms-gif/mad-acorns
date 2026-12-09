// Runs the owner picture-editing test. One generate() call per edit-capable model.
// Pictures are not saved and are not posted. The generation log still records each call.

import type { SupabaseClient } from "@supabase/supabase-js";
import { GatewayError, generate, type GenerateImageInput, type GenerateResult } from "@/lib/ai/gateway";
import {
  IMAGE_EDIT_MODELS,
  editCallCeilingMicros,
  editModelFor,
  editModelLabel,
  editSwitchNote,
  modelCanEdit,
} from "@/lib/ai/image-edit";
import { ModelConfigError, getModel } from "@/lib/ai/models";
import { DRAFT_IMAGE_BUCKET, DRAFT_URL_SECONDS, isDraftImageUrl } from "@/lib/draft-image";
import type { LogoCorner } from "@/lib/logo-copy";
import { withClearCorners } from "@/lib/logo-overlay";
import { hasAppDrawnText, readTextLayers, withNoLettering } from "@/lib/picture-text";
import { chosenLaterRow, pictureChoiceFromRow } from "@/lib/chosen-picture";
import { cornersOf, displayImagePath, parseStoredPlacements } from "@/lib/picture-logos";
import { formatUsdExact, historyTimeLabel } from "@/lib/history-view";
import {
  EDIT_PICTURE_MAX_BYTES,
  TEST_EDITS_DENIED,
  type EditQuote,
  type TestEditSource,
  type TestEditTile,
  editFixtureEnabled,
  editPrompt,
  fixtureTiles,
  mediaTypeForPicture,
  noteProblem,
  parseSourceId,
  durationLabel,
} from "@/lib/test-edits-view";

export type { EditQuote, TestEditSource, TestEditTile };

const PICTURE_CLOSED = "Couldn't open that picture.";
const PICTURE_TYPE = "Use a PNG, JPEG, or WebP picture.";
const PICTURE_SIZE = "That picture must be 4 MB or smaller.";
const PICTURE_MISSING = "Choose a picture first.";

function asUuid(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function signedPreview(supabase: SupabaseClient, path: string): Promise<string> {
  const signed = await supabase.storage.from(DRAFT_IMAGE_BUCKET).createSignedUrl(path, DRAFT_URL_SECONDS);
  const url = signed.data?.signedUrl ?? "";
  if (signed.error || !isDraftImageUrl(url)) return "";
  return url;
}

export async function listTestEditSources(supabase: SupabaseClient, workspaceId: string): Promise<TestEditSource[]> {
  const drafts = await supabase
    .from("post_drafts")
    .select("id, workspace_id, created_at, image_path, finished_image_path, chosen_picture_kind, chosen_picture_id")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(12);
  if (drafts.error || !Array.isArray(drafts.data)) return [];
  const ids = drafts.data.map((row) => asUuid(row.id)).filter(Boolean);
  const pictures = ids.length
    ? await supabase
        .from("post_draft_pictures")
        .select("id, post_draft_id, workspace_id, image_path, finished_image_path, created_at")
        .eq("workspace_id", workspaceId)
        .in("post_draft_id", ids)
    : { data: [], error: null };
  if (pictures.error || !Array.isArray(pictures.data)) return [];

  const sources: TestEditSource[] = [];
  for (const draft of drafts.data) {
    if (asUuid(draft.workspace_id) !== workspaceId) continue;
    const draftId = asUuid(draft.id);
    if (!draftId) continue;
    const takes = pictures.data.filter(
      (row) => asUuid(row.post_draft_id) === draftId && asUuid(row.workspace_id) === workspaceId,
    );
    const choice = pictureChoiceFromRow(draft.chosen_picture_kind, draft.chosen_picture_id);
    const newest = chosenLaterRow(
      takes.flatMap((row) => {
        const id = asUuid(row.id);
        if (!id) return [];
        return [{ id, createdAt: String(row.created_at ?? ""), row }];
      }),
      choice,
    )?.row;
    const path =
      displayImagePath(
        typeof newest?.image_path === "string" ? newest.image_path : typeof draft.image_path === "string" ? draft.image_path : "",
        typeof newest?.finished_image_path === "string"
          ? newest.finished_image_path
          : typeof draft.finished_image_path === "string"
            ? draft.finished_image_path
            : null,
      ) ?? "";
    if (!path) continue;
    const previewUrl = await signedPreview(supabase, path);
    if (!previewUrl) continue;
    const id = newest ? `picture:${asUuid(newest.id)}` : `draft:${draftId}`;
    if (!parseSourceId(id)) continue;
    const when = historyTimeLabel(typeof draft.created_at === "string" ? draft.created_at : "");
    sources.push({ id, label: `History · ${when}`, previewUrl });
  }
  return sources;
}

export async function loadTestEditPicture(
  supabase: SupabaseClient,
  workspaceId: string,
  sourceId: string,
): Promise<{ image: GenerateImageInput; logoCorners: LogoCorner[]; hasAppText: boolean } | { error: string }> {
  const parsed = parseSourceId(sourceId);
  if (!parsed) return { error: PICTURE_CLOSED };
  const table = parsed.kind === "draft" ? "post_drafts" : "post_draft_pictures";
  const row = await supabase.from(table).select("id, workspace_id, image_path, logo_placements, text_layers").eq("id", parsed.id).maybeSingle();
  if (row.error || !row.data) return { error: PICTURE_CLOSED };
  if (asUuid(row.data.workspace_id) !== workspaceId) return { error: PICTURE_CLOSED };
  const path = typeof row.data.image_path === "string" ? row.data.image_path : "";
  if (!path) return { error: PICTURE_CLOSED };
  const downloaded = await supabase.storage.from(DRAFT_IMAGE_BUCKET).download(path);
  if (downloaded.error || !downloaded.data) return { error: PICTURE_CLOSED };
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const loaded = imageFromBytes(bytes, "");
  if ("error" in loaded) return loaded;
  return {
    ...loaded,
    logoCorners: cornersOf(parseStoredPlacements(row.data.logo_placements)),
    hasAppText: hasAppDrawnText(readTextLayers(row.data.text_layers)),
  };
}

export function imageFromBytes(bytes: Uint8Array, hinted: string): { image: GenerateImageInput } | { error: string } {
  if (bytes.byteLength < 1) return { error: PICTURE_MISSING };
  if (bytes.byteLength > EDIT_PICTURE_MAX_BYTES) return { error: PICTURE_SIZE };
  const mediaType = mediaTypeForPicture(bytes, hinted);
  if (!mediaType) return { error: PICTURE_TYPE };
  return { image: { mediaType, base64: Buffer.from(bytes).toString("base64") } };
}

export async function loadEditQuotes(supabase: SupabaseClient): Promise<{ quotes: EditQuote[]; error: string }> {
  const quotes: EditQuote[] = [];
  for (const modelId of IMAGE_EDIT_MODELS) {
    const choice = editModelFor(modelId);
    try {
      const row = await getModel(supabase, "image", choice.qualityTier);
      const called = modelCanEdit(row.modelId) ? row : await getModel(supabase, "image", editModelFor(row.modelId).qualityTier);
      const ceiling = editCallCeilingMicros(Math.round(called.maxCostUsd * 1_000_000), called.modelId, 1);
      quotes.push({
        modelId: called.modelId,
        label: editModelLabel(called.modelId),
        maxUsd: ceiling / 1_000_000,
      });
    } catch (error) {
      const message = error instanceof ModelConfigError ? error.message : "The picture prices could not be loaded.";
      return { quotes: [], error: message };
    }
  }
  return { quotes, error: "" };
}

export function quoteLine(quote: EditQuote): string {
  return `${quote.label} up to ${formatUsdExact(quote.maxUsd)}`;
}

function tileFrom(result: GenerateResult, durationMs: number): TestEditTile {
  const imageSrc = (result.images ?? []).find((src) => src.startsWith("data:image/") || /^https?:\/\//i.test(src)) ?? "";
  const calledModelId = result.modelId;
  const switched = result.editSwitched === true && Boolean(result.editSwitchedFromModelId);
  const fellBack = Boolean(result.fallbackFromModelId) && result.fallbackFromModelId !== calledModelId;
  return {
    modelId: calledModelId,
    label: editModelLabel(calledModelId),
    switched: switched || fellBack,
    switchNote:
      switched && result.editSwitchedFromModelId
        ? editSwitchNote(calledModelId, result.editSwitchedFromModelId)
        : fellBack && result.fallbackFromModelId
          ? editSwitchNote(calledModelId, result.fallbackFromModelId)
          : "",
    costLabel: formatUsdExact(result.costUsd),
    durationLabel: durationLabel(durationMs),
    imageSrc,
    error: imageSrc ? "" : result.reply || "The model did not return a picture.",
    refused: !imageSrc,
  };
}

function errorTile(modelId: string, message: string, durationMs: number): TestEditTile {
  return {
    modelId,
    label: editModelLabel(modelId),
    switched: false,
    switchNote: "",
    costLabel: "",
    durationLabel: durationLabel(durationMs),
    imageSrc: "",
    error: message,
    refused: true,
  };
}

export async function runTestEdits(input: {
  isAdmin: boolean;
  workspaceId: string;
  userId: string;
  note: string;
  image: GenerateImageInput;
  logoCorners?: readonly LogoCorner[];
  hasAppText?: boolean;
  generateImpl?: typeof generate;
  fixture?: boolean;
}): Promise<{ error: string; tiles: TestEditTile[] }> {
  if (!input.isAdmin) return { error: TEST_EDITS_DENIED, tiles: [] };
  const problem = noteProblem(input.note);
  if (problem) return { error: problem, tiles: [] };
  if (input.fixture) return { error: "", tiles: fixtureTiles() };
  const prompt = withNoLettering(withClearCorners(editPrompt(input.note), input.logoCorners ?? []), input.hasAppText === true);
  const generateImpl = input.generateImpl ?? generate;
  const tiles: TestEditTile[] = [];
  for (const modelId of IMAGE_EDIT_MODELS) {
    const choice = editModelFor(modelId);
    const started = Date.now();
    try {
      const result = await generateImpl({
        workspaceId: input.workspaceId,
        userId: input.userId,
        assetType: "image",
        qualityTier: choice.qualityTier,
        prompt,
        images: [input.image],
        retryImageFallback: false,
      });
      tiles.push(tileFrom(result, Date.now() - started));
    } catch (error) {
      const message =
        error instanceof GatewayError || error instanceof ModelConfigError ? error.message : "This edit did not run.";
      tiles.push(errorTile(modelId, message, Date.now() - started));
    }
  }
  return { error: "", tiles };
}

export function editsUseFixture(): boolean {
  return editFixtureEnabled(process.env.NODE_ENV, process.env.MAD_ACORNS_EDIT_FIXTURE);
}
