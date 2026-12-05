// Pitches five post ideas from the open capture. Model calls go through the gateway.
// A new set of five uses the top text tier. Remix and "more like this" use the
// small text tier. Photos are sent to that text model to be read. Their bytes
// are not written into the logged prompt. Social links are not fetched.

import type { SupabaseClient } from "@supabase/supabase-js";
import { CostCeilingError, GatewayError, SpendCapError, generate, type GenerateRequest } from "@/lib/ai/gateway";
import { LONG_STEER_MESSAGE, REMIX_MAX, STEER_MAX, type IdeaCard, type IdeaMode } from "@/lib/idea-view";
import { listHandles } from "@/lib/handles";
import { Buffer } from "node:buffer";
import {
  isSocialLink,
  pageFailureMessage,
  readPage,
  socialSkipMessage,
  type PageRead,
} from "@/lib/link-fetch";
import {
  INSPIRATION_BUCKET,
  ensurePostInput,
  loadPostDraft,
  openPostInput,
  type PhotoContentType,
  type PostImage,
  type PostLink,
} from "@/lib/post-inputs";

export const CAP_MESSAGE = "This would go over the monthly budget. Ask Dave to raise the cap.";
export const CAP_OFF_MESSAGE = "This workspace's monthly cap is $0, so ideas are turned off.";
export const MODERATION_MESSAGE = "The model declined this. Try a different note or photo, then ask again.";
export const PROVIDER_MESSAGE = "Ideas didn't come back. Try again in a moment.";
export const TOO_BIG_MESSAGE = "That's too much for one idea pass. Remove a photo or shorten the note, then try again.";
export const BAD_REPLY_MESSAGE = "The model didn't return 5 ideas. Try again.";
export const SAVE_MESSAGE = "Couldn't save those ideas. Try again.";
export const GONE_MESSAGE = "That idea is already gone.";

const TITLE_MAX = 120;
const HOOK_MAX = 280;
const WHY_MAX = 400;
const SOURCE_MAX = 80;
const NOTICE_MAX = 2000;
const VARIATION_PROMPT_MAX = 4000;
const SAVED_LIMIT = 8;

const MODERATION =
  /declined this prompt|content policy|content moderation|safety system|responsible[ _-]?ai|moderation[ _-]?blocked/i;

export class IdeaFlowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdeaFlowError";
  }
}

export type IdeaDraft = {
  title: string;
  hook: string;
  why: string;
  source: string;
};

export type IdeaScreen = {
  mode: IdeaMode;
  imageCount: number;
  linkCount: number;
  notices: string[];
  savedCount: number;
  ideas: IdeaCard[];
};

export type PitchPhoto = {
  fileName: string;
  mediaType: PhotoContentType;
  base64: string;
};

export type PitchLink = {
  label: string;
  social: boolean;
  read: PageRead | null;
};

type SavedSnippet = { title: string; hook: string };
type HandleLabel = { name: string; platform: string };

type PitchFacts = {
  mode: IdeaMode;
  kind: "pitch" | "variation";
  note: string;
  steer: string;
  now: Date;
  photos: PitchPhoto[];
  links: PitchLink[];
  saved: SavedSnippet[];
  handles: HandleLabel[];
  direction?: IdeaDraft;
  workspaceId: string;
  userId: string;
};

type GenerateFn = typeof generate;
type ReadFn = typeof readPage;

export function ideaErrorMessage(error: unknown): string {
  if (error instanceof IdeaFlowError) return error.message;
  if (error instanceof SpendCapError) {
    return /monthly cap is \$0/.test(error.message) ? CAP_OFF_MESSAGE : CAP_MESSAGE;
  }
  if (error instanceof CostCeilingError) return TOO_BIG_MESSAGE;
  if (error instanceof GatewayError && MODERATION.test(error.message)) return MODERATION_MESSAGE;
  if (error instanceof GatewayError) return PROVIDER_MESSAGE;
  return PROVIDER_MESSAGE;
}

export function modelTier(kind: "pitch" | "variation"): { assetType: "text"; qualityTier: "best" | "draft" } {
  return kind === "pitch"
    ? { assetType: "text", qualityTier: "best" }
    : { assetType: "text", qualityTier: "draft" };
}

function clip(value: string, max: number): string {
  return Array.from(value.replace(/\s+/g, " ").trim()).slice(0, max).join("");
}

function field(value: unknown, max: number, fallback: string): string {
  const text = typeof value === "string" ? clip(value, max) : "";
  return text || fallback;
}

function unwrap(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function parseIdeas(reply: string, fallbackSource: string): IdeaDraft[] {
  const parsed = jsonValue(reply);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { ideas?: unknown }).ideas)
      ? (parsed as { ideas: unknown[] }).ideas
      : null;
  if (!list || list.length !== 5) throw new IdeaFlowError(BAD_REPLY_MESSAGE);
  return list.map((item) => oneIdea(item, fallbackSource));
}

export function parseOneIdea(reply: string, fallbackSource: string): IdeaDraft {
  const parsed = jsonValue(reply);
  const value =
    parsed && typeof parsed === "object" && !Array.isArray(parsed) && "title" in parsed
      ? parsed
      : parsed && typeof parsed === "object" && !Array.isArray(parsed) && Array.isArray((parsed as { ideas?: unknown }).ideas)
        ? (parsed as { ideas: unknown[] }).ideas[0]
        : null;
  if (!value) throw new IdeaFlowError(BAD_REPLY_MESSAGE);
  return oneIdea(value, fallbackSource);
}

function oneIdea(value: unknown, fallbackSource: string): IdeaDraft {
  if (!value || typeof value !== "object") throw new IdeaFlowError(BAD_REPLY_MESSAGE);
  const row = value as { title?: unknown; hook?: unknown; why?: unknown; reason?: unknown; source?: unknown };
  const title = field(row.title, TITLE_MAX, "");
  const hook = field(unwrap(field(row.hook, HOOK_MAX + 2, "")), HOOK_MAX, "");
  const why = field(row.why ?? row.reason, WHY_MAX, "");
  const source = field(row.source, SOURCE_MAX, fallbackSource);
  if (!title || !hook || !why || !source) throw new IdeaFlowError(BAD_REPLY_MESSAGE);
  return { title, hook, why, source };
}

function jsonValue(reply: string): unknown {
  const fenced = reply.replace(/```(?:json)?/gi, "").trim();
  const marks = ["{", "["].map((mark) => fenced.indexOf(mark)).filter((index) => index >= 0);
  const start = marks.length > 0 ? Math.min(...marks) : -1;
  const end = Math.max(fenced.lastIndexOf("}"), fenced.lastIndexOf("]"));
  if (start < 0 || end <= start) throw new IdeaFlowError(BAD_REPLY_MESSAGE);
  try {
    return JSON.parse(fenced.slice(start, end + 1));
  } catch {
    throw new IdeaFlowError(BAD_REPLY_MESSAGE);
  }
}

export function linkNotices(links: readonly PitchLink[]): string[] {
  const notices: string[] = [];
  for (const link of links) {
    if (link.social) {
      notices.push(socialSkipMessage(link.label));
      continue;
    }
    if (link.read && !link.read.ok) notices.push(pageFailureMessage(link.label, link.read.failure));
  }
  return notices;
}

function dateStamp(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function contextLines(facts: PitchFacts): string[] {
  const handles = facts.handles.length
    ? facts.handles.map((handle) => `${handle.name} on ${handle.platform}`).join("; ")
    : "none yet";
  const saved = facts.saved.length
    ? facts.saved.map((idea) => `- ${idea.title}: ${idea.hook}`).join("\n")
    : "none";
  const photos = facts.photos.length
    ? facts.photos.map((photo, index) => `${index + 1}. ${photo.fileName}`).join("\n")
    : "none";
  const links = facts.links.length
    ? facts.links
        .map((link) => {
          if (link.social) return `- ${link.label} (not read; this site is not fetched)`;
          if (link.read?.ok) return `- ${link.label} (read): ${link.read.excerpt}`;
          if (link.read && !link.read.ok) return `- ${link.label} (could not read)`;
          return `- ${link.label}`;
        })
        .join("\n")
    : "none";
  return [
    `Today is ${dateStamp(facts.now)}. Use the season and widely known dates in the next two months when they fit.`,
    `Handles: ${handles}. No past post text is saved yet.`,
    `Ideas saved earlier and not used:\n${saved}`,
    `Note: ${facts.note.trim() || "(none)"}`,
    `Photos to look at:\n${photos}`,
    `Links:\n${links}`,
    facts.steer.trim() ? `Steer: ${facts.steer.trim()}` : "",
  ].filter(Boolean);
}

const JSON_FIVE =
  'Return JSON only, no markdown. {"ideas":[{"title":"","hook":"","why":"","source":""}]} Exactly 5 ideas. title is a short name. hook is one sentence. why is one line. source is a short tag such as "From your note", "From your photo", "From your link", "From the season", "From your past posts", or "From ideas you saved".';

export function buildPitchRequest(facts: PitchFacts): GenerateRequest {
  const tier = modelTier(facts.kind);
  if (facts.kind === "variation") {
    const direction = facts.direction;
    const prompt = [
      'Return JSON only, no markdown. {"ideas":[{"title":"","hook":"","why":"","source":""}]} Exactly 5 new ideas in the same direction. Do not repeat the original.',
      direction ? `Direction: ${direction.title}. Hook: ${direction.hook}. Why: ${direction.why}.` : "",
      facts.note.trim() ? `Note: ${clip(facts.note, 500)}` : "",
      facts.steer.trim() ? `Steer: ${clip(facts.steer, STEER_MAX)}` : "",
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, VARIATION_PROMPT_MAX);
    return {
      workspaceId: facts.workspaceId,
      userId: facts.userId,
      assetType: tier.assetType,
      qualityTier: tier.qualityTier,
      prompt,
    };
  }
  const lead =
    facts.mode === "inspire"
      ? "The person asked to be inspired. Draw on the season, upcoming dates, saved ideas, and anything they did share."
      : "Pitch ideas from what this person shared.";
  return {
    workspaceId: facts.workspaceId,
    userId: facts.userId,
    assetType: tier.assetType,
    qualityTier: tier.qualityTier,
    prompt: `${lead}\n${JSON_FIVE}\n${contextLines(facts).join("\n")}`,
    ...(facts.photos.length > 0
      ? { images: facts.photos.map((photo) => ({ mediaType: photo.mediaType, base64: photo.base64 })) }
      : {}),
  };
}

export function buildRemixRequest(
  facts: { workspaceId: string; userId: string; change: string; idea: IdeaDraft },
): GenerateRequest {
  const tier = modelTier("variation");
  const prompt = [
    'Return JSON only, no markdown. {"title":"","hook":"","why":"","source":""} Rewrite this one idea.',
    `Change requested: ${clip(facts.change, REMIX_MAX)}`,
    `Title: ${facts.idea.title}`,
    `Hook: ${facts.idea.hook}`,
    `Why: ${facts.idea.why}`,
    `Source: ${facts.idea.source}`,
  ]
    .join("\n")
    .slice(0, VARIATION_PROMPT_MAX);
  return {
    workspaceId: facts.workspaceId,
    userId: facts.userId,
    assetType: tier.assetType,
    qualityTier: tier.qualityTier,
    prompt,
  };
}

export function checkedSteer(value: string): string {
  const steer = value.replace(/\s+/g, " ").trim();
  if (steer.length > STEER_MAX) throw new IdeaFlowError(LONG_STEER_MESSAGE);
  return steer;
}

export function checkedChange(value: string): string {
  const change = value.replace(/\s+/g, " ").trim();
  if (!change) throw new IdeaFlowError("Say what you would change first.");
  if (change.length > REMIX_MAX) throw new IdeaFlowError(LONG_STEER_MESSAGE);
  return change;
}

function fallbackSource(mode: IdeaMode): string {
  return mode === "inspire" ? "From the season" : "From what you shared";
}

// Only ideas the person marked Save for later, and has not picked.
// Newest save first, at most 8. Rows that were never saved stay out.
export function snippetsForPrompt(rows: readonly unknown[], limit = SAVED_LIMIT): SavedSnippet[] {
  const ready: { title: string; hook: string; savedAt: number }[] = [];
  for (const value of rows) {
    if (!value || typeof value !== "object") continue;
    const row = value as { title?: unknown; hook?: unknown; picked?: unknown; saved_at?: unknown };
    if (row.picked === true) continue;
    const savedAt = typeof row.saved_at === "string" ? Date.parse(row.saved_at) : Number.NaN;
    if (Number.isNaN(savedAt)) continue;
    const title = typeof row.title === "string" ? row.title : "";
    const hook = typeof row.hook === "string" ? row.hook : "";
    if (!title || !hook) continue;
    ready.push({ title, hook, savedAt });
  }
  ready.sort((left, right) => right.savedAt - left.savedAt);
  return ready.slice(0, limit).map(({ title, hook }) => ({ title, hook }));
}

export async function savedIdeasForPrompt(supabase: SupabaseClient, workspaceId: string): Promise<SavedSnippet[]> {
  const { data, error } = await supabase
    .from("post_ideas")
    .select("title, hook, picked, saved_at")
    .eq("workspace_id", workspaceId)
    .eq("picked", false)
    .not("saved_at", "is", null)
    .order("saved_at", { ascending: false })
    .limit(SAVED_LIMIT);
  if (error) throw new IdeaFlowError(SAVE_MESSAGE);
  if (!Array.isArray(data)) return [];
  return snippetsForPrompt(data);
}

export async function setIdeaSaved(
  supabase: SupabaseClient,
  workspaceId: string,
  ideaId: string,
  saved: boolean,
): Promise<void> {
  const current = await ideaRow(supabase, workspaceId, ideaId);
  const updated = await supabase
    .from("post_ideas")
    .update({ saved_at: saved ? new Date().toISOString() : null })
    .eq("id", current.id)
    .eq("workspace_id", workspaceId)
    .select("id");
  if (updated.error || !Array.isArray(updated.data) || updated.data.length !== 1) {
    throw new IdeaFlowError(SAVE_MESSAGE);
  }
}

export async function clearSavedIdeas(supabase: SupabaseClient, workspaceId: string): Promise<void> {
  const cleared = await supabase
    .from("post_ideas")
    .update({ saved_at: null })
    .eq("workspace_id", workspaceId)
    .not("saved_at", "is", null)
    .select("id");
  if (cleared.error) throw new IdeaFlowError(SAVE_MESSAGE);
}

async function countSavedIdeas(supabase: SupabaseClient, workspaceId: string): Promise<number> {
  const { count, error } = await supabase
    .from("post_ideas")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .not("saved_at", "is", null);
  if (error) throw new IdeaFlowError(SAVE_MESSAGE);
  return count ?? 0;
}

async function handleLabels(supabase: SupabaseClient, workspaceId: string): Promise<HandleLabel[]> {
  try {
    const handles = await listHandles(supabase, workspaceId);
    return handles.map((handle) => ({ name: handle.name, platform: handle.platform }));
  } catch {
    return [];
  }
}

export function shouldFetchLink(link: { url: string; readable: boolean | null }): boolean {
  if (link.readable === false) return false;
  return !isSocialLink(link.url);
}

async function readLinks(links: PostLink[], read: ReadFn): Promise<PitchLink[]> {
  const planned: PitchLink[] = [];
  for (const link of links) {
    if (!shouldFetchLink(link)) {
      planned.push({ label: link.label, social: true, read: null });
      continue;
    }
    planned.push({ label: link.label, social: false, read: await read(link.url) });
  }
  return planned;
}

async function photoInputs(
  supabase: SupabaseClient,
  photos: PostImage[],
): Promise<{ photos: PitchPhoto[]; notices: string[] }> {
  const ready: PitchPhoto[] = [];
  const notices: string[] = [];
  for (const photo of photos) {
    const downloaded = await supabase.storage.from(INSPIRATION_BUCKET).download(photo.path);
    if (downloaded.error || !downloaded.data) {
      notices.push(`Couldn't open ${photo.fileName}, so it was left out of this pass.`);
      continue;
    }
    const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    ready.push({
      fileName: photo.fileName,
      mediaType: photo.contentType,
      base64: Buffer.from(bytes).toString("base64"),
    });
  }
  return { photos: ready, notices };
}

function noticesText(lines: string[]): string {
  return lines.join("\n").slice(0, NOTICE_MAX);
}

export async function saveIdeaSet(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    postInputId: string;
    mode: IdeaMode;
    steer: string;
    notices: string[];
    imageCount: number;
    linkCount: number;
    ideas: IdeaDraft[];
  },
): Promise<void> {
  if (input.ideas.length !== 5) throw new IdeaFlowError(BAD_REPLY_MESSAGE);
  const inserted = await supabase
    .from("post_idea_sets")
    .insert({
      workspace_id: input.workspaceId,
      post_input_id: input.postInputId,
      mode: input.mode,
      steer: input.steer,
      notices: noticesText(input.notices),
      image_count: input.imageCount,
      link_count: input.linkCount,
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data?.id) throw new IdeaFlowError(SAVE_MESSAGE);
  const setId = String(inserted.data.id);
  const rows = input.ideas.map((idea, index) => ({
    workspace_id: input.workspaceId,
    post_input_id: input.postInputId,
    set_id: setId,
    position: index + 1,
    title: idea.title,
    hook: idea.hook,
    reason: idea.why,
    source: idea.source,
    remix: "",
    picked: false,
  }));
  const saved = await supabase.from("post_ideas").insert(rows).select("id");
  if (saved.error || !Array.isArray(saved.data) || saved.data.length !== 5) {
    await supabase.from("post_idea_sets").delete().eq("id", setId);
    throw new IdeaFlowError(SAVE_MESSAGE);
  }
}

export async function createIdeaSet(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    userId: string;
    note?: string;
    mode: IdeaMode;
    kind: "pitch" | "variation";
    steer?: string;
    direction?: IdeaDraft;
    now?: Date;
    generateImpl?: GenerateFn;
    readPageImpl?: ReadFn;
  },
): Promise<void> {
  const steer = checkedSteer(input.steer ?? "");
  const open =
    input.note === undefined
      ? await openPostInput(supabase, input.workspaceId)
      : await ensurePostInput(supabase, input.workspaceId, input.note);
  if (!open) throw new IdeaFlowError(SAVE_MESSAGE);
  const draft = await loadPostDraft(supabase, input.workspaceId);
  const images = draft.items.filter((item): item is PostImage => item.kind === "image");
  const links = draft.items.filter((item): item is PostLink => item.kind === "link");
  const saved = await savedIdeasForPrompt(supabase, input.workspaceId);
  const handles = await handleLabels(supabase, input.workspaceId);
  const pitched = input.kind === "pitch";
  const read = pitched ? await readLinks(links, input.readPageImpl ?? readPage) : links.map((link) => ({
    label: link.label,
    social: link.readable === false || isSocialLink(link.url),
    read: null,
  }));
  const photos = pitched ? await photoInputs(supabase, images) : { photos: [], notices: [] };
  const facts: PitchFacts = {
    mode: input.mode,
    kind: input.kind,
    note: draft.note,
    steer,
    now: input.now ?? new Date(),
    photos: photos.photos,
    links: read,
    saved,
    handles,
    direction: input.direction,
    workspaceId: input.workspaceId,
    userId: input.userId,
  };
  const request = buildPitchRequest(facts);
  const result = await (input.generateImpl ?? generate)(request);
  const ideas = parseIdeas(result.reply, fallbackSource(input.mode));
  const notices = pitched ? [...linkNotices(read), ...photos.notices] : [];
  await saveIdeaSet(supabase, {
    workspaceId: input.workspaceId,
    postInputId: open.id,
    mode: input.mode,
    steer,
    notices,
    imageCount: images.length,
    linkCount: links.length,
    ideas,
  });
}

async function ideaRow(
  supabase: SupabaseClient,
  workspaceId: string,
  ideaId: string,
): Promise<{ id: string; postInputId: string; title: string; hook: string; why: string; source: string }> {
  const { data, error } = await supabase
    .from("post_ideas")
    .select("id, post_input_id, title, hook, reason, source")
    .eq("id", ideaId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error || !data) throw new IdeaFlowError(GONE_MESSAGE);
  const title = typeof data.title === "string" ? data.title : "";
  const hook = typeof data.hook === "string" ? data.hook : "";
  const why = typeof data.reason === "string" ? data.reason : "";
  const source = typeof data.source === "string" ? data.source : "";
  const postInputId = typeof data.post_input_id === "string" ? data.post_input_id : "";
  if (!title || !hook || !why || !source || !postInputId) throw new IdeaFlowError(GONE_MESSAGE);
  return { id: String(data.id), postInputId, title, hook, why, source };
}

export async function remixIdea(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    userId: string;
    ideaId: string;
    change: string;
    generateImpl?: GenerateFn;
  },
): Promise<void> {
  const change = checkedChange(input.change);
  const current = await ideaRow(supabase, input.workspaceId, input.ideaId);
  const request = buildRemixRequest({
    workspaceId: input.workspaceId,
    userId: input.userId,
    change,
    idea: current,
  });
  const result = await (input.generateImpl ?? generate)(request);
  const next = parseOneIdea(result.reply, current.source);
  const updated = await supabase
    .from("post_ideas")
    .update({ title: next.title, hook: next.hook, reason: next.why, source: next.source, remix: change })
    .eq("id", current.id)
    .eq("workspace_id", input.workspaceId)
    .select("id");
  if (updated.error || !Array.isArray(updated.data) || updated.data.length !== 1) {
    throw new IdeaFlowError(SAVE_MESSAGE);
  }
}

export async function pickIdea(supabase: SupabaseClient, workspaceId: string, ideaId: string): Promise<void> {
  const current = await ideaRow(supabase, workspaceId, ideaId);
  const cleared = await supabase
    .from("post_ideas")
    .update({ picked: false })
    .eq("post_input_id", current.postInputId)
    .eq("workspace_id", workspaceId)
    .eq("picked", true)
    .select("id");
  if (cleared.error) throw new IdeaFlowError(SAVE_MESSAGE);
  const picked = await supabase
    .from("post_ideas")
    .update({ picked: true })
    .eq("id", current.id)
    .eq("workspace_id", workspaceId)
    .select("id");
  if (picked.error || !Array.isArray(picked.data) || picked.data.length !== 1) {
    throw new IdeaFlowError(SAVE_MESSAGE);
  }
}

function cardFromRow(value: unknown): IdeaCard | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : "";
  const title = typeof row.title === "string" ? row.title : "";
  const hook = typeof row.hook === "string" ? row.hook : "";
  const why = typeof row.reason === "string" ? row.reason : "";
  const source = typeof row.source === "string" ? row.source : "";
  const remix = typeof row.remix === "string" ? row.remix : "";
  if (!id || !title || !hook || !why || !source) return null;
  const savedAt = row.saved_at;
  return {
    id,
    title,
    hook,
    why,
    source,
    remix,
    picked: row.picked === true,
    saved: typeof savedAt === "string" && savedAt.length > 0,
  };
}

export async function loadIdeaScreen(supabase: SupabaseClient, workspaceId: string): Promise<IdeaScreen | null> {
  const open = await openPostInput(supabase, workspaceId);
  if (!open) return null;
  const set = await supabase
    .from("post_idea_sets")
    .select("id, mode, notices, image_count, link_count")
    .eq("post_input_id", open.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (set.error) throw new IdeaFlowError(SAVE_MESSAGE);
  if (!set.data) return null;
  const ideas = await supabase
    .from("post_ideas")
    .select("id, title, hook, reason, source, remix, picked, saved_at, position")
    .eq("set_id", set.data.id)
    .order("position", { ascending: true });
  if (ideas.error || !Array.isArray(ideas.data)) throw new IdeaFlowError(SAVE_MESSAGE);
  const cards = ideas.data.flatMap((row) => {
    const card = cardFromRow(row);
    return card ? [card] : [];
  });
  const mode = set.data.mode === "inspire" ? "inspire" : "shared";
  const notices = typeof set.data.notices === "string" && set.data.notices.trim()
    ? set.data.notices.split("\n").filter(Boolean)
    : [];
  return {
    mode,
    imageCount: Number(set.data.image_count) || 0,
    linkCount: Number(set.data.link_count) || 0,
    notices,
    savedCount: await countSavedIdeas(supabase, workspaceId),
    ideas: cards,
  };
}

