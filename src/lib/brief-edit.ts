// Edits to a saved brief. A change is stored as a new version.
// This module does not write to the database and does not call a model.
// One version is one caption per handle, plus one image.
// Captions use the top text row. The picture uses the tier on Admin.
// That tier is best unless an app admin switches it to standard.
// Maximum = versions × (handles × top text ceiling + one picture ceiling).
// A small rewrite of the picture prompt is not part of that maximum.

import {
  ANGLE_MAX,
  CTA_MAX,
  GOALS,
  KEY_MESSAGE_MAX,
  LATER_POST_TYPE,
  LOOKS,
  PICTURE_ASPECT_RATIOS,
  PICTURE_DIRECTION_MAX,
  POST_TYPES,
  TEXT_MAX,
  TONE_MAX,
  TONES_MAX,
  VARIATIONS_MAX,
  VARIATIONS_MIN,
  VISUAL_CONCEPT_MAX,
  displayLearnedStyle,
  parseBriefLogos,
  parseCreativeBrief,
  type BriefLogoSlot,
  type CreativeBrief,
  type ShapeAnswers,
} from "@/lib/brief-schema";
import { applyPhotoUses } from "@/lib/reference-photos";
import { parseUserPhotoChoice, pictureSourceOf, type UserPhotoChoice } from "@/lib/user-photo";
import { formatUsd } from "@/lib/workspace-choice";
import {
  ANGLE_LONG_MESSAGE,
  CTA_LONG_MESSAGE,
  GOAL_MESSAGE,
  HANDLE_MESSAGE,
  HOOK_LONG_MESSAGE,
  HOOK_REQUIRED_MESSAGE,
  KEY_MESSAGE_LONG_MESSAGE,
  LATER_TYPE_MESSAGE,
  LOOK_MESSAGE,
  PICTURE_DIRECTION_LONG_MESSAGE,
  PICTURE_SHAPE_MESSAGE,
  POST_TYPE_MESSAGE,
  SAVE_MESSAGE,
  TEXT_LONG_MESSAGE,
  TONE_LONG_MESSAGE,
  TONES_LONG_MESSAGE,
  VISUAL_LONG_MESSAGE,
} from "@/lib/brief-view";

const HOOK_MAX = 280;
const HANDLES_MAX = 20;

export const CAPTION_COST_ROW = { assetType: "text" as const, qualityTier: "best" as const };
export const IMAGE_COST_ROW = { assetType: "image" as const, qualityTier: "best" as const };

export type CostCeilings = {
  captionUsd: number;
  imageUsd: number;
};

export type PostEstimate = {
  perVersionUsd: number;
  totalUsd: number;
};

export type BriefHandleChoice = {
  id: string;
  name: string;
  platform: string;
  learnedStyle: string;
  wordsToAvoid: readonly string[];
};

export type BriefEdit = {
  hook: string;
  tones: readonly string[];
  goal: string;
  takeaway: string;
  handleIds: readonly string[];
  postType: string;
  look: string;
  mustInclude: string;
  callToAction: string;
  angle: string;
  keyMessage: string;
  visualConcept: string;
  // Absent on an older edit payload. Empty uses the first handle's shape.
  imageAspectRatio?: string;
  // Absent on an older edit payload. The current direction is kept.
  pictureDirection?: string;
  // Absent when the brief has no photo choice yet. Each id is one uploaded photo.
  photoUses?: readonly { id: string; use: "inspiration" | "likeness" | "exact"; consent: boolean }[];
  // Absent when the logo picker was not changed. Null is not sent.
  logos?: BriefLogoSlot[] | null;
  // Absent keeps the picture choice already saved on the brief.
  pictureSource?: "ai" | "user_photo";
  userPhoto?: UserPhotoChoice | null;
};

export function estimatePostCost(ceilings: CostCeilings, variations: number, handleCount: number): PostEstimate | null {
  if (!money(ceilings.captionUsd) || !money(ceilings.imageUsd)) return null;
  if (!Number.isInteger(handleCount) || handleCount < 0 || handleCount > HANDLES_MAX) return null;
  const versions =
    Number.isInteger(variations) && variations >= VARIATIONS_MIN && variations <= VARIATIONS_MAX
      ? variations
      : VARIATIONS_MIN;
  const perVersion = handleCount * micros(ceilings.captionUsd) + micros(ceilings.imageUsd);
  return { perVersionUsd: perVersion / 1_000_000, totalUsd: (perVersion * versions) / 1_000_000 };
}

export function overMonthlyBudget(totalUsd: number, capUsd: number, spendUsd: number): boolean {
  if (!money(totalUsd) || !money(capUsd) || !money(spendUsd)) return false;
  const left = Math.max(micros(capUsd) - micros(spendUsd), 0);
  return micros(totalUsd) > left;
}

export function costSentence(variations: number, handleCount: number): string {
  const versions = `${variations} version${variations === 1 ? "" : "s"}`;
  const handles = `${handleCount} handle${handleCount === 1 ? "" : "s"}`;
  return `${versions} × (${handles} × caption + 1 image).`;
}

export function captionOnlyCostSentence(variations: number, handleCount: number): string {
  const versions = `${variations} version${variations === 1 ? "" : "s"}`;
  const handles = `${handleCount} handle${handleCount === 1 ? "" : "s"}`;
  return `${versions} × (${handles} × caption). No picture cost.`;
}

/** Caption ceilings only. A photo post does not reserve or charge a picture cost. */
export function estimateCaptionOnlyCost(captionUsd: number, variations: number, handleCount: number): PostEstimate | null {
  return estimatePostCost({ captionUsd, imageUsd: 0 }, variations, handleCount);
}

// The big number is a ceiling: the most one caption plus one image can cost,
// times the number of versions. One version says "per version". More than one
// version shows the total ceiling for all of them.
export function ceilingHeading(estimate: PostEstimate): string {
  const amount = formatUsd(estimate.totalUsd);
  if (micros(estimate.totalUsd) === micros(estimate.perVersionUsd)) return `Up to ${amount} per version`;
  return `Up to ${amount}`;
}

// How many logged calls of each kind are needed before a typical price is shown.
export const TYPICAL_MIN_EACH = 3;
// The page looks at this many of the workspace's newest logged calls.
export const TYPICAL_SAMPLE_MAX = 200;
// Calls older than this are left out of the typical price.
export const TYPICAL_WINDOW_DAYS = 30;

export type LoggedCall = {
  costUsd: number;
  // Null is a text call. A number is an image call, including zero when the
  // image model returned no picture. That matches how the gateway logs them.
  imageCount: number | null;
  refused?: boolean;
};

// Average recent text cost times the handles, plus average recent image cost.
// That is one caption per handle and one image, which is one version.
// Returns null until both kinds have enough calls. Refused calls are left out.
// The caller already limited the list to the window.
export function typicalPerVersionUsd(calls: readonly LoggedCall[], handleCount: number): number | null {
  if (!Number.isInteger(handleCount) || handleCount < 0 || handleCount > HANDLES_MAX) return null;
  const keptCalls = calls.filter((call) => call.refused !== true && money(call.costUsd));
  const text = keptCalls.filter((call) => call.imageCount === null).map((call) => micros(call.costUsd));
  const images = keptCalls.filter((call) => typeof call.imageCount === "number").map((call) => micros(call.costUsd));
  if (text.length < TYPICAL_MIN_EACH || images.length < TYPICAL_MIN_EACH) return null;
  const average = (values: number[]) => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  return (average(text) * handleCount + average(images)) / 1_000_000;
}

export function typicalLine(perVersionUsd: number): string {
  return `Typically about ${formatUsd(perVersionUsd)} per version`;
}

export function readBriefEdit(value: unknown): BriefEdit | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!Array.isArray(row.tones) || !Array.isArray(row.handleIds)) return null;
  if (row.tones.some((tone) => typeof tone !== "string")) return null;
  if (row.handleIds.some((id) => typeof id !== "string")) return null;
  const text = [
    "hook",
    "goal",
    "takeaway",
    "postType",
    "look",
    "mustInclude",
    "callToAction",
    "angle",
    "keyMessage",
    "visualConcept",
  ] as const;
  if (text.some((key) => typeof row[key] !== "string")) return null;
  if ("imageAspectRatio" in row && typeof row.imageAspectRatio !== "string") return null;
  if ("pictureDirection" in row && typeof row.pictureDirection !== "string") return null;
  const photoUses = readPhotoUses(row.photoUses);
  if (photoUses === null) return null;
  const logos = readLogos(row.logos);
  if (logos === null) return null;
  return {
    hook: row.hook as string,
    tones: row.tones as string[],
    goal: row.goal as string,
    takeaway: row.takeaway as string,
    handleIds: row.handleIds as string[],
    postType: row.postType as string,
    look: row.look as string,
    mustInclude: row.mustInclude as string,
    callToAction: row.callToAction as string,
    angle: row.angle as string,
    keyMessage: row.keyMessage as string,
    visualConcept: row.visualConcept as string,
    ...("imageAspectRatio" in row ? { imageAspectRatio: row.imageAspectRatio as string } : {}),
    ...("pictureDirection" in row ? { pictureDirection: row.pictureDirection as string } : {}),
    ...(photoUses ? { photoUses } : {}),
    ...(logos ? { logos } : {}),
  };
}

function readLogos(value: unknown): BriefEdit["logos"] | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return null;
  return parseBriefLogos(value) ?? [];
}

const PHOTO_USE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readPhotoUses(value: unknown): BriefEdit["photoUses"] | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return null;
  const uses: { id: string; use: "inspiration" | "likeness" | "exact"; consent: boolean }[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const row = item as { id?: unknown; use?: unknown; consent?: unknown };
    if (typeof row.id !== "string" || !PHOTO_USE_ID.test(row.id)) return null;
    if (row.use !== "inspiration" && row.use !== "likeness" && row.use !== "exact") return null;
    uses.push({ id: row.id, use: row.use, consent: row.consent === true });
  }
  return uses;
}

export function editBrief(
  current: CreativeBrief,
  edit: BriefEdit,
  handles: readonly BriefHandleChoice[],
): { brief: CreativeBrief } | { error: string } {
  const hook = strictLine(edit.hook, HOOK_MAX, HOOK_LONG_MESSAGE);
  if ("error" in hook) return hook;
  if (!hook.text) return { error: HOOK_REQUIRED_MESSAGE };
  const tones = strictTones(edit.tones);
  if ("error" in tones) return tones;
  const goal = choice(edit.goal, GOALS, GOAL_MESSAGE);
  if ("error" in goal) return goal;
  const postType = postTypeOf(edit.postType);
  if ("error" in postType) return postType;
  const look = choice(edit.look, LOOKS, LOOK_MESSAGE);
  if ("error" in look) return look;
  const takeaway = strictLine(edit.takeaway, TEXT_MAX, TEXT_LONG_MESSAGE);
  if ("error" in takeaway) return takeaway;
  const mustInclude = strictLine(edit.mustInclude, TEXT_MAX, TEXT_LONG_MESSAGE);
  if ("error" in mustInclude) return mustInclude;
  const callToAction = strictLine(edit.callToAction, CTA_MAX, CTA_LONG_MESSAGE);
  if ("error" in callToAction) return callToAction;
  const angle = strictLine(edit.angle, ANGLE_MAX, ANGLE_LONG_MESSAGE);
  if ("error" in angle) return angle;
  const keyMessage = strictLine(edit.keyMessage, KEY_MESSAGE_MAX, KEY_MESSAGE_LONG_MESSAGE);
  if ("error" in keyMessage) return keyMessage;
  const visualConcept = strictLine(edit.visualConcept, VISUAL_CONCEPT_MAX, VISUAL_LONG_MESSAGE);
  if ("error" in visualConcept) return visualConcept;
  const pictureDirection = pictureDirectionOf(edit.pictureDirection, current.pictureDirection ?? "");
  if ("error" in pictureDirection) return pictureDirection;
  const imageAspectRatio = pictureShapeOf(edit.imageAspectRatio, current.imageAspectRatio ?? "");
  if ("error" in imageAspectRatio) return imageAspectRatio;
  const inspirationItems = applyPhotoUses(current.inspiration.items, edit.photoUses);
  if ("error" in inspirationItems) return inspirationItems;
  if (edit.handleIds.length > HANDLES_MAX) return { error: HANDLE_MESSAGE };
  const known = new Map(handles.map((handle) => [handle.id, handle]));
  const chosen: BriefHandleChoice[] = [];
  for (const id of edit.handleIds) {
    const handle = known.get(id);
    if (!handle) return { error: HANDLE_MESSAGE };
    if (!chosen.some((item) => item.id === id)) chosen.push(handle);
  }
  const brief: CreativeBrief = {
    idea: { ...current.idea, hook: hook.text },
    inspiration: {
      note: current.inspiration.note,
      items: inspirationItems.items,
    },
    handles: chosen.map((handle) => ({
      id: handle.id,
      name: handle.name,
      platform: handle.platform,
      learnedStyle: displayLearnedStyle(handle.learnedStyle),
      wordsToAvoid: handle.wordsToAvoid.map((word) => word.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 20),
    })),
    tones: tones.tones,
    postType: postType.text,
    look: look.text,
    goal: goal.text,
    takeaway: takeaway.text,
    mustInclude: mustInclude.text,
    callToAction: callToAction.text,
    timing: current.timing,
    angle: angle.text,
    keyMessage: keyMessage.text,
    visualConcept: visualConcept.text,
    pictureDirection: pictureDirection.text,
    imagePrompt: current.imagePrompt,
    imageAspectRatio: imageAspectRatio.text,
    ownPhoto: current.ownPhoto ? { fileName: current.ownPhoto.fileName, path: current.ownPhoto.path } : null,
    variations: current.variations,
    logos: edit.logos === undefined ? (current.logos ?? null) : edit.logos,
    pictureSource: edit.pictureSource ?? pictureSourceOf(current.pictureSource),
    userPhoto:
      edit.pictureSource === "ai"
        ? null
        : edit.userPhoto !== undefined
          ? edit.userPhoto
          : pictureSourceOf(current.pictureSource) === "user_photo"
            ? parseUserPhotoChoice(current.userPhoto)
            : null,
  };
  const parsed = parseCreativeBrief(brief);
  if (!parsed || !kept(parsed, brief)) return { error: SAVE_MESSAGE };
  return { brief: parsed };
}

export function answersFromBrief(stored: ShapeAnswers, brief: CreativeBrief): ShapeAnswers {
  return {
    ...stored,
    handleIds: brief.handles.map((handle) => handle.id),
    tones: [...brief.tones],
    tonesTouched: true,
    postType: brief.postType,
    postTypeSuggested: false,
    look: brief.look,
    lookSuggested: false,
    goal: brief.goal,
    takeaway: brief.takeaway,
    mustInclude: brief.mustInclude,
    callToAction: brief.callToAction,
  };
}

export function sameBrief(left: CreativeBrief, right: CreativeBrief): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function inspirationKey(brief: CreativeBrief): string {
  return brief.inspiration.items
    .map((item) =>
      [item.kind, item.label, item.id ?? "", item.path ?? "", item.contentType ?? "", item.use ?? "", item.consent === true ? "1" : "0"].join(":"),
    )
    .join("\n");
}

function kept(parsed: CreativeBrief, expected: CreativeBrief): boolean {
  const photo = (brief: CreativeBrief) => brief.ownPhoto?.path ?? "";
  const handles = (brief: CreativeBrief) => brief.handles.map((handle) => `${handle.id}:${handle.learnedStyle}:${handle.wordsToAvoid.join(",")}`).join("\n");
  return (
    parsed.idea.id === expected.idea.id &&
    parsed.idea.title === expected.idea.title &&
    parsed.idea.hook === expected.idea.hook &&
    parsed.tones.join("\n") === expected.tones.join("\n") &&
    parsed.postType === expected.postType &&
    parsed.look === expected.look &&
    parsed.goal === expected.goal &&
    parsed.takeaway === expected.takeaway &&
    parsed.mustInclude === expected.mustInclude &&
    parsed.callToAction === expected.callToAction &&
    parsed.timing === expected.timing &&
    parsed.angle === expected.angle &&
    parsed.keyMessage === expected.keyMessage &&
    parsed.visualConcept === expected.visualConcept &&
    parsed.pictureDirection === expected.pictureDirection &&
    parsed.imagePrompt === expected.imagePrompt &&
    parsed.imageAspectRatio === expected.imageAspectRatio &&
    parsed.variations === expected.variations &&
    parsed.inspiration.note === expected.inspiration.note &&
    inspirationKey(parsed) === inspirationKey(expected) &&
    photo(parsed) === photo(expected) &&
    handles(parsed) === handles(expected) &&
    JSON.stringify(parsed.logos ?? null) === JSON.stringify(expected.logos ?? null) &&
    pictureSourceOf(parsed.pictureSource) === pictureSourceOf(expected.pictureSource) &&
    JSON.stringify(parsed.userPhoto ?? null) === JSON.stringify(expected.userPhoto ?? null)
  );
}

function money(value: number): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function micros(value: number): number {
  return Math.round(value * 1_000_000);
}

function strictLine(value: string, max: number, tooLong: string): { text: string } | { error: string } {
  const text = value.replace(/\s+/g, " ").trim();
  if (Array.from(text).length > max) return { error: tooLong };
  return { text };
}

function choice(value: string, allowed: readonly string[], message: string): { text: string } | { error: string } {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return { text: "" };
  if (!allowed.includes(text)) return { error: message };
  return { text };
}

function pictureDirectionOf(value: string | undefined, current: string): { text: string } | { error: string } {
  if (value === undefined) return { text: current };
  return strictLine(value, PICTURE_DIRECTION_MAX, PICTURE_DIRECTION_LONG_MESSAGE);
}

function pictureShapeOf(value: string | undefined, current: string): { text: string } | { error: string } {
  if (value === undefined) return { text: current };
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return { text: "" };
  if (!(PICTURE_ASPECT_RATIOS as readonly string[]).includes(text)) return { error: PICTURE_SHAPE_MESSAGE };
  return { text };
}

function postTypeOf(value: string): { text: string } | { error: string } {
  const text = value.replace(/\s+/g, " ").trim();
  if (text === LATER_POST_TYPE) return { error: LATER_TYPE_MESSAGE };
  return choice(text, POST_TYPES, POST_TYPE_MESSAGE);
}

function strictTones(value: readonly string[]): { tones: string[] } | { error: string } {
  if (value.length > TONES_MAX) return { error: TONES_LONG_MESSAGE };
  const tones: string[] = [];
  for (const item of value) {
    const tone = item.replace(/\s+/g, " ").trim();
    if (!tone) continue;
    if (Array.from(tone).length > TONE_MAX) return { error: TONE_LONG_MESSAGE };
    if (!tones.some((existing) => existing.toLowerCase() === tone.toLowerCase())) tones.push(tone);
  }
  if (tones.length > TONES_MAX) return { error: TONES_LONG_MESSAGE };
  return { tones };
}
