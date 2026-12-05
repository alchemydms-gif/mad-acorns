// History is a read-only record of drafts already made.
// Newest first. A picture is shown only through a signed link.
// Safe to import from the browser: this file does not call a model.

import { parseCreativeBrief } from "@/lib/brief-schema";
import { isDraftImageUrl } from "@/lib/draft-image";
import { loggedMicros, type HistoryCall } from "@/lib/piece-calls";
import { PICTURE_LINK_MESSAGE, versionLabel } from "@/lib/post-view";
import { formatUsd } from "@/lib/workspace-choice";

export const HISTORY_LOAD_MESSAGE = "We couldn't load history. Try again.";
export const HISTORY_EMPTY = "No posts yet. When you make a post, it shows up here.";
export const HISTORY_NONE = "No posts match. Try another word.";
export const HISTORY_READ = "This page only reads what was already made.";
export const HISTORY_EARLIER = "Earlier takes stay in the record. The captions and picture above are the latest.";
export const HISTORY_PROMPTS_MISSING = "Prompts and models were not saved with this post.";
export const HISTORY_OLDER_COST = "Posts made before this update don't have a saved cost.";
export const MODEL_MISSING = "Model not saved";
export const COST_MISSING = "Not saved";
export const COST_UNLOGGED = "Not in the log";
export const COST_PARTIAL = "One call on this post is not in the generation log.";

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
};

export type HistoryPrompt = {
  label: string;
  modelLine: string;
  prompt: string;
  costLabel: string;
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
  costNote: string;
  modelLine: string;
  promptCount: number;
  promptsMissing: boolean;
  pictureUrl: string | null;
  pictureAlt: string;
  pictureNote: string;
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

function handleLabel(name: string, platform: string): string {
  return `${name} · ${platform}`;
}

function modelLineFor(modelId: string, fallbackFromModelId: string): string {
  if (!modelId && !fallbackFromModelId) return MODEL_MISSING;
  if (modelId && fallbackFromModelId) return `Made by ${modelId}. ${fallbackFromModelId} declined this prompt.`;
  return modelId || fallbackFromModelId;
}

function costLabelFor(call: HistoryCall): string {
  return call.logged ? formatUsd(call.costUsd) : COST_UNLOGGED;
}

function promptsFrom(base: string, calls: readonly HistoryCall[]): HistoryPrompt[] {
  return calls.map((call, index) => ({
    label: calls.length > 1 ? `${base}, ${index === 0 ? "first try" : "retry"}` : base,
    modelLine: modelLineFor(call.modelId, call.fallbackFromModelId),
    prompt: call.prompt,
    costLabel: costLabelFor(call),
  }));
}

function allCalls(draft: HistoryDraftInput): HistoryCall[] {
  return [
    ...draft.calls,
    ...draft.captions.flatMap((caption) => caption.calls),
    ...draft.takes.flatMap((take) => take.calls),
    ...draft.pictures.flatMap((picture) => picture.calls),
  ];
}

function entryOf(draft: HistoryDraftInput): HistoryEntry {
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
      caption: shown.caption,
      hashtags: shown.hashtags,
      altText: shown.altText,
    });
    const base = `Caption for ${shown.handleName} on ${shown.platform}`;
    prompts.push(...promptsFrom(base, shown.calls));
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
        caption: piece.caption,
        hashtags: piece.hashtags,
        altText: piece.altText,
        pictureUrl: null,
        prompts: promptsFrom("Prompt sent", piece.calls),
      });
    });
  }

  const newestPicture = newer(draft.pictures);
  const shownPath = newestPicture?.path ?? draft.imagePath;
  const shownUrl = signed(newestPicture ? newestPicture.url : draft.imageUrl);
  const shownCalls = newestPicture ? newestPicture.calls : draft.imagePath ? draft.calls : [];
  prompts.push(...promptsFrom("Picture", shownCalls));
  const pictureModel = shownCalls.map((call) => call.modelId).find(Boolean) ?? "";

  const olderPictures: { id: string; url: string | null; calls: HistoryCall[] }[] = [];
  if (newestPicture && draft.imagePath && draft.imagePath !== newestPicture.path) {
    olderPictures.push({ id: `${draft.id}-first-picture`, url: signed(draft.imageUrl), calls: draft.calls });
  }
  for (const picture of [...draft.pictures].sort((a, b) => time(a.createdAt) - time(b.createdAt))) {
    if (picture.id === newestPicture?.id) continue;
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
      prompts: promptsFrom("Prompt sent", picture.calls),
    });
  });

  const calls = allCalls(draft);
  const logged = calls.filter((call) => call.logged);
  const costUsd = loggedMicros(calls) / 1_000_000;
  const promptsMissing = calls.length === 0;
  const costLabel = promptsMissing ? COST_MISSING : logged.length === 0 ? COST_UNLOGGED : formatUsd(costUsd);
  const costNote = !promptsMissing && logged.length > 0 && logged.length < calls.length ? COST_PARTIAL : "";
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
    costNote,
    modelLine: modelParts.join(", ") || (promptsMissing ? HISTORY_PROMPTS_MISSING : MODEL_MISSING),
    promptCount: calls.filter((call) => call.prompt.trim().length > 0).length,
    promptsMissing,
    pictureUrl: shownUrl,
    pictureAlt: captions.find((caption) => caption.altText)?.altText || "Generated picture",
    pictureNote: shownPath && !shownUrl ? PICTURE_LINK_MESSAGE : "",
    captions,
    prompts,
    earlier,
    searchText,
  };
}

export function assembleHistory(workspaceId: string, drafts: readonly HistoryDraftInput[]): HistoryEntry[] {
  return drafts
    .filter((draft) => draft.workspaceId === workspaceId)
    .sort((a, b) => time(b.createdAt) - time(a.createdAt) || (a.id < b.id ? 1 : -1))
    .map(entryOf);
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
