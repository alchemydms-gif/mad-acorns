"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient as createServiceClient, type SupabaseClient } from "@supabase/supabase-js";
import { GatewayError, SpendCapError } from "@/lib/ai/gateway";
import { choosePictureVersion } from "@/lib/chosen-picture";
import { IMAGE_PROMPT_MAX } from "@/lib/brief-schema";
import type { GenerateRequest, GenerateResult } from "@/lib/ai/gateway";
import { BriefFlowError, applyShapeIntent, briefErrorMessage, saveBriefEdit, savePhotoStartBrief, savePictureChoice } from "@/lib/brief-shape";
import { SAVE_MESSAGE, type ShapeActionResult } from "@/lib/brief-view";
import {
  editCurrentPicture,
  editDraftById,
  keepPhotoIdea,
  makeCurrentPost,
  makeErrorMessage,
  redoCurrentPiece,
  redoDraftById,
  writeCaptionFromPhoto,
  retryLogoOverlay,
  restoreOriginalPhoto,
  rewritePictureAlt,
  saveLogoPlacements,
  savePhotoAdjustments,
  saveTextLayers,
} from "@/lib/post-drafts";
import type { PictureEditMode } from "@/lib/picture-edit";
import { ALT_RETRY_FAILED, DRAFT_NOT_FOUND_MESSAGE, REDO_MISSING_MESSAGE } from "@/lib/post-view";
import { beginPhotoStartInput, openPostInput, signedInspirationUrl } from "@/lib/post-inputs";
import { createClient } from "@/lib/supabase/server";
import { howtoPictureDataUrl } from "@/lib/howto-picture";
import { CHOOSE_PHOTO_MESSAGE, PHOTO_SAVE_MESSAGE, parseUserPhotoChoice, type UserPhotoChoice } from "@/lib/user-photo";
import { referenceChoiceForWorkspace, storeUploadedUserPhoto } from "@/lib/user-photo-store";
import { parseWorkspaceId } from "@/lib/workspace-choice";
import { listMyWorkspaces } from "@/lib/workspaces";

const FIXTURE_COOKIE = "mad_acorns_shape_fixture";
const POST_FIXTURE_COOKIE = "mad_acorns_post_fixture";
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const CANNED = JSON.stringify({
  tones: ["Calm"],
  postType: "Carousel",
  look: "Illustration",
  goal: "Share know-how",
  takeaway: "Model takeaway that should lose.",
  mustInclude: "Habaneros from the garden.",
  callToAction: "Ask a question",
  timing: "this weekend",
  angle: "A homemade gift feels personal, and hot sauce is funny.",
  keyMessage: "Homemade hot sauce beats a store gift.",
  visualConcept: "A jar of red sauce on a wooden table in kitchen light.",
  imagePrompt: "A glass jar of red sauce on a wooden table, window light, phone snapshot, no words on the picture.",
});

const IMAGE_FIXTURE = "A close photo of a labeled jar of hot sauce, warm window light, no words on the picture.";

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

function fixtureFailure(mode: FixtureMode) {
  if (mode === "cap") throw new SpendCapError("This call could cost up to $0.15 and $0.00 is left this month.");
  if (mode === "moderation") throw new GatewayError("The model declined this prompt.", 422);
  if (mode === "provider") throw new GatewayError("The provider returned an error.", 502);
  return mode === "bad";
}

function carriedDirection(prompt: string): string {
  const mark = "Picture direction already chosen: ";
  const start = prompt.lastIndexOf(mark);
  if (start < 0) return "";
  return prompt.slice(start + mark.length).split("\n")[0]?.trim() ?? "";
}

function cannedBrief(prompt: string): string {
  const direction = carriedDirection(prompt);
  if (!direction) return CANNED;
  const parsed = JSON.parse(CANNED) as { imagePrompt?: string };
  const imagePrompt = Array.from(`${parsed.imagePrompt ?? ""} ${direction}`).slice(0, IMAGE_PROMPT_MAX).join("");
  return JSON.stringify({ ...parsed, imagePrompt });
}

function fixtureGenerate(mode: FixtureMode) {
  if (mode === "off") return undefined;
  return async (request: GenerateRequest) => {
    const bad = fixtureFailure(mode);
    return { ...fixtureReply(), reply: bad ? "nope" : cannedBrief(request.prompt) };
  };
}

type PostFixtureMode = "off" | "ok" | "cap" | "provider" | "bad" | "redo" | "edit-refuse" | "alt-fail" | "mismatch";

function postFixtureMode(cookie: string | undefined): PostFixtureMode {
  if (process.env.MAD_ACORNS_POST_FIXTURE !== "1" || process.env.NODE_ENV === "production") return "off";
  if (
    cookie === "cap" ||
    cookie === "provider" ||
    cookie === "bad" ||
    cookie === "redo" ||
    cookie === "edit-refuse" ||
    cookie === "alt-fail" ||
    cookie === "mismatch"
  ) {
    return cookie;
  }
  return "ok";
}

let fixtureSerial = 0;

function postFixtureReply(request: GenerateRequest, reply: string, images?: string[]): GenerateResult {
  fixtureSerial += 1;
  const image = request.assetType === "image";
  return {
    generationId: crypto.randomUUID(),
    modelId: image ? "openai/gpt-image-2.6-sunburst" : "anthropic/claude-opus-5.5",
    reply,
    inputTokens: 12,
    outputTokens: 40,
    imageCount: images ? 1 : null,
    costUsd: image ? 0.04 : 0.02,
    providerGenerationId: `gen-${image ? "img" : "txt"}${fixtureSerial}fixturecheck`,
    costIsActual: true,
    ceilingUsd: image ? 0.15 : 0.1824,
    calledAt: new Date().toISOString(),
    ...(images ? { images } : {}),
  };
}

// The generation log accepts inserts only from the service role. The stand-in
// writes one row so History's cost matches this month's meter. Production never
// takes this path: the fixture is off unless the test flag is set.
async function writeFixtureGeneration(row: {
  id: string;
  workspace_id: string;
  user_id: string;
  model_id: string;
  prompt: string;
  input_tokens: number | null;
  output_tokens: number | null;
  image_count: number | null;
  cost_usd: number;
  provider_generation_id: string | null;
  ceiling_usd: number;
  cost_is_actual: boolean;
}): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("The stand-in could not write the generation log.");
  const admin = createServiceClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  let inserted = await admin.from("generations").insert(row);
  if (inserted.error && /provider_generation_id|ceiling_usd|cost_is_actual/i.test(inserted.error.message)) {
    const { provider_generation_id, ceiling_usd, cost_is_actual, ...older } = row;
    void provider_generation_id;
    void ceiling_usd;
    void cost_is_actual;
    inserted = await admin.from("generations").insert(older);
  }
  if (inserted.error) throw new Error("The stand-in could not write the generation log.");
}

function loggedPrompt(request: GenerateRequest): string {
  const image = request.images?.[0]?.base64 ?? "";
  if (!image) return request.prompt;
  const digest = createHash("sha256").update(image).digest("hex").slice(0, 16);
  return `${request.prompt}\nAttached image: ${digest}`;
}

function postFixtureGenerate(
  mode: PostFixtureMode,
  workspaceId: string,
  userId: string,
): ((request: GenerateRequest) => Promise<GenerateResult>) | undefined {
  if (mode === "off") return undefined;
  return async (request) => {
    if (mode === "cap") throw new SpendCapError("This call could cost up to $0.18 and $0.00 is left this month.");
    if (mode === "provider") throw new GatewayError("The provider returned an error.", 502);
    if (request.assetType === "image" && request.images && request.images.length > 0) {
      if (mode === "edit-refuse" && request.qualityTier === "draft") {
        throw new GatewayError("FLUX declined this edit.", 422);
      }
    }
    if (request.assetType === "text" && request.images && request.images.length > 0) {
      const altRead = request.prompt.startsWith("Look at the attached picture.");
      if (!altRead && request.qualityTier === "standard") {
        const seen = postFixtureReply(request, photoCaptionReply(mode, request.prompt));
        seen.modelId = "anthropic/claude-sonnet-5.5";
        seen.costUsd = 0.021;
        seen.ceilingUsd = 0.0456;
        seen.imageCount = null;
        await writeFixtureGeneration({
          id: seen.generationId,
          workspace_id: workspaceId,
          user_id: userId,
          model_id: seen.modelId,
          prompt: loggedPrompt(request),
          input_tokens: seen.inputTokens,
          output_tokens: seen.outputTokens,
          image_count: seen.imageCount,
          cost_usd: seen.costUsd,
          provider_generation_id: seen.providerGenerationId ?? null,
          ceiling_usd: seen.ceilingUsd ?? 0,
          cost_is_actual: seen.costIsActual === true,
        });
        return seen;
      }
      if (mode === "alt-fail") throw new GatewayError("The alt text didn't come back.", 502);
      const described = postFixtureReply(request, fixtureAlt(request.prompt));
      described.modelId = "anthropic/claude-haiku-5.5";
      described.costUsd = 0.001;
      described.ceilingUsd = 0.00114;
      described.imageCount = null;
      await writeFixtureGeneration({
        id: described.generationId,
        workspace_id: workspaceId,
        user_id: userId,
        model_id: described.modelId,
        prompt: loggedPrompt(request),
        input_tokens: described.inputTokens,
        output_tokens: described.outputTokens,
        image_count: described.imageCount,
        cost_usd: described.costUsd,
        provider_generation_id: described.providerGenerationId ?? null,
        ceiling_usd: described.ceilingUsd ?? 0,
        cost_is_actual: described.costIsActual === true,
      });
      return described;
    }
    const result =
      request.assetType === "image"
        ? postFixtureReply(request, "Image ready.", [howtoPictureDataUrl() ?? TINY_PNG])
        : request.qualityTier === "draft"
          ? postFixtureReply(request, JSON.stringify({ imagePrompt: fixturePictureTake(request.prompt) }))
          : mode === "bad"
            ? postFixtureReply(request, "{")
            : mode === "redo"
              ? postFixtureReply(
                  request,
                  JSON.stringify({
                    caption: "A second take, still about the hot sauce.",
                    hashtags: ["#secondtake"],
                    altText: "The same jar, seen again.",
                    onImageText: "Forge",
                    subject: "a jar of hot sauce",
                  }),
                )
              : postFixtureReply(
                  request,
                  JSON.stringify({
                    caption: "Wear gloves when you bottle the hot sauce.",
                    hashtags: ["#hotsauce"],
                    altText: "A jar of red sauce on a wooden table.",
                    onImageText: "",
                    subject: "a glass jar of red sauce",
                  }),
                );
    if (request.assetType === "image" && request.images && request.images.length > 0) {
      result.modelId =
        request.qualityTier === "best" ? "openai/gpt-image-2.6-sunburst" : "black-forest-labs/flux-3-1-image";
    }
    await writeFixtureGeneration({
      id: result.generationId,
      workspace_id: workspaceId,
      user_id: userId,
      model_id: result.modelId,
      prompt: request.prompt,
      input_tokens: result.inputTokens,
      output_tokens: result.outputTokens,
      image_count: result.imageCount,
      cost_usd: result.costUsd,
      provider_generation_id: result.providerGenerationId ?? null,
      ceiling_usd: result.ceilingUsd ?? 0,
      cost_is_actual: result.costIsActual === true,
    });
    return result;
  };
}

function photoCaptionReply(mode: PostFixtureMode, prompt: string): string {
  if (mode === "mismatch" && prompt.includes("photo_fits_idea")) {
    return JSON.stringify({
      caption: "The tailgate is packed and the grill is lit.",
      hashtags: ["#gameday"],
      altText: "A cat asleep on a couch.",
      onImageText: "",
      subject: "a cat on a couch",
      photo_fits_idea: false,
    });
  }
  const redo = mode === "redo";
  return JSON.stringify({
    caption: redo ? "A second look at those backyard tomatoes." : "The backyard tomatoes are ready to bottle.",
    hashtags: redo ? ["#secondlook"] : ["#fromthephoto"],
    altText: "Red tomatoes on the vine.",
    onImageText: "",
    subject: "backyard tomatoes",
  });
}

function fixtureAlt(prompt: string): string {
  const mark = "Context: ";
  const context = prompt.includes(mark) ? (prompt.split(mark).at(-1) ?? "") : prompt;
  if (context.includes("puppy")) return "A small puppy on a wooden desk.";
  if (context.includes("backyard") || context.includes("tomato")) return "Ripe red tomatoes in a backyard garden bed.";
  if (context.includes("ribbon")) return "A glass jar of hot sauce with a blue ribbon on a wooden table.";
  if (context.includes("blue")) return "A blue glass jar of hot sauce on a wooden table.";
  if (context.includes("lid")) return "A glass jar of hot sauce with the lid on, on a wooden table.";
  if (context.includes("windowsill")) return "A glass jar of red sauce on a windowsill in morning light.";
  if (context.includes("picnic")) return "A glass jar of red sauce on a picnic table.";
  if (context.includes("stone ledge")) return "A glass jar of red sauce on a stone ledge.";
  return "A glass jar of hot sauce on a wooden table, seen up close.";
}

function fixturePictureTake(prompt: string): string {
  if (prompt.includes("windowsill")) {
    return "A close side view of the same glass jar of red sauce on a picnic table, late afternoon light, no words on the picture.";
  }
  if (prompt.includes("stone ledge")) {
    return "A low three-quarter view of the same glass jar of red sauce on a windowsill, morning light from the left, no words on the picture.";
  }
  return "A wide overhead view of the same glass jar of red sauce on a stone ledge, cool side light, no words on the picture.";
}

function pictureDirectionFrom(prompt: string): string {
  const mark = "\nPicture direction: ";
  const start = prompt.lastIndexOf(mark);
  if (start < 0) return "";
  const line = prompt.slice(start + mark.length).split("\n")[0]?.trim() ?? "";
  if (!line || line === "(not set)") return "";
  return line;
}

function fixtureImageRewrite(mode: FixtureMode) {
  if (mode === "off") return undefined;
  return async (request: GenerateRequest) => {
    const bad = fixtureFailure(mode);
    const direction = pictureDirectionFrom(request.prompt);
    const combined = direction ? `${IMAGE_FIXTURE} ${direction}` : IMAGE_FIXTURE;
    const imagePrompt = Array.from(combined).slice(0, IMAGE_PROMPT_MAX).join("");
    return { ...fixtureReply(), reply: bad ? "nope" : JSON.stringify({ imagePrompt }) };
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
    const result = await saveBriefEdit(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      raw,
      generateImpl: fixtureImageRewrite(access.fixture),
    });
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

export async function makePostAction(workspaceId: string): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const fixture = postFixtureMode((await cookies()).get(POST_FIXTURE_COOKIE)?.value);
  let outcome: { error: string | null; hasDraft: boolean };
  try {
    outcome = await makeCurrentPost(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      generateImpl: postFixtureGenerate(fixture, access.workspaceId, access.userId),
    });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (outcome.hasDraft) {
    revalidatePath("/draft");
    revalidatePath("/shape");
    revalidatePath("/history");
    redirect("/draft");
  }
  return { error: outcome.error ?? SAVE_MESSAGE };
}

const DRAFT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function redoPostAction(
  workspaceId: string,
  piece: string,
  variant: number,
  handleId: string,
  draftId = "",
  pictureId = "",
): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const kind = piece === "image" || piece === "caption" || piece === "both" ? piece : null;
  if (!kind) return { error: REDO_MISSING_MESSAGE };
  const pinned = typeof draftId === "string" ? draftId : "";
  if (pinned && !DRAFT_ID.test(pinned)) return { error: DRAFT_NOT_FOUND_MESSAGE };
  const fixture = postFixtureMode((await cookies()).get(POST_FIXTURE_COOKIE)?.value);
  const generateImpl = postFixtureGenerate(fixture, access.workspaceId, access.userId);
  let outcome: { error: string | null; saved: boolean };
  try {
    outcome = pinned
      ? await redoDraftById(access.supabase, {
          workspaceId: access.workspaceId,
          userId: access.userId,
          draftId: pinned,
          piece: kind,
          handleId: typeof handleId === "string" ? handleId : "",
          pictureId: typeof pictureId === "string" ? pictureId : "",
          generateImpl,
        })
      : await redoCurrentPiece(access.supabase, {
          workspaceId: access.workspaceId,
          userId: access.userId,
          piece: kind,
          variant: Number(variant),
          handleId: typeof handleId === "string" ? handleId : "",
          pictureId: typeof pictureId === "string" ? pictureId : "",
          generateImpl,
        });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (outcome.saved) {
    revalidatePath("/draft");
    if (pinned) revalidatePath(`/draft/${pinned}`);
    revalidatePath("/shape");
    revalidatePath("/history");
    redirect(pinned ? `/draft/${pinned}` : "/draft");
  }
  return { error: outcome.error ?? (pinned ? DRAFT_NOT_FOUND_MESSAGE : REDO_MISSING_MESSAGE) };
}

function refreshDraft(draftId: string, openedId: string): never {
  revalidatePath("/draft");
  revalidatePath(`/draft/${draftId}`);
  if (openedId) revalidatePath(`/draft/${openedId}`);
  revalidatePath("/history");
  redirect(openedId ? `/draft/${openedId}` : "/draft");
}

export async function keepPhotoIdeaAction(workspaceId: string, draftId: string, openedId = ""): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const target = typeof draftId === "string" ? draftId : "";
  if (!DRAFT_ID.test(target)) return { error: DRAFT_NOT_FOUND_MESSAGE };
  const opened = typeof openedId === "string" && DRAFT_ID.test(openedId) ? openedId : "";
  let outcome: { error: string | null };
  try {
    outcome = await keepPhotoIdea(access.supabase, { workspaceId: access.workspaceId, draftId: target });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (outcome.error) return { error: outcome.error };
  refreshDraft(target, opened);
}

export async function writeFromPhotoAction(
  workspaceId: string,
  draftId: string,
  note: string,
  openedId = "",
): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const target = typeof draftId === "string" ? draftId : "";
  if (!DRAFT_ID.test(target)) return { error: DRAFT_NOT_FOUND_MESSAGE };
  const opened = typeof openedId === "string" && DRAFT_ID.test(openedId) ? openedId : "";
  const fixture = postFixtureMode((await cookies()).get(POST_FIXTURE_COOKIE)?.value);
  let outcome: { error: string | null; saved: boolean };
  try {
    outcome = await writeCaptionFromPhoto(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      draftId: target,
      note: typeof note === "string" ? note : "",
      generateImpl: postFixtureGenerate(fixture, access.workspaceId, access.userId),
    });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (!outcome.saved) return outcome.error ? { error: outcome.error } : {};
  refreshDraft(target, opened);
}

export async function savePhotoAdjustmentsAction(
  workspaceId: string,
  draftId: string,
  pictureId: string,
  adjustments: unknown,
): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const target = typeof draftId === "string" ? draftId : "";
  if (!DRAFT_ID.test(target)) return { error: REDO_MISSING_MESSAGE };
  let outcome: { error: string | null; saved: boolean };
  try {
    outcome = await savePhotoAdjustments(access.supabase, {
      workspaceId: access.workspaceId,
      draftId: target,
      pictureId: typeof pictureId === "string" ? pictureId : "",
      adjustments,
    });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (outcome.saved) {
    revalidatePath("/draft");
    revalidatePath(`/draft/${target}`);
    revalidatePath("/history");
    redirect(`/draft/${target}`);
  }
  return { error: outcome.error ?? REDO_MISSING_MESSAGE };
}

export async function saveTextAction(
  workspaceId: string,
  draftId: string,
  pictureId: string,
  layers: unknown,
): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const target = typeof draftId === "string" ? draftId : "";
  if (!DRAFT_ID.test(target)) return { error: REDO_MISSING_MESSAGE };
  let outcome: { error: string | null; saved: boolean };
  try {
    outcome = await saveTextLayers(access.supabase, {
      workspaceId: access.workspaceId,
      draftId: target,
      pictureId: typeof pictureId === "string" ? pictureId : "",
      layers,
    });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (outcome.saved) {
    revalidatePath("/draft");
    revalidatePath(`/draft/${target}`);
    revalidatePath("/history");
    redirect(`/draft/${target}`);
  }
  return { error: outcome.error ?? REDO_MISSING_MESSAGE };
}

export async function choosePictureAction(
  workspaceId: string,
  draftId: string,
  pictureId: string,
): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const target = typeof draftId === "string" ? draftId : "";
  if (!DRAFT_ID.test(target)) return { error: DRAFT_NOT_FOUND_MESSAGE };
  try {
    const outcome = await choosePictureVersion(access.supabase, {
      workspaceId: access.workspaceId,
      draftId: target,
      pictureId: typeof pictureId === "string" ? pictureId : "",
    });
    if (outcome.error) return { error: outcome.error };
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  revalidatePath("/draft");
  revalidatePath(`/draft/${target}`);
  revalidatePath("/history");
  return {};
}

export async function restoreOriginalPhotoAction(workspaceId: string, draftId: string): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const target = typeof draftId === "string" ? draftId : "";
  if (!DRAFT_ID.test(target)) return { error: DRAFT_NOT_FOUND_MESSAGE };
  try {
    const outcome = await restoreOriginalPhoto(access.supabase, {
      workspaceId: access.workspaceId,
      draftId: target,
    });
    if (outcome.error) return { error: outcome.error };
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  revalidatePath("/draft");
  revalidatePath(`/draft/${target}`);
  revalidatePath("/history");
  return {};
}

export async function editPictureAction(
  workspaceId: string,
  mode: string,
  variant: number,
  pictureId: string,
  note: string,
  draftId = "",
): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const kind: PictureEditMode | null = mode === "notes" || mode === "precise" ? mode : null;
  if (!kind) return { error: REDO_MISSING_MESSAGE };
  const pinned = typeof draftId === "string" ? draftId : "";
  if (pinned && !DRAFT_ID.test(pinned)) return { error: DRAFT_NOT_FOUND_MESSAGE };
  const fixture = postFixtureMode((await cookies()).get(POST_FIXTURE_COOKIE)?.value);
  const generateImpl = postFixtureGenerate(fixture, access.workspaceId, access.userId);
  let outcome: { error: string | null; saved: boolean };
  try {
    outcome = pinned
      ? await editDraftById(access.supabase, {
          workspaceId: access.workspaceId,
          userId: access.userId,
          draftId: pinned,
          pictureId: typeof pictureId === "string" ? pictureId : "",
          note: typeof note === "string" ? note : "",
          mode: kind,
          generateImpl,
        })
      : await editCurrentPicture(access.supabase, {
          workspaceId: access.workspaceId,
          userId: access.userId,
          variant: Number(variant),
          pictureId: typeof pictureId === "string" ? pictureId : "",
          note: typeof note === "string" ? note : "",
          mode: kind,
          generateImpl,
        });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (outcome.saved) {
    revalidatePath("/draft");
    if (pinned) revalidatePath(`/draft/${pinned}`);
    revalidatePath("/shape");
    revalidatePath("/history");
    redirect(pinned ? `/draft/${pinned}` : "/draft");
  }
  return { error: outcome.error ?? (pinned ? DRAFT_NOT_FOUND_MESSAGE : REDO_MISSING_MESSAGE) };
}

export async function rewriteAltAction(
  workspaceId: string,
  draftId: string,
  pictureId: string,
  openedId = "",
): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const target = typeof draftId === "string" ? draftId : "";
  if (!DRAFT_ID.test(target)) return { error: REDO_MISSING_MESSAGE };
  const opened = typeof openedId === "string" && DRAFT_ID.test(openedId) ? openedId : "";
  const fixture = postFixtureMode((await cookies()).get(POST_FIXTURE_COOKIE)?.value);
  let outcome: { error: string | null; saved: boolean };
  try {
    outcome = await rewritePictureAlt(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      draftId: target,
      pictureId: typeof pictureId === "string" ? pictureId : "",
      generateImpl: postFixtureGenerate(fixture, access.workspaceId, access.userId),
    });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (outcome.saved) {
    revalidatePath("/draft");
    if (opened) revalidatePath(`/draft/${opened}`);
    revalidatePath("/history");
    redirect(opened ? `/draft/${opened}` : "/draft");
  }
  return { error: outcome.error ?? ALT_RETRY_FAILED };
}

export async function addLogoAgainAction(workspaceId: string, draftId: string, pictureId: string): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const target = typeof draftId === "string" ? draftId : "";
  if (!DRAFT_ID.test(target)) return { error: REDO_MISSING_MESSAGE };
  let outcome: { error: string | null; saved: boolean };
  try {
    outcome = await retryLogoOverlay(access.supabase, {
      workspaceId: access.workspaceId,
      draftId: target,
      pictureId: typeof pictureId === "string" ? pictureId : "",
    });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (outcome.saved) {
    revalidatePath("/draft");
    revalidatePath(`/draft/${target}`);
    revalidatePath("/history");
    redirect(`/draft/${target}`);
  }
  return { error: outcome.error ?? REDO_MISSING_MESSAGE };
}

export async function placeLogosAction(
  workspaceId: string,
  draftId: string,
  pictureId: string,
  edits: unknown,
): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) redirect("/sign-in");
  const target = typeof draftId === "string" ? draftId : "";
  if (!DRAFT_ID.test(target)) return { error: REDO_MISSING_MESSAGE };
  let outcome: { error: string | null; saved: boolean };
  try {
    outcome = await saveLogoPlacements(access.supabase, {
      workspaceId: access.workspaceId,
      draftId: target,
      pictureId: typeof pictureId === "string" ? pictureId : "",
      edits,
    });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (outcome.saved) {
    revalidatePath("/draft");
    revalidatePath(`/draft/${target}`);
    revalidatePath("/history");
    redirect(`/draft/${target}`);
  }
  return { error: outcome.error ?? REDO_MISSING_MESSAGE };
}

function refreshPictureChoice() {
  revalidatePath("/shape");
  revalidatePath("/draft");
}

export async function chooseAiPictureAction(workspaceId: string): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) return { error: "Unknown workspace." };
  try {
    await savePictureChoice(access.supabase, access.workspaceId, { pictureSource: "ai", userPhoto: null });
  } catch (error) {
    return { error: briefErrorMessage(error, PHOTO_SAVE_MESSAGE) };
  }
  refreshPictureChoice();
  return { notice: "" };
}

export async function chooseReferencePhotoAction(workspaceId: string, inspirationId: string): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) return { error: "Unknown workspace." };
  try {
    const chosen = await referenceChoiceForWorkspace(access.supabase, access.workspaceId, inspirationId);
    if ("error" in chosen) return { error: chosen.error };
    await savePictureChoice(access.supabase, access.workspaceId, { pictureSource: "user_photo", userPhoto: chosen.photo });
  } catch (error) {
    return { error: briefErrorMessage(error, PHOTO_SAVE_MESSAGE) };
  }
  refreshPictureChoice();
  return { notice: "" };
}

// Clears the picture chosen for this brief. The stored file stays in the library.
export async function clearUserPhotoAction(workspaceId: string): Promise<ShapeActionResult> {
  const access = await memberClient(workspaceId);
  if (!access) return { error: "Unknown workspace." };
  try {
    await savePictureChoice(access.supabase, access.workspaceId, { pictureSource: "user_photo", userPhoto: null });
  } catch (error) {
    return { error: briefErrorMessage(error, PHOTO_SAVE_MESSAGE) };
  }
  refreshPictureChoice();
  return { notice: "" };
}

export async function uploadUserPhotoAction(formData: FormData): Promise<ShapeActionResult> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access) return { error: "Unknown workspace." };
  const file = formData.get("shrunk");
  const originalPath = String(formData.get("originalPath") ?? "");
  const fileName = String(formData.get("fileName") ?? "");
  if (!(file instanceof File)) return { error: CHOOSE_PHOTO_MESSAGE };
  try {
    const open = await openPostInput(access.supabase, access.workspaceId);
    if (!open) return { error: PHOTO_SAVE_MESSAGE };
    const stored = await storeUploadedUserPhoto(access.supabase, {
      workspaceId: access.workspaceId,
      postInputId: open.id,
      shrunk: new Uint8Array(await file.arrayBuffer()),
      originalPath,
      fileName,
    });
    if ("error" in stored) return { error: stored.error };
    await savePictureChoice(access.supabase, access.workspaceId, { pictureSource: "user_photo", userPhoto: stored.photo });
  } catch (error) {
    return { error: briefErrorMessage(error, PHOTO_SAVE_MESSAGE) };
  }
  refreshPictureChoice();
  return { notice: "" };
}

export type PhotoStartStoreResult = {
  error: string;
  postInputId: string;
  photo: UserPhotoChoice | null;
  previewUrl?: string;
};

export async function ensurePhotoStartInputAction(workspaceId: string): Promise<PhotoStartStoreResult> {
  const access = await memberClient(workspaceId);
  if (!access) return { error: "Unknown workspace.", postInputId: "", photo: null };
  try {
    const open = await beginPhotoStartInput(access.supabase, access.workspaceId);
    return { error: "", postInputId: open.id, photo: null };
  } catch (error) {
    return { error: briefErrorMessage(error, PHOTO_SAVE_MESSAGE), postInputId: "", photo: null };
  }
}

// Stores the shrunk JPEG for a photo-first start. The brief is written when the post is made.
export async function storePhotoStartAction(formData: FormData): Promise<PhotoStartStoreResult> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access) return { error: "Unknown workspace.", postInputId: "", photo: null };
  const file = formData.get("shrunk");
  const originalPath = String(formData.get("originalPath") ?? "");
  const fileName = String(formData.get("fileName") ?? "");
  if (!(file instanceof File)) return { error: CHOOSE_PHOTO_MESSAGE, postInputId: "", photo: null };
  try {
    const open = await beginPhotoStartInput(access.supabase, access.workspaceId);
    const stored = await storeUploadedUserPhoto(access.supabase, {
      workspaceId: access.workspaceId,
      postInputId: open.id,
      shrunk: new Uint8Array(await file.arrayBuffer()),
      originalPath,
      fileName,
    });
    if ("error" in stored) return { error: stored.error, postInputId: open.id, photo: null };
    const previewUrl = await signedInspirationUrl(access.supabase, stored.photo.shrunkPath);
    return { error: "", postInputId: open.id, photo: stored.photo, previewUrl };
  } catch (error) {
    return { error: briefErrorMessage(error, PHOTO_SAVE_MESSAGE), postInputId: "", photo: null };
  }
}

export async function startFromPhotoAction(formData: FormData): Promise<ShapeActionResult> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access) return { error: "Unknown workspace." };
  const note = String(formData.get("note") ?? "");
  const handleIds = String(formData.get("handleIds") ?? "")
    .split("\n")
    .map((id) => id.trim())
    .filter(Boolean);
  const inspirationId = String(formData.get("inspirationId") ?? "").trim();
  let uploaded: UserPhotoChoice | null = null;
  const rawPhoto = String(formData.get("photo") ?? "");
  if (rawPhoto) {
    try {
      uploaded = parseUserPhotoChoice(JSON.parse(rawPhoto), access.workspaceId);
    } catch {
      uploaded = null;
    }
  }
  // A photo uploaded for this post wins. A previous-photo id is used only when
  // there is no upload, so a stale picker cannot replace this picture.
  let photo: UserPhotoChoice | null = uploaded;
  if (!photo && inspirationId) {
    const chosen = await referenceChoiceForWorkspace(access.supabase, access.workspaceId, inspirationId);
    if ("error" in chosen) return { error: chosen.error };
    photo = chosen.photo;
  }
  if (!photo) return { error: CHOOSE_PHOTO_MESSAGE };
  try {
    await savePhotoStartBrief(access.supabase, { workspaceId: access.workspaceId, note, handleIds, photo });
  } catch (error) {
    return { error: error instanceof BriefFlowError ? error.message : briefErrorMessage(error, PHOTO_SAVE_MESSAGE) };
  }
  const fixture = postFixtureMode((await cookies()).get(POST_FIXTURE_COOKIE)?.value);
  let outcome: { error: string | null; hasDraft: boolean };
  try {
    outcome = await makeCurrentPost(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      generateImpl: postFixtureGenerate(fixture, access.workspaceId, access.userId),
    });
  } catch (error) {
    return { error: makeErrorMessage(error) };
  }
  if (outcome.hasDraft) {
    revalidatePath("/");
    revalidatePath("/draft");
    revalidatePath("/shape");
    revalidatePath("/history");
    redirect("/draft");
  }
  return { error: outcome.error ?? SAVE_MESSAGE };
}
