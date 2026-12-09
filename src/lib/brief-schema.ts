// The creative brief is the structured record of one post.
// Shaping answers are the source of truth for anything the person set.
// A model may fill blanks later. It does not replace a choice they made.
// Zod is not a dependency here. This module is the typed schema.

import { DEFAULT_TONES } from "@/lib/handles";
import {
  DEFAULT_LOGO_CORNER,
  DEFAULT_LOGO_MARGIN,
  DEFAULT_LOGO_SIZE,
  LOGO_CORNERS,
  parseLogoCorner,
  parseLogoMargin,
  parseLogoSize,
  type LogoCorner,
} from "@/lib/logo-copy";
import { SUMMARY_MAX, trimAtBoundary } from "@/lib/style-source";
import { parseUserPhotoChoice, pictureSourceOf, type PictureSource, type UserPhotoChoice } from "@/lib/user-photo";

export const SHAPE_STEPS = ["handles", "tone", "type", "look", "details"] as const;
export type ShapeStep = (typeof SHAPE_STEPS)[number];

export const POST_TYPES = [
  "Single image",
  "Carousel",
  "Text post",
  "Quote or stat card",
  "Story",
  "Meme",
  "Pin",
] as const;

// Shapes the brief can store. Widest first. These are the ratios the platforms use.
// A model that cannot make one of them is given the nearest shape it does accept.
export const PICTURE_ASPECT_RATIOS = ["16:9", "1:1", "4:5", "2:3", "9:16"] as const;

export const LOOKS = [
  "Photo-real",
  "Illustration",
  "3D",
  "Phone-camera style",
  "Minimal type",
  "Brand template",
] as const;

export const GOALS = [
  "Get noticed",
  "Start a conversation",
  "Send people to a link",
  "Sell or sign up",
  "Build community",
  "Share know-how",
  "Just for fun",
] as const;

export const CALLS_TO_ACTION = ["Ask a question", "Link in bio", "Save this", "Comment for the recipe"] as const;

export const LATER_POST_TYPE = "Short video";
export const SUGGESTED_POST_TYPE = "Single image";
export const SUGGESTED_LOOK = "Phone-camera style";
export const FALLBACK_TONE = "Funny";
export const PLAIN_STYLE = "Nothing learned yet. Uses a plain, friendly style.";
export const SUGGEST_MESSAGE = "Suggested from your idea and past posts. Change it if it is not right.";

export const TONE_MAX = 40;
export const TONES_MAX = 8;
export const TEXT_MAX = 280;
export const CTA_MAX = 80;
export const VARIATIONS_MIN = 1;
export const VARIATIONS_MAX = 5;
// Angle is one or two sentences. Key message and visual concept are one sentence each.
// Picture direction is the owner's own words for the picture. Empty on older briefs.
// The picture prompt is the model's text. The stored copy also has one aspect-ratio line.
// imageAspectRatio is empty when the brief uses the first handle's shape for the post type.
export const ANGLE_MAX = 400;
export const KEY_MESSAGE_MAX = 220;
export const VISUAL_CONCEPT_MAX = 280;
export const PICTURE_DIRECTION_MAX = 500;
export const IMAGE_PROMPT_MAX = 1200;
export const IMAGE_PROMPT_STORED_MAX = 1800;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHOTO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export class BriefSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BriefSchemaError";
  }
}

export type OwnPhoto = {
  path: string;
  fileName: string;
  contentType: (typeof PHOTO_TYPES)[number];
};

export type ShapeAnswers = {
  handleIds: string[];
  tones: string[];
  tonesTouched: boolean;
  postType: string;
  postTypeSuggested: boolean;
  look: string;
  lookSuggested: boolean;
  goal: string;
  takeaway: string;
  mustInclude: string;
  callToAction: string;
  timing: string;
  ownPhoto: OwnPhoto | null;
  variations: number;
};

export type BriefIdea = {
  id: string;
  title: string;
  hook: string;
  why: string;
  source: string;
  remix: string;
};

export type BriefPhotoUse = "inspiration" | "likeness" | "exact";

export type BriefInspirationItem = {
  kind: "image" | "link";
  label: string;
  // Set on a photo from What's on your mind. Older briefs have the label only.
  id?: string;
  path?: string;
  contentType?: "image/png" | "image/jpeg" | "image/webp";
  // Missing means Inspiration. exact is stored only so it is never sent.
  use?: BriefPhotoUse;
  // The "I have this person's OK" box. Stored with a Keep likeness choice.
  consent?: boolean;
};

export type BriefInspiration = {
  note: string;
  items: BriefInspirationItem[];
};

export type BriefHandle = {
  id: string;
  name: string;
  platform: string;
  learnedStyle: string;
  wordsToAvoid: string[];
};

// One logo on this post. Null on the brief means "not chosen yet": the first
// handle's usual logo is used when the picture is made. An empty list means none.
export type BriefLogoSlot = {
  source: "library" | "exact";
  logoId: string;
  photoId: string;
  corner: LogoCorner;
  sizePercent: number;
  marginPercent: number;
  saveToLibrary: boolean;
};

export type CreativeBrief = {
  idea: BriefIdea;
  inspiration: BriefInspiration;
  handles: BriefHandle[];
  tones: string[];
  postType: string;
  look: string;
  goal: string;
  takeaway: string;
  mustInclude: string;
  callToAction: string;
  timing: string;
  angle: string;
  keyMessage: string;
  visualConcept: string;
  // The owner's own words for the picture. Empty when they have not written any.
  pictureDirection: string;
  imagePrompt: string;
  // Empty means "use the first selected handle's shape for this post type".
  imageAspectRatio: string;
  ownPhoto: { fileName: string; path: string } | null;
  variations: number;
  // Missing on briefs saved before logos were drawn onto pictures.
  logos?: BriefLogoSlot[] | null;
  // Missing means Make an AI picture, which is the picture every older brief makes.
  pictureSource?: PictureSource;
  userPhoto?: UserPhotoChoice | null;
};

export type ModelBrief = {
  tones: string[];
  postType: string;
  look: string;
  goal: string;
  takeaway: string;
  mustInclude: string;
  callToAction: string;
  timing: string;
  angle: string;
  keyMessage: string;
  visualConcept: string;
  imagePrompt: string;
};

export type MovePlan = {
  destination: "stay" | "ideas" | "compile";
  step: ShapeStep | "saved";
  answers: ShapeAnswers;
  notice: string;
};

type DefaultHandle = { id: string; defaultTones: readonly string[] };

export function emptyAnswers(): ShapeAnswers {
  return {
    handleIds: [],
    tones: [],
    tonesTouched: false,
    postType: "",
    postTypeSuggested: false,
    look: "",
    lookSuggested: false,
    goal: "",
    takeaway: "",
    mustInclude: "",
    callToAction: "",
    timing: "",
    ownPhoto: null,
    variations: VARIATIONS_MIN,
  };
}

// Same cap as the saved summary. A brief version body allows 20,000 characters
// (post_brief_versions_body_size), which holds this on the handles a brief keeps.
export function displayLearnedStyle(value: string): string {
  const text = trimAtBoundary(value.replace(/\s+/g, " ").trim(), SUMMARY_MAX);
  return text || PLAIN_STYLE;
}

// The saved summary on the handle is the learned style the caption prompt uses.
export function briefHandleFromProfile(handle: {
  id: string;
  name: string;
  platform: string;
  learnedSummary: string;
  wordsToAvoid: readonly string[];
}): BriefHandle {
  return {
    id: handle.id,
    name: handle.name,
    platform: handle.platform,
    learnedStyle: handle.learnedSummary,
    wordsToAvoid: [...handle.wordsToAvoid],
  };
}

export function isShapeStep(value: string): value is ShapeStep {
  return (SHAPE_STEPS as readonly string[]).includes(value);
}

function oneLine(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return Array.from(value.replace(/\s+/g, " ").trim()).slice(0, max).join("");
}

function oneOf(value: string, allowed: readonly string[]): string {
  return allowed.includes(value) ? value : "";
}

function toneList(value: unknown, strict: boolean): string[] {
  if (!Array.isArray(value)) {
    if (strict) throw new BriefSchemaError("tones");
    return [];
  }
  if (strict && value.length > TONES_MAX) throw new BriefSchemaError("tones");
  const tones: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") {
      if (strict) throw new BriefSchemaError("tones");
      continue;
    }
    const tone = Array.from(item.replace(/\s+/g, " ").trim()).slice(0, TONE_MAX).join("");
    if (!tone) continue;
    if (strict && item.replace(/\s+/g, " ").trim().length > TONE_MAX) throw new BriefSchemaError("tones");
    if (!tones.some((existing) => existing.toLowerCase() === tone.toLowerCase())) tones.push(tone);
    if (tones.length >= TONES_MAX) break;
  }
  return tones;
}

function ownPhoto(value: unknown, scope?: { workspaceId: string; postInputId: string }): OwnPhoto | null {
  if (!value || typeof value !== "object") return null;
  const row = value as { path?: unknown; fileName?: unknown; contentType?: unknown };
  const path = typeof row.path === "string" ? row.path : "";
  const fileName = oneLine(row.fileName, 120);
  const contentType = typeof row.contentType === "string" ? row.contentType : "";
  if (!fileName || !(PHOTO_TYPES as readonly string[]).includes(contentType)) return null;
  const parts = path.split("/");
  if (parts.length !== 3 || parts.some((part) => !part || part === "." || part === "..")) return null;
  if (!UUID.test(parts[0]) || !UUID.test(parts[1])) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(parts[2])) return null;
  if (scope && (parts[0] !== scope.workspaceId || parts[1] !== scope.postInputId)) return null;
  return { path, fileName, contentType: contentType as OwnPhoto["contentType"] };
}

export function parseStoredAnswers(
  value: unknown,
  scope?: { workspaceId: string; postInputId: string },
): ShapeAnswers {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const postType = oneOf(oneLine(row.postType, 40), POST_TYPES);
  const look = oneOf(oneLine(row.look, 40), LOOKS);
  const variations = Number(row.variations);
  const ids = Array.isArray(row.handleIds) ? row.handleIds : [];
  return {
    handleIds: ids.filter((id): id is string => typeof id === "string" && UUID.test(id)).slice(0, 20),
    tones: toneList(row.tones, false),
    tonesTouched: row.tonesTouched === true,
    postType,
    postTypeSuggested: postType === SUGGESTED_POST_TYPE && row.postTypeSuggested === true,
    look,
    lookSuggested: look === SUGGESTED_LOOK && row.lookSuggested === true,
    goal: oneOf(oneLine(row.goal, 40), GOALS),
    takeaway: oneLine(row.takeaway, TEXT_MAX),
    mustInclude: oneLine(row.mustInclude, TEXT_MAX),
    callToAction: oneLine(row.callToAction, CTA_MAX),
    timing: oneLine(row.timing, TEXT_MAX),
    ownPhoto: ownPhoto(row.ownPhoto, scope),
    variations:
      Number.isInteger(variations) && variations >= VARIATIONS_MIN && variations <= VARIATIONS_MAX
        ? variations
        : VARIATIONS_MIN,
  };
}

export function keepKnownHandles(answers: ShapeAnswers, handles: readonly { id: string }[]): ShapeAnswers {
  const known = new Set(handles.map((handle) => handle.id));
  return { ...answers, handleIds: answers.handleIds.filter((id) => known.has(id)) };
}

export function answersForSave(raw: unknown, stored: ShapeAnswers, scope: { workspaceId: string; postInputId: string }): ShapeAnswers {
  const parsed = parseStoredAnswers(raw, scope);
  return { ...parsed, ownPhoto: stored.ownPhoto };
}

function jsonValue(reply: string): unknown {
  const fenced = reply.replace(/```(?:json)?/gi, "").trim();
  const marks = ["{", "["].map((mark) => fenced.indexOf(mark)).filter((index) => index >= 0);
  const start = marks.length > 0 ? Math.min(...marks) : -1;
  const end = Math.max(fenced.lastIndexOf("}"), fenced.lastIndexOf("]"));
  if (start < 0 || end <= start) throw new BriefSchemaError("json");
  try {
    return JSON.parse(fenced.slice(start, end + 1));
  } catch {
    throw new BriefSchemaError("json");
  }
}

function exactText(value: unknown, max: number): string {
  if (typeof value !== "string") throw new BriefSchemaError("text");
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (Array.from(trimmed).length > max) throw new BriefSchemaError("text");
  return trimmed;
}

function exactChoice(value: unknown, allowed: readonly string[]): string {
  const text = exactText(value, 40);
  if (text && !allowed.includes(text)) throw new BriefSchemaError("choice");
  return text;
}

const MODEL_FIELDS = [
  "tones",
  "postType",
  "look",
  "goal",
  "takeaway",
  "mustInclude",
  "callToAction",
  "timing",
  "angle",
  "keyMessage",
  "visualConcept",
  "imagePrompt",
] as const;

function requiredLine(value: unknown, max: number): string {
  const text = exactText(value, max);
  if (!text) throw new BriefSchemaError("text");
  return text;
}

export function parseModelBrief(reply: string): ModelBrief {
  const parsed = jsonValue(reply);
  const row =
    parsed && typeof parsed === "object" && !Array.isArray(parsed) && "tones" in parsed
      ? (parsed as Record<string, unknown>)
      : parsed && typeof parsed === "object" && !Array.isArray(parsed) && (parsed as { brief?: unknown }).brief
        ? ((parsed as { brief: unknown }).brief as Record<string, unknown>)
        : null;
  if (!row || typeof row !== "object" || Array.isArray(row)) throw new BriefSchemaError("shape");
  const fields = row as Record<string, unknown>;
  if (MODEL_FIELDS.some((key) => !(key in fields))) throw new BriefSchemaError("shape");
  return {
    tones: toneList(fields.tones, true),
    postType: exactChoice(fields.postType, POST_TYPES),
    look: exactChoice(fields.look, LOOKS),
    goal: exactChoice(fields.goal, GOALS),
    takeaway: exactText(fields.takeaway, TEXT_MAX),
    mustInclude: exactText(fields.mustInclude, TEXT_MAX),
    callToAction: exactText(fields.callToAction, CTA_MAX),
    timing: exactText(fields.timing, TEXT_MAX),
    angle: requiredLine(fields.angle, ANGLE_MAX),
    keyMessage: requiredLine(fields.keyMessage, KEY_MESSAGE_MAX),
    visualConcept: requiredLine(fields.visualConcept, VISUAL_CONCEPT_MAX),
    imagePrompt: requiredLine(fields.imagePrompt, IMAGE_PROMPT_MAX),
  };
}

export function parseImagePrompt(reply: string): string {
  const parsed = jsonValue(reply);
  const row =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as { imagePrompt?: unknown; brief?: { imagePrompt?: unknown } })
      : null;
  if (!row) throw new BriefSchemaError("shape");
  const value = "imagePrompt" in row ? row.imagePrompt : row.brief?.imagePrompt;
  return requiredLine(value, IMAGE_PROMPT_MAX);
}

export function withToneDefaults(answers: ShapeAnswers, handles: readonly DefaultHandle[]): ShapeAnswers {
  if (answers.tonesTouched) return answers;
  const chosen = new Set(answers.handleIds);
  const tones = DEFAULT_TONES.filter((tone) =>
    handles.some((handle) => chosen.has(handle.id) && handle.defaultTones.includes(tone)),
  );
  if (tones.length === 0) return answers;
  return { ...answers, tones: [...tones], tonesTouched: true };
}

export function suggestAnswers(step: ShapeStep, answers: ShapeAnswers, handles: readonly DefaultHandle[]): ShapeAnswers {
  if (step === "handles") return { ...answers, handleIds: handles.slice(0, 2).map((handle) => handle.id) };
  if (step === "tone") {
    const seeded = withToneDefaults({ ...answers, tones: [], tonesTouched: false }, handles);
    if (seeded.tones.length > 0) return { ...seeded, tonesTouched: true };
    return { ...answers, tones: [FALLBACK_TONE], tonesTouched: true };
  }
  if (step === "type") return { ...answers, postType: SUGGESTED_POST_TYPE, postTypeSuggested: true };
  if (step === "look") return { ...answers, look: SUGGESTED_LOOK, lookSuggested: true };
  return answers;
}

export function addCustomTone(answers: ShapeAnswers, word: string): { answers: ShapeAnswers; error: string } {
  const cleaned = word.replace(/\s+/g, " ").trim();
  if (!cleaned) return { answers, error: "" };
  if (Array.from(cleaned).length > TONE_MAX) return { answers, error: `Keep that word to ${TONE_MAX} characters or fewer.` };
  const known = [...DEFAULT_TONES, ...answers.tones].find((tone) => tone.toLowerCase() === cleaned.toLowerCase());
  const tone = known ?? cleaned;
  if (answers.tones.includes(tone)) return { answers, error: "" };
  if (answers.tones.length >= TONES_MAX) return { answers, error: `You can pick up to ${TONES_MAX} tones.` };
  return { answers: { ...answers, tones: [...answers.tones, tone], tonesTouched: true }, error: "" };
}

export function toggleTone(answers: ShapeAnswers, tone: string): ShapeAnswers {
  const tones = answers.tones.includes(tone) ? answers.tones.filter((item) => item !== tone) : [...answers.tones, tone];
  if (tones.length > TONES_MAX) return answers;
  return { ...answers, tones, tonesTouched: true };
}

export function planMove(
  step: ShapeStep | "saved",
  answers: ShapeAnswers,
  intent: "next" | "back" | "suggest" | "revise",
  handles: readonly DefaultHandle[],
): MovePlan {
  if (intent === "revise") return { destination: "stay", step: "details", answers, notice: "" };
  if (step === "saved") return { destination: "stay", step: "saved", answers, notice: "" };
  if (intent === "suggest") {
    if (step === "details") return { destination: "stay", step, answers, notice: "" };
    return { destination: "stay", step, answers: suggestAnswers(step, answers, handles), notice: SUGGEST_MESSAGE };
  }
  if (intent === "back") {
    const index = SHAPE_STEPS.indexOf(step);
    if (index <= 0) return { destination: "ideas", step, answers, notice: "" };
    return { destination: "stay", step: SHAPE_STEPS[index - 1], answers, notice: "" };
  }
  if (step === "details") return { destination: "compile", step, answers, notice: "" };
  const seeded = step === "handles" ? withToneDefaults(answers, handles) : answers;
  return { destination: "stay", step: SHAPE_STEPS[SHAPE_STEPS.indexOf(step) + 1], answers: seeded, notice: "" };
}

export function mergeBrief(input: {
  idea: BriefIdea;
  inspiration: BriefInspiration;
  handles: readonly BriefHandle[];
  answers: ShapeAnswers;
  model: ModelBrief;
  // Carried from an earlier brief version. The model does not write this.
  pictureDirection?: string;
}): CreativeBrief {
  const answers = input.answers;
  const model = input.model;
  const text = (chosen: string, filled: string) => chosen || filled;
  return {
    idea: input.idea,
    inspiration: {
      note: input.inspiration.note,
      items: input.inspiration.items.map((item) => ({ ...item })),
    },
    handles: input.handles.map((handle) => ({
      id: handle.id,
      name: handle.name,
      platform: handle.platform,
      learnedStyle: displayLearnedStyle(handle.learnedStyle),
      wordsToAvoid: handle.wordsToAvoid.map((word) => oneLine(word, 40)).filter(Boolean).slice(0, 20),
    })),
    tones: answers.tonesTouched ? answers.tones : model.tones,
    postType: answers.postType || model.postType,
    look: answers.look || model.look,
    goal: answers.goal || model.goal,
    takeaway: text(answers.takeaway, model.takeaway),
    mustInclude: text(answers.mustInclude, model.mustInclude),
    callToAction: text(answers.callToAction, model.callToAction),
    timing: text(answers.timing, model.timing),
    angle: model.angle,
    keyMessage: model.keyMessage,
    visualConcept: model.visualConcept,
    pictureDirection: oneLine(input.pictureDirection ?? "", PICTURE_DIRECTION_MAX),
    imagePrompt: model.imagePrompt,
    imageAspectRatio: "",
    ownPhoto: answers.ownPhoto ? { fileName: answers.ownPhoto.fileName, path: answers.ownPhoto.path } : null,
    variations: answers.variations,
    pictureSource: "ai",
    userPhoto: null,
  };
}

function briefText(value: unknown, max: number): string {
  return oneLine(value, max);
}

function storedImageAspect(value: unknown): string {
  const text = briefText(value, 8);
  return (PICTURE_ASPECT_RATIOS as readonly string[]).includes(text) ? text : "";
}

function briefPhoto(value: unknown): { fileName: string; path: string } | null {
  if (!value || typeof value !== "object") return null;
  const row = value as { path?: unknown; fileName?: unknown };
  const path = typeof row.path === "string" ? row.path : "";
  const fileName = oneLine(row.fileName, 120);
  const parts = path.split("/");
  if (!fileName || parts.length !== 3 || parts.some((part) => !part || part === "." || part === "..")) return null;
  if (!UUID.test(parts[0]) || !UUID.test(parts[1])) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(parts[2])) return null;
  return { fileName, path };
}

function inspirationItem(value: unknown): BriefInspirationItem | null {
  if (!value || typeof value !== "object") return null;
  const entry = value as Record<string, unknown>;
  if (entry.kind !== "image" && entry.kind !== "link") return null;
  const label = briefText(entry.label, 200);
  if (!label) return null;
  if (entry.kind === "link") return { kind: "link", label };
  const item: BriefInspirationItem = { kind: "image", label };
  const id = typeof entry.id === "string" && UUID.test(entry.id) ? entry.id : "";
  const photo = briefPhoto({ path: entry.path, fileName: label });
  const contentType =
    entry.contentType === "image/png" || entry.contentType === "image/jpeg" || entry.contentType === "image/webp"
      ? entry.contentType
      : "";
  const use = entry.use === "inspiration" || entry.use === "likeness" || entry.use === "exact" ? entry.use : "";
  if (id && photo && contentType) {
    item.id = id;
    item.path = photo.path;
    item.contentType = contentType;
    if (use) item.use = use;
    if (use === "likeness") item.consent = entry.consent === true;
  }
  return item;
}

export function parseBriefLogos(value: unknown): BriefLogoSlot[] | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  const slots: BriefLogoSlot[] = [];
  const used = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object" || slots.length >= 4) continue;
    const row = item as Record<string, unknown>;
    const source = row.source === "exact" ? "exact" : row.source === "library" ? "library" : "";
    if (!source) continue;
    const logoId = typeof row.logoId === "string" && UUID.test(row.logoId) ? row.logoId : "";
    const photoId = typeof row.photoId === "string" && UUID.test(row.photoId) ? row.photoId : "";
    if (source === "library" && !logoId) continue;
    if (source === "exact" && !photoId) continue;
    let corner: LogoCorner = DEFAULT_LOGO_CORNER;
    let sizePercent = DEFAULT_LOGO_SIZE;
    let marginPercent = DEFAULT_LOGO_MARGIN;
    try {
      corner = parseLogoCorner(typeof row.corner === "string" ? row.corner : "");
      sizePercent = parseLogoSize(Number(row.sizePercent));
      marginPercent = parseLogoMargin(Number(row.marginPercent));
    } catch {
      continue;
    }
    if (used.has(corner) || !(LOGO_CORNERS as readonly string[]).includes(corner)) continue;
    used.add(corner);
    slots.push({
      source,
      logoId: source === "library" ? logoId : "",
      photoId: source === "exact" ? photoId : "",
      corner,
      sizePercent,
      marginPercent,
      saveToLibrary: source === "exact" && row.saveToLibrary === true,
    });
  }
  return slots;
}

export function parseCreativeBrief(value: unknown): CreativeBrief | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const idea = row.idea && typeof row.idea === "object" ? (row.idea as Record<string, unknown>) : null;
  const inspiration =
    row.inspiration && typeof row.inspiration === "object" ? (row.inspiration as Record<string, unknown>) : null;
  if (!idea || !inspiration) return null;
  const title = briefText(idea.title, 120);
  const hook = briefText(idea.hook, 280);
  const id = typeof idea.id === "string" && UUID.test(idea.id) ? idea.id : "";
  if (!id || !title || !hook) return null;
  const items = Array.isArray(inspiration.items) ? inspiration.items : [];
  const handles = Array.isArray(row.handles) ? row.handles : [];
  const parsedHandles: BriefHandle[] = [];
  for (const item of handles) {
    if (!item || typeof item !== "object") return null;
    const handle = item as Record<string, unknown>;
    const handleId = typeof handle.id === "string" && UUID.test(handle.id) ? handle.id : "";
    const name = briefText(handle.name, 80);
    const platform = briefText(handle.platform, 40);
    if (!handleId || !name || !platform) return null;
    const avoid = Array.isArray(handle.wordsToAvoid) ? handle.wordsToAvoid : [];
    parsedHandles.push({
      id: handleId,
      name,
      platform,
      learnedStyle: displayLearnedStyle(typeof handle.learnedStyle === "string" ? handle.learnedStyle : ""),
      wordsToAvoid: avoid.filter((word): word is string => typeof word === "string").map((word) => oneLine(word, 40)).filter(Boolean).slice(0, 20),
    });
  }
  const variations = Number(row.variations);
  return {
    idea: {
      id,
      title,
      hook,
      why: briefText(idea.why, 400),
      source: briefText(idea.source, 80),
      remix: briefText(idea.remix, 280),
    },
    inspiration: {
      note: briefText(inspiration.note, 2000),
      items: items.flatMap((item) => {
        const parsed = inspirationItem(item);
        return parsed ? [parsed] : [];
      }),
    },
    handles: parsedHandles,
    tones: toneList(row.tones, false),
    postType: oneOf(briefText(row.postType, 40), POST_TYPES),
    look: oneOf(briefText(row.look, 40), LOOKS),
    goal: oneOf(briefText(row.goal, 40), GOALS),
    takeaway: briefText(row.takeaway, TEXT_MAX),
    mustInclude: briefText(row.mustInclude, TEXT_MAX),
    callToAction: briefText(row.callToAction, CTA_MAX),
    timing: briefText(row.timing, TEXT_MAX),
    angle: briefText(row.angle, ANGLE_MAX),
    keyMessage: briefText(row.keyMessage, KEY_MESSAGE_MAX),
    visualConcept: briefText(row.visualConcept, VISUAL_CONCEPT_MAX),
    pictureDirection: briefText(row.pictureDirection, PICTURE_DIRECTION_MAX),
    imagePrompt: briefText(row.imagePrompt, IMAGE_PROMPT_STORED_MAX),
    imageAspectRatio: storedImageAspect(row.imageAspectRatio),
    ownPhoto: briefPhoto(row.ownPhoto),
    logos: "logos" in row ? parseBriefLogos(row.logos) : null,
    pictureSource: pictureSourceOf(row.pictureSource),
    userPhoto: pictureSourceOf(row.pictureSource) === "user_photo" ? parseUserPhotoChoice(row.userPhoto) : null,
    variations:
      Number.isInteger(variations) && variations >= VARIATIONS_MIN && variations <= VARIATIONS_MAX
        ? variations
        : VARIATIONS_MIN,
  };
}
