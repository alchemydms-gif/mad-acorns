// Writes the creative brief for the idea the person picked.
// Suggest for me does not call a model. See the brief and Skip to the brief do.
// That call uses the top text tier, the same tier as a fresh set of ideas.
// The model fills blanks. Choices the person already made stay as they set them.
// A reply that does not match the brief schema is tried once more, then stopped.

import type { SupabaseClient } from "@supabase/supabase-js";
import { CostCeilingError, GatewayError, SpendCapError, generate, type GenerateRequest, type GenerateResult } from "@/lib/ai/gateway";
import { IMAGE_PROMPT_ROW, imagePromptForSavedEdit } from "@/lib/image-prompt";
import { PHOTO_CAPTION_ROW, photoCaptionCeilingUsd } from "@/lib/photo-caption";
import { composeImagePrompt, pictureAspectRatio } from "@/lib/platform-norms";
import { getModel } from "@/lib/ai/models";
import { readPictureTier } from "@/lib/picture-tier";
import {
  CAPTION_COST_ROW,
  IMAGE_COST_ROW,
  answersFromBrief,
  editBrief,
  estimatePostCost,
  readBriefEdit,
  sameBrief,
  typicalPerVersionUsd,
  TYPICAL_SAMPLE_MAX,
  TYPICAL_WINDOW_DAYS,
  type LoggedCall,
  type PostEstimate,
} from "@/lib/brief-edit";
import { pictureSourceOf, parseUserPhotoChoice, CHOOSE_PHOTO_MESSAGE, type UserPhotoChoice } from "@/lib/user-photo";
import { PHOTO_START_SOURCE, buildPhotoStartBrief, parsePhotoNote, photoStartIdea } from "@/lib/photo-start";
import {
  BriefSchemaError,
  FALLBACK_TONE,
  PICTURE_DIRECTION_MAX,
  answersForSave,
  briefHandleFromProfile,
  displayLearnedStyle,
  emptyAnswers,
  isShapeStep,
  keepKnownHandles,
  mergeBrief,
  parseCreativeBrief,
  parseModelBrief,
  parseStoredAnswers,
  planMove,
  type BriefHandle,
  type BriefIdea,
  type BriefInspiration,
  type CreativeBrief,
  type OwnPhoto,
  type ShapeAnswers,
  type ShapeStep,
} from "@/lib/brief-schema";
import {
  BAD_REPLY_MESSAGE,
  BRIEF_SAVED_MESSAGE,
  CAP_MESSAGE,
  CAP_OFF_MESSAGE,
  IMAGE_BAD_REPLY_MESSAGE,
  IMAGE_CAP_OFF_MESSAGE,
  IMAGE_MODERATION_MESSAGE,
  IMAGE_PROVIDER_MESSAGE,
  IMAGE_TOO_BIG_MESSAGE,
  LOAD_MESSAGE,
  MIGRATION_MESSAGE,
  MODERATION_MESSAGE,
  HANDLE_MESSAGE,
  NO_IDEA_MESSAGE,
  PICK_HANDLE_MESSAGE,
  PROVIDER_MESSAGE,
  SAVE_MESSAGE,
  TOO_BIG_MESSAGE,
} from "@/lib/brief-view";
import { DEFAULT_TONES, HandleDataError, listHandles, type Handle } from "@/lib/handles";
import { LogoDataError, type LogoCorner } from "@/lib/logo-copy";
import { rememberHandleLogo, saveExactLogos } from "@/lib/picture-logos";
import {
  INSPIRATION_BUCKET,
  loadPostDraft,
  beginPhotoStartInput,
  openPostInput,
  parsePhotoBytes,
  parsePhotoContentType,
  parsePhotoFileName,
  type PhotoContentType,
  type PostImage,
} from "@/lib/post-inputs";

const PROMPT_MAX = 6000;
const MODERATION =
  /declined this prompt|content policy|content moderation|safety system|responsible[ _-]?ai|moderation[ _-]?blocked/i;

export class BriefFlowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BriefFlowError";
  }
}

export type PromptHandle = BriefHandle & { audience: string };

export type BriefFacts = {
  workspaceId: string;
  userId: string;
  idea: BriefIdea;
  inspiration: BriefInspiration;
  handles: PromptHandle[];
};

export type ShapeHandleChoice = {
  id: string;
  name: string;
  platform: string;
  defaultTones: string[];
  defaultLogoId?: string | null;
  logoCorner?: LogoCorner;
  logoSizePercent?: number;
  logoMarginPercent?: number;
};

export type ShapeScreenData = {
  updatedAt: string;
  step: ShapeStep | "saved";
  version: number;
  answers: ShapeAnswers;
  idea: { id: string; title: string; hook: string };
  handles: ShapeHandleChoice[];
  brief: CreativeBrief | null;
  postInputId: string;
};

type GenerateFn = (request: GenerateRequest) => Promise<GenerateResult>;

type Working = {
  id: string;
  workspaceId: string;
  postInputId: string;
  postIdeaId: string;
  step: ShapeStep | "saved";
  version: number;
  answers: ShapeAnswers;
  updatedAt: string;
};

type PickedIdea = BriefIdea & { postInputId: string };

export function briefErrorMessage(error: unknown, fallback = SAVE_MESSAGE): string {
  if (error instanceof BriefFlowError || error instanceof BriefSchemaError) {
    return error instanceof BriefSchemaError ? BAD_REPLY_MESSAGE : error.message;
  }
  if (error instanceof SpendCapError) {
    return /monthly cap is \$0/.test(error.message) ? CAP_OFF_MESSAGE : CAP_MESSAGE;
  }
  if (error instanceof CostCeilingError) return TOO_BIG_MESSAGE;
  if (error instanceof GatewayError && MODERATION.test(error.message)) return MODERATION_MESSAGE;
  if (error instanceof GatewayError) return PROVIDER_MESSAGE;
  const text = error instanceof Error ? error.message : "";
  if (/post_briefs/i.test(text)) return MIGRATION_MESSAGE;
  if (error instanceof Error && error.name === "PostInputError") return error.message;
  return fallback;
}

export function buildBriefRequest(
  facts: BriefFacts,
  answers: ShapeAnswers,
  retry: boolean,
  pictureDirection = "",
): GenerateRequest {
  const handles = facts.handles.length
    ? facts.handles
        .map((handle) => {
          const avoid = handle.wordsToAvoid.length ? ` Words to avoid: ${handle.wordsToAvoid.join(", ")}.` : "";
          const audience = handle.audience ? ` Who it's for: ${handle.audience}.` : "";
          return `- ${handle.name} on ${handle.platform}. Learned style: ${displayLearnedStyle(handle.learnedStyle)}.${avoid}${audience}`;
        })
        .join("\n")
    : "No handle chosen yet.";
  const items = facts.inspiration.items.length
    ? facts.inspiration.items.map((item) => `${item.kind === "image" ? "Photo" : "Link"}: ${item.label}`).join("\n")
    : "none";
  const chosen = [
    `Tones already chosen: ${answers.tonesTouched ? answers.tones.join(", ") || "(they cleared every tone)" : "(not chosen)"}`,
    `Post type already chosen: ${answers.postType || "(not chosen)"}`,
    `Look already chosen: ${answers.look || "(not chosen)"}`,
    `Goal already chosen: ${answers.goal || "(not chosen)"}`,
    `Takeaway already chosen: ${answers.takeaway || "(not chosen)"}`,
    `Must-include already chosen: ${answers.mustInclude || "(not chosen)"}`,
    `Call to action already chosen: ${answers.callToAction || "(not chosen)"}`,
    `Timing already chosen: ${answers.timing || "(not chosen)"}`,
  ].join("\n");
  const direction = Array.from(pictureDirection.replace(/\s+/g, " ").trim()).slice(0, PICTURE_DIRECTION_MAX).join("");
  const directionLines = direction
    ? [
        `Picture direction already chosen: ${direction}`,
        "That direction is the owner's own words. It wins over your own choices for the picture. Follow it in imagePrompt. Do not mention aspect ratio.",
      ]
    : [];
  const body = [
    "Fill the creative brief for one social post. Return JSON only, no markdown.",
    '{"tones":[],"postType":"","look":"","goal":"","takeaway":"","mustInclude":"","callToAction":"","timing":"","angle":"","keyMessage":"","visualConcept":"","imagePrompt":""}',
    "Copy a choice marked already chosen. Fill a blank from the idea and each handle's learned style.",
    "tones: up to 8 short words. Use Funny, Irreverent, Sarcastic, Informative, Heartfelt, Inspiring, Nostalgic, Calm, Excited, Matter-of-fact, or one short custom word.",
    "postType: Single image, Carousel, Text post, Quote or stat card, Story, Meme, Pin, or empty. Never Short video.",
    "look: Photo-real, Illustration, 3D, Phone-camera style, Minimal type, Brand template, or empty.",
    "goal: Get noticed, Start a conversation, Send people to a link, Sell or sign up, Build community, Share know-how, Just for fun, or empty.",
    "takeaway, mustInclude, and timing: one short line or empty. callToAction: one short line or empty.",
    "angle: why this post works, one or two sentences, required.",
    "keyMessage: the one sentence the post must land, required.",
    "visualConcept: one sentence describing the picture, required.",
    "imagePrompt: the picture prompt, required. Cover subject, setting, composition, lighting, and style. On-image text stays under six words, or say there are none. Do not mention aspect ratio.",
    ...directionLines,
    "Do not use a handle's words to avoid. Do not invent a handle.",
    `Idea: ${facts.idea.title}. Hook: ${facts.idea.hook}. Why: ${facts.idea.why}. Source: ${facts.idea.source}. Remix: ${facts.idea.remix || "none"}.`,
    `Note: ${facts.inspiration.note.trim() || "(none)"}`,
    `Handles:\n${handles}`,
    chosen,
    `Inspiration:\n${items}`,
  ].join("\n");
  const prefix = retry ? "Your previous reply was not valid JSON for the brief. Return only the JSON object.\n" : "";
  return {
    workspaceId: facts.workspaceId,
    userId: facts.userId,
    assetType: "text",
    qualityTier: "best",
    prompt: (prefix + body).slice(0, PROMPT_MAX),
  };
}

export async function fillBrief(input: {
  facts: BriefFacts;
  answers: ShapeAnswers;
  pictureDirection?: string;
  generateImpl?: GenerateFn;
}): Promise<CreativeBrief> {
  const pictureDirection = input.pictureDirection ?? "";
  const call = input.generateImpl ?? generate;
  const once = async (retry: boolean) => {
    const result = await call(buildBriefRequest(input.facts, input.answers, retry, pictureDirection));
    try {
      return parseModelBrief(result.reply);
    } catch (error) {
      if (error instanceof BriefSchemaError) throw new BriefFlowError(BAD_REPLY_MESSAGE);
      throw error;
    }
  };
  const written = (model: Awaited<ReturnType<typeof once>>) => {
    const brief = mergeBrief({ ...input.facts, model, answers: input.answers, pictureDirection });
    return { ...brief, imagePrompt: composeImagePrompt(brief.imagePrompt, pictureAspectRatio(brief)) };
  };
  try {
    return written(await once(false));
  } catch (error) {
    if (!(error instanceof BriefFlowError)) throw error;
  }
  try {
    return written(await once(true));
  } catch (error) {
    if (error instanceof BriefFlowError) throw new BriefFlowError(BAD_REPLY_MESSAGE);
    throw error;
  }
}

function extensionFor(contentType: PhotoContentType): string {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return "jpg";
}

function scopeOf(working: Working) {
  return { workspaceId: working.workspaceId, postInputId: working.postInputId };
}

async function pickedIdea(supabase: SupabaseClient, workspaceId: string, postInputId: string): Promise<PickedIdea | null> {
  const { data, error } = await supabase
    .from("post_ideas")
    .select("id, title, hook, reason, source, remix, post_input_id")
    .eq("workspace_id", workspaceId)
    .eq("post_input_id", postInputId)
    .eq("picked", true)
    .maybeSingle();
  if (error) throw new BriefFlowError(LOAD_MESSAGE);
  if (!data) return null;
  const id = typeof data.id === "string" ? data.id : "";
  const title = typeof data.title === "string" ? data.title : "";
  const hook = typeof data.hook === "string" ? data.hook : "";
  if (!id || !title || !hook) return null;
  return {
    id,
    title,
    hook,
    why: typeof data.reason === "string" ? data.reason : "",
    source: typeof data.source === "string" ? data.source : "",
    remix: typeof data.remix === "string" ? data.remix : "",
    postInputId,
  };
}

async function readWorking(supabase: SupabaseClient, workspaceId: string, postInputId: string): Promise<Working | null> {
  const { data, error } = await supabase
    .from("post_briefs")
    .select("id, post_input_id, post_idea_id, step, version, answers, updated_at")
    .eq("workspace_id", workspaceId)
    .eq("post_input_id", postInputId)
    .maybeSingle();
  if (error) throw new BriefFlowError(/post_briefs/i.test(error.message) ? MIGRATION_MESSAGE : LOAD_MESSAGE);
  if (!data) return null;
  const id = typeof data.id === "string" ? data.id : "";
  const postIdeaId = typeof data.post_idea_id === "string" ? data.post_idea_id : "";
  const step = typeof data.step === "string" ? data.step : "";
  if (!id || !postIdeaId || (!isShapeStep(step) && step !== "saved")) throw new BriefFlowError(LOAD_MESSAGE);
  return {
    id,
    workspaceId,
    postInputId,
    postIdeaId,
    step,
    version: Number(data.version) || 0,
    answers: parseStoredAnswers(data.answers, { workspaceId, postInputId }),
    updatedAt: typeof data.updated_at === "string" ? data.updated_at : "",
  };
}

async function ensureWorking(supabase: SupabaseClient, workspaceId: string, idea: PickedIdea): Promise<Working> {
  const existing = await readWorking(supabase, workspaceId, idea.postInputId);
  if (!existing) {
    const inserted = await supabase
      .from("post_briefs")
      .insert({
        workspace_id: workspaceId,
        post_input_id: idea.postInputId,
        post_idea_id: idea.id,
        step: "handles",
        version: 0,
        answers: emptyAnswers(),
      })
      .select("id")
      .single();
    if (inserted.error || !inserted.data?.id) {
      throw new BriefFlowError(/post_briefs/i.test(inserted.error?.message ?? "") ? MIGRATION_MESSAGE : SAVE_MESSAGE);
    }
  } else if (existing.postIdeaId !== idea.id) {
    const reset = await supabase
      .from("post_briefs")
      .update({ post_idea_id: idea.id, step: "handles", answers: emptyAnswers() })
      .eq("id", existing.id)
      .eq("workspace_id", workspaceId)
      .select("id");
    if (reset.error || !Array.isArray(reset.data) || reset.data.length !== 1) throw new BriefFlowError(SAVE_MESSAGE);
  }
  const working = await readWorking(supabase, workspaceId, idea.postInputId);
  if (!working) throw new BriefFlowError(SAVE_MESSAGE);
  return working;
}

async function writeWorking(
  supabase: SupabaseClient,
  working: Working,
  answers: ShapeAnswers,
  step: ShapeStep | "saved",
  postIdeaId = working.postIdeaId,
): Promise<void> {
  const saved = await supabase
    .from("post_briefs")
    .update({ answers, step, post_idea_id: postIdeaId })
    .eq("id", working.id)
    .eq("workspace_id", working.workspaceId)
    .select("id");
  if (saved.error || !Array.isArray(saved.data) || saved.data.length !== 1) throw new BriefFlowError(SAVE_MESSAGE);
}

async function latestBrief(supabase: SupabaseClient, working: Working): Promise<CreativeBrief | null> {
  const { data, error } = await supabase
    .from("post_brief_versions")
    .select("body")
    .eq("post_brief_id", working.id)
    .eq("workspace_id", working.workspaceId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new BriefFlowError(LOAD_MESSAGE);
  if (!data) return null;
  return parseCreativeBrief(data.body);
}

function choice(handle: Handle): ShapeHandleChoice {
  return {
    id: handle.id,
    name: handle.name,
    platform: handle.platform,
    defaultTones: [...handle.defaultTones],
    defaultLogoId: handle.defaultLogoId,
    logoCorner: handle.logoCorner,
    logoSizePercent: handle.logoSizePercent,
    logoMarginPercent: handle.logoMarginPercent,
  };
}

export async function loadShapeScreen(supabase: SupabaseClient, workspaceId: string): Promise<ShapeScreenData | null> {
  const open = await openPostInput(supabase, workspaceId);
  if (!open) return null;
  const idea = await pickedIdea(supabase, workspaceId, open.id);
  if (!idea) return null;
  const working = await ensureWorking(supabase, workspaceId, idea);
  let handles: Handle[] = [];
  try {
    handles = await listHandles(supabase, workspaceId);
  } catch {
    handles = [];
  }
  const brief = working.step === "saved" ? await latestBrief(supabase, working) : null;
  if (working.step === "saved" && !brief) throw new BriefFlowError(LOAD_MESSAGE);
  return {
    updatedAt: working.updatedAt,
    step: working.step,
    version: working.version,
    answers: working.answers,
    idea: { id: idea.id, title: idea.title, hook: idea.hook },
    handles: handles.map(choice),
    brief,
    postInputId: working.postInputId,
  };
}

function imageInspiration(image: PostImage, previous: BriefInspiration["items"]): BriefInspiration["items"][number] {
  const prior = previous.find((item) => item.kind === "image" && item.id === image.id);
  const use = prior?.use === "likeness" || prior?.use === "exact" ? prior.use : "inspiration";
  return {
    kind: "image",
    label: image.fileName,
    id: image.id,
    path: image.path,
    contentType: image.contentType,
    use,
    consent: use === "likeness" && prior?.consent === true,
  };
}

async function factsFor(
  supabase: SupabaseClient,
  workspaceId: string,
  userId: string,
  working: Working,
  answers: ShapeAnswers,
  previousItems: BriefInspiration["items"] = [],
): Promise<BriefFacts> {
  const idea = await pickedIdea(supabase, workspaceId, working.postInputId);
  if (!idea || idea.id !== working.postIdeaId) throw new BriefFlowError(NO_IDEA_MESSAGE);
  const draft = await loadPostDraft(supabase, workspaceId);
  let handles: Handle[] = [];
  try {
    handles = await listHandles(supabase, workspaceId);
  } catch {
    handles = [];
  }
  const chosen = new Set(answers.handleIds);
  const items: BriefInspiration["items"] = draft.items.map((item) =>
    item.kind === "image" ? imageInspiration(item, previousItems) : { kind: "link", label: item.label },
  );
  const inspiration: BriefInspiration = { note: draft.note, items };
  return {
    workspaceId,
    userId,
    idea,
    inspiration,
    handles: handles
      .filter((handle) => chosen.has(handle.id))
      .map((handle) => ({ ...briefHandleFromProfile(handle), audience: handle.audience })),
  };
}

async function compileStored(
  supabase: SupabaseClient,
  workspaceId: string,
  userId: string,
  generateImpl?: GenerateFn,
): Promise<void> {
  const open = await openPostInput(supabase, workspaceId);
  if (!open) throw new BriefFlowError(NO_IDEA_MESSAGE);
  const working = await readWorking(supabase, workspaceId, open.id);
  if (!working) throw new BriefFlowError(NO_IDEA_MESSAGE);
  // Change the brief writes a new version. A picture direction already stored
  // on the latest version is carried into this call and onto the new brief.
  // Photo choices are carried by photo id so a rewrite does not reset them.
  const previous = await latestBrief(supabase, working);
  const facts = await factsFor(supabase, workspaceId, userId, working, working.answers, previous?.inspiration.items ?? []);
  const filled = await fillBrief({
    facts,
    answers: working.answers,
    pictureDirection: previous?.pictureDirection ?? "",
    generateImpl,
  });
  const carried = previous?.pictureSource === "user_photo" ? previous.userPhoto ?? null : null;
  const brief: CreativeBrief = {
    ...filled,
    pictureSource: carried ? "user_photo" : "ai",
    userPhoto: carried,
  };
  const { data: latest, error: latestError } = await supabase
    .from("post_brief_versions")
    .select("version")
    .eq("post_brief_id", working.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) throw new BriefFlowError(SAVE_MESSAGE);
  const version = Math.max(working.version, Number(latest?.version) || 0) + 1;
  const inserted = await supabase
    .from("post_brief_versions")
    .insert({
      workspace_id: workspaceId,
      post_brief_id: working.id,
      post_input_id: working.postInputId,
      post_idea_id: working.postIdeaId,
      version,
      body: brief,
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data?.id) throw new BriefFlowError(SAVE_MESSAGE);
  const marked = await supabase
    .from("post_briefs")
    .update({ step: "saved", version, answers: { ...working.answers, ownPhoto: brief.ownPhoto ? working.answers.ownPhoto : null } })
    .eq("id", working.id)
    .eq("workspace_id", workspaceId)
    .select("id");
  if (marked.error || !Array.isArray(marked.data) || marked.data.length !== 1) throw new BriefFlowError(SAVE_MESSAGE);
}

async function currentWorking(supabase: SupabaseClient, workspaceId: string): Promise<{ working: Working; handles: Handle[] }> {
  const open = await openPostInput(supabase, workspaceId);
  if (!open) throw new BriefFlowError(NO_IDEA_MESSAGE);
  const idea = await pickedIdea(supabase, workspaceId, open.id);
  if (!idea) throw new BriefFlowError(NO_IDEA_MESSAGE);
  const working = await ensureWorking(supabase, workspaceId, idea);
  let handles: Handle[] = [];
  try {
    handles = await listHandles(supabase, workspaceId);
  } catch {
    handles = [];
  }
  return { working, handles };
}

async function replacePhoto(
  supabase: SupabaseClient,
  working: Working,
  answers: ShapeAnswers,
  photo: { bytes: Uint8Array; contentType: string; fileName: string },
): Promise<ShapeAnswers> {
  const contentType = parsePhotoContentType(photo.contentType);
  const bytes = parsePhotoBytes(photo.bytes);
  const fileName = parsePhotoFileName(photo.fileName);
  const path = `${working.workspaceId}/${working.postInputId}/own-${crypto.randomUUID()}.${extensionFor(contentType)}`;
  const uploaded = await supabase.storage.from(INSPIRATION_BUCKET).upload(path, bytes, { contentType, upsert: false });
  if (uploaded.error) throw new BriefFlowError("Couldn't save that photo. Try again.");
  const ownPhoto: OwnPhoto = { path, fileName, contentType };
  return { ...answers, ownPhoto };
}

export async function loadPostEstimate(
  supabase: SupabaseClient,
  variations: number,
  handleCount: number,
): Promise<(PostEstimate & { captionUsd: number; photoCaptionUsd: number | null }) | null> {
  try {
    const caption = await getModel(supabase, CAPTION_COST_ROW.assetType, CAPTION_COST_ROW.qualityTier);
    const pictureTier = await readPictureTier(supabase);
    const image = await getModel(supabase, IMAGE_COST_ROW.assetType, pictureTier);
    const estimate = estimatePostCost({ captionUsd: caption.maxCostUsd, imageUsd: image.maxCostUsd }, variations, handleCount);
    if (!estimate) return null;
    let photoCaptionUsd: number | null = null;
    try {
      const vision = await getModel(supabase, PHOTO_CAPTION_ROW.assetType, PHOTO_CAPTION_ROW.qualityTier);
      const alt = await getModel(supabase, IMAGE_PROMPT_ROW.assetType, IMAGE_PROMPT_ROW.qualityTier);
      photoCaptionUsd = photoCaptionCeilingUsd(vision.maxCostUsd, alt.maxCostUsd);
    } catch {
      photoCaptionUsd = null;
    }
    return { ...estimate, captionUsd: caption.maxCostUsd, photoCaptionUsd };
  } catch {
    return null;
  }
}

export async function savePictureChoice(
  supabase: SupabaseClient,
  workspaceId: string,
  choice: { pictureSource: "ai" | "user_photo"; userPhoto: UserPhotoChoice | null },
): Promise<void> {
  const { working } = await currentWorking(supabase, workspaceId);
  if (working.step !== "saved") throw new BriefFlowError(SAVE_MESSAGE);
  const current = await latestBrief(supabase, working);
  if (!current) throw new BriefFlowError(LOAD_MESSAGE);
  const next = parseCreativeBrief({
    ...current,
    pictureSource: pictureSourceOf(choice.pictureSource),
    userPhoto: choice.pictureSource === "user_photo" ? choice.userPhoto : null,
  });
  if (!next) throw new BriefFlowError(SAVE_MESSAGE);
  if (sameBrief(current, next)) return;
  await persistEditedBrief(supabase, { working, previousHook: current.idea.hook, next });
}

// Reads this workspace's own generation log through the caller's session, so
// row security applies. A missing log or a failed read hides the typical line.
export async function loadTypicalPerVersion(
  supabase: SupabaseClient,
  workspaceId: string,
  handleCount: number,
  now = new Date(),
): Promise<number | null> {
  const since = new Date(now.getTime() - TYPICAL_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from("generations")
    .select("cost_usd, image_count, refused")
    .eq("workspace_id", workspaceId)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(TYPICAL_SAMPLE_MAX);
  if (error || !Array.isArray(data)) return null;
  return typicalPerVersionUsd(data.flatMap(loggedCall), handleCount);
}

function loggedCall(row: unknown): LoggedCall[] {
  if (!row || typeof row !== "object") return [];
  const record = row as { cost_usd?: unknown; image_count?: unknown; refused?: unknown };
  const cost = typeof record.cost_usd === "number" ? record.cost_usd : typeof record.cost_usd === "string" ? Number(record.cost_usd) : NaN;
  if (!Number.isFinite(cost) || cost < 0) return [];
  const image = record.image_count;
  const imageCount = image === null || image === undefined ? null : Number(image);
  if (imageCount !== null && !Number.isInteger(imageCount)) return [];
  return [{ costUsd: cost, imageCount, refused: record.refused === true }];
}

async function writeHook(supabase: SupabaseClient, workspaceId: string, ideaId: string, hook: string): Promise<boolean> {
  const updated = await supabase.from("post_ideas").update({ hook }).eq("id", ideaId).eq("workspace_id", workspaceId).select("id");
  return !updated.error && Array.isArray(updated.data) && updated.data.length === 1;
}

export async function persistEditedBrief(
  supabase: SupabaseClient,
  input: { working: Working; previousHook: string; next: CreativeBrief },
): Promise<void> {
  const { data: latest, error: latestError } = await supabase
    .from("post_brief_versions")
    .select("version")
    .eq("post_brief_id", input.working.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) throw new BriefFlowError(SAVE_MESSAGE);
  const version = Math.max(input.working.version, Number(latest?.version) || 0) + 1;
  const hookChanged = input.previousHook !== input.next.idea.hook;
  if (hookChanged) {
    const updated = await writeHook(supabase, input.working.workspaceId, input.working.postIdeaId, input.next.idea.hook);
    if (!updated) throw new BriefFlowError(SAVE_MESSAGE);
  }
  const inserted = await supabase
    .from("post_brief_versions")
    .insert({
      workspace_id: input.working.workspaceId,
      post_brief_id: input.working.id,
      post_input_id: input.working.postInputId,
      post_idea_id: input.working.postIdeaId,
      version,
      body: input.next,
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data?.id) {
    if (hookChanged) await writeHook(supabase, input.working.workspaceId, input.working.postIdeaId, input.previousHook);
    throw new BriefFlowError(SAVE_MESSAGE);
  }
  const marked = await supabase
    .from("post_briefs")
    .update({ step: "saved", version, answers: answersFromBrief(input.working.answers, input.next) })
    .eq("id", input.working.id)
    .eq("workspace_id", input.working.workspaceId)
    .select("id");
  if (marked.error || !Array.isArray(marked.data) || marked.data.length !== 1) throw new BriefFlowError(SAVE_MESSAGE);
}

export function imageRewriteError(error: unknown): Error {
  if (error instanceof BriefFlowError) return error;
  if (error instanceof BriefSchemaError) return new BriefFlowError(IMAGE_BAD_REPLY_MESSAGE);
  if (error instanceof SpendCapError) {
    return /monthly cap is \$0/.test(error.message) ? new BriefFlowError(IMAGE_CAP_OFF_MESSAGE) : error;
  }
  if (error instanceof CostCeilingError) return new BriefFlowError(IMAGE_TOO_BIG_MESSAGE);
  if (error instanceof GatewayError && MODERATION.test(error.message)) return new BriefFlowError(IMAGE_MODERATION_MESSAGE);
  if (error instanceof GatewayError) return new BriefFlowError(IMAGE_PROVIDER_MESSAGE);
  return error instanceof Error ? error : new BriefFlowError(IMAGE_PROVIDER_MESSAGE);
}

export async function saveBriefEdit(
  supabase: SupabaseClient,
  input: { workspaceId: string; userId: string; raw: unknown; generateImpl?: GenerateFn },
): Promise<{ notice: string }> {
  const { working, handles } = await currentWorking(supabase, input.workspaceId);
  if (working.step !== "saved") throw new BriefFlowError(SAVE_MESSAGE);
  const current = await latestBrief(supabase, working);
  if (!current) throw new BriefFlowError(LOAD_MESSAGE);
  const edit = readBriefEdit(input.raw);
  if (!edit) throw new BriefFlowError(SAVE_MESSAGE);
  const edited = editBrief(
    current,
    edit,
    handles.map((handle) => briefHandleFromProfile(handle)),
  );
  if ("error" in edited) throw new BriefFlowError(edited.error);
  let prepared = edited.brief;
  if (prepared.logos && prepared.logos.some((slot) => slot.saveToLibrary)) {
    try {
      const logos = await saveExactLogos(supabase, input.workspaceId, prepared, prepared.logos);
      prepared = { ...prepared, logos };
    } catch (error) {
      if (error instanceof LogoDataError) throw new BriefFlowError(error.message);
      throw error;
    }
  }
  let next: CreativeBrief;
  try {
    const imagePrompt = await imagePromptForSavedEdit({
      before: current,
      after: prepared,
      workspaceId: input.workspaceId,
      userId: input.userId,
      generateImpl: input.generateImpl,
    });
    const parsed = parseCreativeBrief({ ...prepared, imagePrompt });
    if (!parsed) throw new BriefFlowError(SAVE_MESSAGE);
    next = parsed;
  } catch (error) {
    if (error instanceof BriefFlowError && error.message === SAVE_MESSAGE) throw error;
    throw imageRewriteError(error);
  }
  if (sameBrief(current, next)) return { notice: "" };
  await persistEditedBrief(supabase, { working, previousHook: current.idea.hook, next });
  try {
    await rememberHandleLogo(supabase, next, handles);
  } catch (error) {
    if (error instanceof LogoDataError || error instanceof HandleDataError) throw new BriefFlowError(error.message);
    throw error;
  }
  return { notice: BRIEF_SAVED_MESSAGE };
}

export async function applyShapeIntent(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    userId: string;
    intent: string;
    rawAnswers: unknown;
    photo?: { bytes: Uint8Array; contentType: string; fileName: string } | null;
    generateImpl?: GenerateFn;
  },
): Promise<{ notice: string; redirectTo?: string }> {
  const { working, handles } = await currentWorking(supabase, input.workspaceId);
  const choices = handles.map(choice);
  let answers = keepKnownHandles(answersForSave(input.rawAnswers, working.answers, scopeOf(working)), choices);
  const step = working.step;

  if (input.intent === "clear-photo") {
    const cleared = { ...answers, ownPhoto: null };
    if (step === "saved") {
      const current = await latestBrief(supabase, working);
      if (current?.ownPhoto) {
        const next = parseCreativeBrief({ ...current, ownPhoto: null });
        if (!next) throw new BriefFlowError(SAVE_MESSAGE);
        if (!sameBrief(current, next)) {
          await persistEditedBrief(supabase, { working, previousHook: current.idea.hook, next });
        }
      }
    }
    await writeWorking(supabase, working, cleared, step);
    return { notice: "" };
  }
  if (input.intent === "photo") {
    if (!input.photo) throw new BriefFlowError("Choose an image first.");
    const previous = answers.ownPhoto?.path ?? "";
    answers = await replacePhoto(supabase, working, answers, input.photo);
    try {
      await writeWorking(supabase, working, answers, step === "saved" ? "details" : step);
    } catch (error) {
      if (answers.ownPhoto) await supabase.storage.from(INSPIRATION_BUCKET).remove([answers.ownPhoto.path]);
      throw error;
    }
    if (previous && previous !== answers.ownPhoto?.path) {
      await supabase.storage.from(INSPIRATION_BUCKET).remove([previous]);
    }
    return { notice: "" };
  }
  if (input.intent === "leave" || input.intent === "add-handle") {
    const keepBrief = input.intent === "add-handle" && step === "saved";
    await writeWorking(supabase, working, answers, keepBrief ? "saved" : step === "saved" ? "details" : step);
    return { notice: "", redirectTo: input.intent === "leave" ? "/ideas" : "/handles" };
  }
  if (input.intent === "compile") {
    await writeWorking(supabase, working, answers, step === "saved" ? "details" : step);
    await compileStored(supabase, input.workspaceId, input.userId, input.generateImpl);
    return { notice: "" };
  }
  if (input.intent === "next" || input.intent === "back" || input.intent === "suggest" || input.intent === "revise") {
    const plan = planMove(step, answers, input.intent, choices);
    if (plan.destination === "compile") {
      await writeWorking(supabase, working, plan.answers, "details");
      await compileStored(supabase, input.workspaceId, input.userId, input.generateImpl);
      return { notice: "" };
    }
    if (plan.destination === "ideas") {
      await writeWorking(supabase, working, plan.answers, step === "saved" ? "handles" : step);
      return { notice: "", redirectTo: "/ideas" };
    }
    const next = plan.step === "saved" ? "details" : plan.step;
    await writeWorking(supabase, working, plan.answers, next);
    return { notice: plan.notice };
  }
  throw new BriefFlowError(SAVE_MESSAGE);
}

// Writes a saved brief from a photo, a short note, and the chosen handles.
// Skips the idea pitch and the shaping questions. The photo is the picture.
export async function savePhotoStartBrief(
  supabase: SupabaseClient,
  input: { workspaceId: string; note: string; handleIds: readonly string[]; photo: UserPhotoChoice },
): Promise<void> {
  const parsed = parsePhotoNote(input.note);
  if ("error" in parsed) throw new BriefFlowError(parsed.error);
  const photo = parseUserPhotoChoice(input.photo, input.workspaceId);
  if (!photo) throw new BriefFlowError(CHOOSE_PHOTO_MESSAGE);
  if (input.handleIds.length === 0) throw new BriefFlowError(PICK_HANDLE_MESSAGE);
  const open = await beginPhotoStartInput(supabase, input.workspaceId);
  let handles: Handle[] = [];
  try {
    handles = await listHandles(supabase, input.workspaceId);
  } catch (error) {
    if (error instanceof HandleDataError) throw new BriefFlowError(error.message);
    throw new BriefFlowError(SAVE_MESSAGE);
  }
  const chosen = input.handleIds.flatMap((id) => {
    const handle = handles.find((item) => item.id === id);
    return handle ? [briefHandleFromProfile(handle)] : [];
  });
  if (chosen.length !== input.handleIds.length) throw new BriefFlowError(HANDLE_MESSAGE);
  const tones = DEFAULT_TONES.filter((tone) =>
    input.handleIds.some((id) => handles.find((handle) => handle.id === id)?.defaultTones.includes(tone)),
  );
  const cleared = await supabase
    .from("post_ideas")
    .update({ picked: false })
    .eq("post_input_id", open.id)
    .eq("workspace_id", input.workspaceId)
    .eq("picked", true)
    .select("id");
  if (cleared.error) throw new BriefFlowError(SAVE_MESSAGE);
  const ideaText = photoStartIdea(parsed.note);
  const set = await supabase
    .from("post_idea_sets")
    .insert({
      workspace_id: input.workspaceId,
      post_input_id: open.id,
      mode: "inspire",
      steer: "",
      notices: "",
      image_count: 0,
      link_count: 0,
    })
    .select("id")
    .single();
  if (set.error || !set.data?.id) throw new BriefFlowError(SAVE_MESSAGE);
  const inserted = await supabase
    .from("post_ideas")
    .insert({
      workspace_id: input.workspaceId,
      post_input_id: open.id,
      set_id: String(set.data.id),
      position: 1,
      title: ideaText.title,
      hook: ideaText.hook,
      reason: ideaText.why,
      source: ideaText.source,
      remix: "",
      picked: true,
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data?.id) throw new BriefFlowError(SAVE_MESSAGE);
  const ideaId = String(inserted.data.id);
  const working = await ensureWorking(supabase, input.workspaceId, {
    id: ideaId,
    title: ideaText.title,
    hook: ideaText.hook,
    why: ideaText.why,
    source: ideaText.source,
    remix: "",
    postInputId: open.id,
  });
  const brief = parseCreativeBrief(
    buildPhotoStartBrief({
      ideaId,
      note: parsed.note,
      handles: chosen,
      photo,
      tones: tones.length > 0 ? tones : [FALLBACK_TONE],
    }),
  );
  if (!brief || !photoStartBriefIsFresh(brief, parsed.note, photo)) throw new BriefFlowError(SAVE_MESSAGE);
  await persistEditedBrief(supabase, { working, previousHook: ideaText.hook, next: brief });
}

function photoStartBriefIsFresh(brief: CreativeBrief, note: string, photo: UserPhotoChoice): boolean {
  const idea = photoStartIdea(note);
  if (brief.idea.source !== PHOTO_START_SOURCE) return false;
  if (brief.idea.title !== idea.title || brief.idea.hook !== idea.hook) return false;
  if (brief.pictureSource !== "user_photo" || !brief.userPhoto) return false;
  if (brief.inspiration.items.length > 0 || brief.inspiration.note !== note) return false;
  if (brief.mustInclude !== note || brief.keyMessage !== note) return false;
  if (brief.angle || brief.visualConcept || brief.pictureDirection || brief.imagePrompt) return false;
  if (brief.userPhoto.shrunkPath !== photo.shrunkPath || brief.userPhoto.originalPath !== photo.originalPath) return false;
  return true;
}
