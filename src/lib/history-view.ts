// History is a read-only record of drafts already made.
// Newest first. A picture is shown only through a signed link.
// Safe to import from the browser: this file does not call a model.

import { parseCreativeBrief } from "@/lib/brief-schema";
import { ORIGINAL_PICTURE_CHOICE, pictureChoiceFromId, resolveChosenPicture } from "@/lib/chosen-picture";
import { isDraftImageUrl } from "@/lib/draft-image";
import { REMOVED_MEMBER } from "@/lib/member-label";
import { loggedMicros, type HistoryCall } from "@/lib/piece-calls";
import { PICTURE_LINK_MESSAGE, captionBody, versionLabel } from "@/lib/post-view";
import { PHOTO_HISTORY_LABEL, YOUR_PHOTO } from "@/lib/user-photo";
import { formatUsd } from "@/lib/workspace-choice";

export const HISTORY_LOAD_MESSAGE = "We couldn't load history. Try again.";
export const HISTORY_EMPTY = "No posts yet. When you make a post, it shows up here.";
export const HISTORY_NONE = "No posts match. Try another word.";
export const HISTORY_READ = "This page only reads what was already made.";
export const OPEN_IN_DRAFT = "Open in draft";
export const HISTORY_EARLIER = "Earlier takes stay in the record. The picture above is the one in use.";
export const HISTORY_PROMPTS_MISSING = "Prompts and models were not saved with this post.";
export const HISTORY_OLDER_COST = "Posts made before this update don't have a saved cost.";
export const MODEL_MISSING = "Model not saved";
export const COST_MISSING = "Not saved";
export const COST_UNLOGGED = "Not in the log";
export const COST_PARTIAL = "One call on this post is not in the generation log.";
export const COST_ESTIMATE =
  "OpenRouter did not report a cost. This line is the reserved estimate, not the dashboard charge.";
export const COST_TOTAL_ESTIMATE = "This total includes an estimate, so it is not an exact match to the dashboard.";
export const COST_NO_ID = "No OpenRouter id was saved with this call.";
export const COST_OLDER = "Calls saved before this update have no OpenRouter id. The amount is what was logged then.";

export type HistoryStatus = "ready" | "partial";
export type HistoryFilterStatus = "all" | HistoryStatus;

export type HistoryBrief = {
  title: string;
  hook: string;
  angle: string;
  keyMessage: string;
  visualConcept: string;
  imagePrompt: string;
  postType: string;
  look: string;
  tones: string[];
  goal: string;
  takeaway: string;
  mustInclude: string;
  callToAction: string;
  timing: string;
  handles: { id: string; name: string; platform: string }[];
};

export type HistoryPieceInput = {
  id: string;
  createdAt: string;
  handleId: string;
  handleName: string;
  platform: string;
  caption: string;
  hashtags: string[];
  altText: string;
  calls: HistoryCall[];
};

export type HistoryPictureInput = {
  id: string;
  createdAt: string;
  path: string;
  url: string | null;
  calls: HistoryCall[];
  altText?: string;
  source?: "ai" | "user_photo";
};

export type HistoryDraftInput = {
  id: string;
  workspaceId: string;
  createdAt: string;
  status: string;
  variant: number;
  briefVersion: number;
  imagePath: string | null;
  imageUrl: string | null;
  calls: HistoryCall[];
  brief: HistoryBrief | null;
  captions: HistoryPieceInput[];
  takes: HistoryPieceInput[];
  pictures: HistoryPictureInput[];
  // "original", a picture id, or null when nothing has been chosen.
  chosenPictureId?: string | null;
  pictureSource?: "ai" | "user_photo";
};

export type HistoryPrompt = {
  label: string;
  modelLine: string;
  memberLabel: string;
  prompt: string;
  costLabel: string;
  timeLabel: string;
  providerLine: string;
  ceilingLine: string;
  chargeNote: string;
};

export type HistoryCaption = {
  handleName: string;
  platform: string;
  caption: string;
  hashtags: string[];
  altText: string;
};

export type HistoryEarlier = {
  id: string;
  label: string;
  caption: string;
  hashtags: string[];
  altText: string;
  pictureUrl: string | null;
  prompts: HistoryPrompt[];
};

export type HistoryEntry = {
  id: string;
  createdAt: string;
  dateLabel: string;
  status: HistoryStatus;
  statusLabel: string;
  title: string;
  hook: string;
  briefLabel: string;
  versionLabel: string;
  angle: string;
  keyMessage: string;
  visualConcept: string;
  imagePrompt: string;
  postType: string;
  look: string;
  tones: string;
  goal: string;
  takeaway: string;
  mustInclude: string;
  callToAction: string;
  timing: string;
  handles: { label: string }[];
  handleLine: string;
  costUsd: number;
  costLabel: string;
  costExactLabel: string;
  costNote: string;
  memberLabel: string;
  modelLine: string;
  promptCount: number;
  promptsMissing: boolean;
  pictureUrl: string | null;
  pictureAlt: string;
  pictureNote: string;
  yourPhotoLabel: string;
  captions: HistoryCaption[];
  prompts: HistoryPrompt[];
  earlier: HistoryEarlier[];
  searchText: string;
};

export type HistoryFilter = {
  query: string;
  status: HistoryFilterStatus;
  handle: string;
};

function time(value: string): number {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function newer<T extends { id: string; createdAt: string }>(rows: readonly T[]): T | null {
  let best: T | null = null;
  for (const row of rows) {
    if (!best || time(row.createdAt) > time(best.createdAt) || (time(row.createdAt) === time(best.createdAt) && row.id > best.id)) {
      best = row;
    }
  }
  return best;
}

function signed(url: string | null): string | null {
  if (!url || !isDraftImageUrl(url)) return null;
  return url;
}

export function summarizeBrief(body: unknown): HistoryBrief | null {
  const parsed = parseCreativeBrief(body);
  if (!parsed) return null;
  return {
    title: parsed.idea.title,
    hook: parsed.idea.hook,
    angle: parsed.angle,
    keyMessage: parsed.keyMessage,
    visualConcept: parsed.visualConcept,
    imagePrompt: parsed.imagePrompt,
    postType: parsed.postType,
    look: parsed.look,
    tones: parsed.tones,
    goal: parsed.goal,
    takeaway: parsed.takeaway,
    mustInclude: parsed.mustInclude,
    callToAction: parsed.callToAction,
    timing: parsed.timing,
    handles: parsed.handles.map((handle) => ({ id: handle.id, name: handle.name, platform: handle.platform })),
  };
}

export function historyDateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function historyTimeLabel(iso: string): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "Time not saved";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(date);
}

export function formatUsdExact(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) return "$0.00";
  const fixed = (Math.round(amount * 1_000_000) / 1_000_000).toFixed(6);
  const trimmed = fixed.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
  const [whole, fraction = ""] = trimmed.split(".");
  return `$${whole}.${(fraction + "00").slice(0, Math.max(2, fraction.length))}`;
}

function handleLabel(name: string, platform: string): string {
  return `${name} · ${platform}`;
}

function modelLineFor(modelId: string, fallbackFromModelId: string): string {
  if (!modelId && !fallbackFromModelId) return MODEL_MISSING;
  if (modelId && fallbackFromModelId) return `Made by ${modelId}. ${fallbackFromModelId} declined this prompt.`;
  return modelId || fallbackFromModelId;
}

function costLabelFor(call: HistoryCall): string {
  if (!call.logged) return COST_UNLOGGED;
  const amount = formatUsdExact(call.costUsd);
  return call.costIsActual === false ? `${amount} estimate` : amount;
}

function chargeNoteFor(call: HistoryCall): string {
  if (!call.logged) return "";
  if (call.costIsActual === false) return COST_ESTIMATE;
  if (!call.providerGenerationId) return COST_NO_ID;
  return "";
}

function promptsFrom(
  base: string,
  calls: readonly HistoryCall[],
  removedGenerationIds: ReadonlySet<string>,
): HistoryPrompt[] {
  const tries = calls.filter((call) => !call.refused);
  let tryIndex = 0;
  return calls.map((call) => {
    let label = base;
    if (call.refused) label = `${base}, declined`;
    else if (tries.length > 1) {
      label = `${base}, ${tryIndex === 0 ? "first try" : "retry"}`;
      tryIndex += 1;
    }
    return {
      label,
      modelLine: modelLineFor(call.modelId, call.fallbackFromModelId),
      memberLabel: removedGenerationIds.has(call.generationId) ? REMOVED_MEMBER : "",
      prompt: call.prompt,
      costLabel: costLabelFor(call),
      timeLabel: historyTimeLabel(call.calledAt),
      providerLine: call.providerGenerationId ? `OpenRouter id ${call.providerGenerationId}` : "No OpenRouter id",
      ceilingLine: call.ceilingUsd === null ? "" : `Ceiling ${formatUsdExact(call.ceilingUsd)}`,
      chargeNote: chargeNoteFor(call),
    };
  });
}

function allCalls(draft: HistoryDraftInput): HistoryCall[] {
  return [
    ...draft.calls,
    ...draft.captions.flatMap((caption) => caption.calls),
    ...draft.takes.flatMap((take) => take.calls),
    ...draft.pictures.flatMap((picture) => picture.calls),
  ];
}

function entryOf(draft: HistoryDraftInput, removedGenerationIds: ReadonlySet<string>): HistoryEntry {
  const brief = draft.brief;
  const status: HistoryStatus = draft.status === "ready" ? "ready" : "partial";
  const handleIds = [
    ...(brief?.handles.map((handle) => handle.id) ?? []),
    ...draft.captions.map((caption) => caption.handleId),
    ...draft.takes.map((take) => take.handleId),
  ];
  const seen = new Set<string>();
  const orderedIds = handleIds.filter((id) => {
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  const captions: HistoryCaption[] = [];
  const prompts: HistoryPrompt[] = [];
  const earlier: HistoryEarlier[] = [];
  const captionModels: string[] = [];

  for (const handleId of orderedIds) {
    const original = draft.captions.find((caption) => caption.handleId === handleId) ?? null;
    const takes = draft.takes.filter((take) => take.handleId === handleId);
    const latestTake = newer(takes);
    const shown = latestTake ?? original;
    if (!shown) continue;
    captions.push({
      handleName: shown.handleName,
      platform: shown.platform,
      caption: captionBody(shown.caption),
      hashtags: shown.hashtags,
      altText: shown.altText,
    });
    const base = `Caption for ${shown.handleName} on ${shown.platform}`;
    prompts.push(...promptsFrom(base, shown.calls, removedGenerationIds));
    for (const call of shown.calls) {
      if (call.modelId) captionModels.push(call.modelId);
    }
    const older = [
      ...(original && original.id !== shown.id ? [original] : []),
      ...takes.filter((take) => take.id !== shown.id),
    ].sort((a, b) => time(a.createdAt) - time(b.createdAt) || (a.id < b.id ? -1 : 1));
    older.forEach((piece, index) => {
      earlier.push({
        id: piece.id,
        label: older.length > 1 ? `Earlier caption ${index + 1} for ${piece.handleName} on ${piece.platform}` : `Earlier caption for ${piece.handleName} on ${piece.platform}`,
        caption: captionBody(piece.caption),
        hashtags: piece.hashtags,
        altText: piece.altText,
        pictureUrl: null,
        prompts: promptsFrom("Prompt sent", piece.calls, removedGenerationIds),
      });
    });
  }

  const originalPicture = draft.imagePath
    ? {
        id: ORIGINAL_PICTURE_CHOICE,
        createdAt: "",
        path: draft.imagePath,
        url: draft.imageUrl,
        calls: draft.calls,
        altText: "",
        source: draft.pictureSource ?? "ai",
      }
    : null;
  const shownPicture = resolveChosenPicture(originalPicture, draft.pictures, pictureChoiceFromId(draft.chosenPictureId));
  const shownPath = shownPicture?.path ?? null;
  const shownUrl = signed(shownPicture?.url ?? null);
  const shownCalls = shownPicture?.calls ?? [];
  prompts.push(...promptsFrom("Picture", shownCalls, removedGenerationIds));
  const pictureModel = shownCalls.map((call) => call.modelId).find(Boolean) ?? "";

  const olderPictures: { id: string; url: string | null; calls: HistoryCall[] }[] = [];
  if (shownPicture && shownPicture.id !== ORIGINAL_PICTURE_CHOICE && draft.imagePath && draft.imagePath !== shownPicture.path) {
    olderPictures.push({ id: `${draft.id}-first-picture`, url: signed(draft.imageUrl), calls: draft.calls });
  }
  for (const picture of [...draft.pictures].sort((a, b) => time(a.createdAt) - time(b.createdAt))) {
    if (picture.id === shownPicture?.id) continue;
    olderPictures.push({ id: picture.id, url: signed(picture.url), calls: picture.calls });
  }
  olderPictures.forEach((picture, index) => {
    const label = olderPictures.length > 1 ? `Earlier picture ${index + 1}` : "Earlier picture";
    earlier.push({
      id: picture.id,
      label,
      caption: "",
      hashtags: [],
      altText: "",
      pictureUrl: picture.url,
      prompts: promptsFrom("Prompt sent", picture.calls, removedGenerationIds),
    });
  });

  const calls = allCalls(draft);
  const logged = calls.filter((call) => call.logged);
  const costUsd = loggedMicros(calls) / 1_000_000;
  const promptsMissing = calls.length === 0;
  const costLabel = promptsMissing ? COST_MISSING : logged.length === 0 ? COST_UNLOGGED : formatUsd(costUsd);
  const costExactLabel = promptsMissing ? COST_MISSING : logged.length === 0 ? COST_UNLOGGED : formatUsdExact(costUsd);
  const costNotes = [
    !promptsMissing && logged.length > 0 && logged.length < calls.length ? COST_PARTIAL : "",
    logged.some((call) => call.costIsActual === false) ? COST_TOTAL_ESTIMATE : "",
    logged.some((call) => call.costIsActual === null) ? COST_OLDER : "",
  ].filter(Boolean);
  const costNote = costNotes.join(" ");
  const memberLabel = allCalls(draft).some((call) => removedGenerationIds.has(call.generationId))
    ? REMOVED_MEMBER
    : "";
  const uniqueCaptionModels = [...new Set(captionModels)];
  const modelParts = [
    uniqueCaptionModels.length > 0 ? `Captions by ${uniqueCaptionModels.join(", ")}` : "",
    pictureModel ? `image by ${pictureModel}` : "",
  ].filter(Boolean);
  const handles = (brief?.handles.length ? brief.handles : captions.map((caption) => ({ name: caption.handleName, platform: caption.platform }))).map(
    (handle) => ({ label: handleLabel(handle.name, handle.platform) }),
  );
  const uniqueHandles = handles.filter((handle, index) => handles.findIndex((item) => item.label === handle.label) === index);
  const title = brief?.title || brief?.hook || "Post";
  const hook = brief?.hook ?? "";
  const searchText = [
    title,
    hook,
    brief?.angle ?? "",
    brief?.keyMessage ?? "",
    ...uniqueHandles.map((handle) => handle.label),
    ...captions.map((caption) => caption.caption),
    ...earlier.map((item) => item.caption),
    ...prompts.map((prompt) => prompt.prompt),
    ...earlier.flatMap((item) => item.prompts.map((prompt) => prompt.prompt)),
    memberLabel,
  ]
    .join("\n")
    .toLowerCase();

  return {
    id: draft.id,
    createdAt: draft.createdAt,
    dateLabel: historyDateLabel(draft.createdAt),
    status,
    statusLabel: status === "ready" ? "Ready" : "Not finished",
    title,
    hook,
    briefLabel: `Brief v${draft.briefVersion}`,
    versionLabel: versionLabel(draft.variant),
    angle: brief?.angle ?? "",
    keyMessage: brief?.keyMessage ?? "",
    visualConcept: brief?.visualConcept ?? "",
    imagePrompt: brief?.imagePrompt ?? "",
    postType: brief?.postType ?? "",
    look: brief?.look ?? "",
    tones: brief?.tones.join(", ") ?? "",
    goal: brief?.goal ?? "",
    takeaway: brief?.takeaway ?? "",
    mustInclude: brief?.mustInclude ?? "",
    callToAction: brief?.callToAction ?? "",
    timing: brief?.timing ?? "",
    handles: uniqueHandles,
    handleLine: uniqueHandles.map((handle) => handle.label).join(", "),
    costUsd,
    costLabel,
    costExactLabel,
    costNote,
    memberLabel,
    modelLine: modelParts.join(", ") || (promptsMissing ? HISTORY_PROMPTS_MISSING : MODEL_MISSING),
    promptCount: calls.filter((call) => call.prompt.trim().length > 0).length,
    promptsMissing,
    pictureUrl: shownUrl,
    pictureAlt:
      (shownPicture && shownPicture.id !== ORIGINAL_PICTURE_CHOICE ? (shownPicture.altText ?? "") : "").trim() ||
      captions.find((caption) => caption.altText)?.altText ||
      "Generated picture",
    pictureNote: shownPath && !shownUrl ? PICTURE_LINK_MESSAGE : "",
    yourPhotoLabel:
      shownPicture?.source === "user_photo" ? (draft.pictures.length === 0 ? PHOTO_HISTORY_LABEL : YOUR_PHOTO) : "",
    captions,
    prompts,
    earlier,
    searchText,
  };
}

export function assembleHistory(
  workspaceId: string,
  drafts: readonly HistoryDraftInput[],
  removedGenerationIds: ReadonlySet<string> = new Set(),
): HistoryEntry[] {
  return drafts
    .filter((draft) => draft.workspaceId === workspaceId)
    .sort((a, b) => time(b.createdAt) - time(a.createdAt) || (a.id < b.id ? 1 : -1))
    .map((draft) => entryOf(draft, removedGenerationIds));
}

export function historySpent(entries: readonly HistoryEntry[]): number {
  const micros = entries.reduce((sum, entry) => sum + Math.round(entry.costUsd * 1_000_000), 0);
  return micros / 1_000_000;
}

export function historyCountLabel(entries: readonly HistoryEntry[]): string {
  const posts = entries.length === 1 ? "post" : "posts";
  return `${entries.length} ${posts} · ${formatUsd(historySpent(entries))} spent`;
}

export function filterHistory(entries: readonly HistoryEntry[], filter: HistoryFilter): HistoryEntry[] {
  const query = filter.query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (filter.status !== "all" && entry.status !== filter.status) return false;
    if (filter.handle !== "all" && !entry.handles.some((handle) => handle.label === filter.handle)) return false;
    if (query && !entry.searchText.includes(query)) return false;
    return true;
  });
}

export function historyHandleOptions(entries: readonly HistoryEntry[]): string[] {
  const labels = entries.flatMap((entry) => entry.handles.map((handle) => handle.label));
  return [...new Set(labels)].sort((a, b) => a.localeCompare(b));
}
