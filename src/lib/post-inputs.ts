// The "What's on your mind?" capture: an optional note, photos, and links.
// Callers pass a Supabase client. This module does not call a model or fetch a link.
// Limits match supabase/migrations/20261205140000_post_inputs.sql.
//
// One workspace has one open capture. New post parks a non-empty open capture
// as status "draft" and does not insert a row. An unfinished draft is the
// newest parked capture that still has a note, photo, link, idea, or brief.
// Nothing is posted yet, so every non-empty parked capture is unfinished.
// A completely empty capture is not parked. Continue sets that draft back to open.

import type { SupabaseClient } from "@supabase/supabase-js";
import { parseWorkspaceId } from "@/lib/workspace-choice";

export const NOTE_MAX = 2000;
export const LINK_MAX = 2000;
export const PHOTO_MAX_COUNT = 8;
export const LINK_MAX_COUNT = 8;
export const PHOTO_MAX_MB = 4;
export const PHOTO_MAX_BYTES = PHOTO_MAX_MB * 1024 * 1024;
export const PHOTO_CONTENT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const INSPIRATION_BUCKET = "post-inspiration-images";
export const INSPIRATION_URL_SECONDS = 15 * 60;

export const LONG_NOTE_MESSAGE = `Keep this to ${NOTE_MAX} characters or fewer.`;
export const EMPTY_LINK_MESSAGE = "Paste a link first.";
export const BAD_LINK_MESSAGE = "That doesn't look like a web link.";
export const LONG_LINK_MESSAGE = `That link must be ${LINK_MAX} characters or fewer.`;
export const LINK_ADDED_MESSAGE =
  "Link added. The page will be read and summarized for ideas.";
export const UNREADABLE_LINK_MESSAGE =
  "This site usually can't be read automatically. Add a screenshot of the post instead.";
export const TOO_MANY_LINKS_MESSAGE = `You can add up to ${LINK_MAX_COUNT} links.`;
export const TOO_MANY_PHOTOS_MESSAGE = `You can add up to ${PHOTO_MAX_COUNT} photos or screenshots.`;
export const PHOTO_TYPE_MESSAGE = "Use a PNG, JPEG, or WebP image.";
export const PHOTO_SIZE_MESSAGE = `Each photo must be ${PHOTO_MAX_MB} MB or smaller.`;
export const EMPTY_PHOTO_MESSAGE = "Choose an image first.";
export const SAVED_NOTICE = "Saved.";

// Hosts named in the design note, plus the short links people paste for them.
// Match the hostname, not the whole text, so box.com is not treated as X.
const SOCIAL_HOSTS = [
  "instagram.com",
  "tiktok.com",
  "facebook.com",
  "fb.com",
  "fb.me",
  "fb.watch",
  "x.com",
  "twitter.com",
  "t.co",
  "threads.net",
] as const;

export type PhotoContentType = (typeof PHOTO_CONTENT_TYPES)[number];

export type ParsedLink = {
  url: string;
  label: string;
  readable: boolean | null;
};

export type PostInputField = "note" | "link" | "file" | "form";

export type PostInputActionState = {
  error?: string;
  field?: PostInputField;
  notice?: string;
  added?: boolean;
};

export const emptyPostInputAction: PostInputActionState = {};

export class PostInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PostInputError";
  }
}

export type PostInputStatus = "open" | "draft";

export type PostInput = {
  id: string;
  workspaceId: string;
  note: string;
  status: PostInputStatus;
  createdAt: string;
  updatedAt: string;
};

export type PostImage = {
  id: string;
  workspaceId: string;
  postInputId: string;
  kind: "image";
  path: string;
  sizeBytes: number;
  contentType: PhotoContentType;
  fileName: string;
  createdAt: string;
};

export type PostLink = {
  id: string;
  workspaceId: string;
  postInputId: string;
  kind: "link";
  url: string;
  label: string;
  readable: boolean | null;
  createdAt: string;
};

export type PostInspiration = PostImage | PostLink;

const inputColumns = "id, workspace_id, note, status, created_at, updated_at";
const inspirationColumns =
  "id, workspace_id, post_input_id, kind, path, size_bytes, content_type, file_name, link_url, link_readable, created_at";

export function parseNote(value: string): string {
  const note = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (note.length > NOTE_MAX) throw new PostInputError(LONG_NOTE_MESSAGE);
  return note;
}

export function noteProblem(value: string): string | null {
  try {
    parseNote(value);
    return null;
  } catch (error) {
    return error instanceof PostInputError ? error.message : LONG_NOTE_MESSAGE;
  }
}

export function isUnreadableSocialHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.+$/, "");
  return SOCIAL_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

export function linkLabel(url: string): string {
  const withoutScheme = url.replace(/^https?:\/\//i, "");
  try {
    const parsed = new URL(url);
    if (parsed.pathname === "/" && !parsed.search && !parsed.hash) {
      return withoutScheme.replace(/\/$/, "");
    }
  } catch {
    return withoutScheme;
  }
  return withoutScheme;
}

export function parseLink(value: string): ParsedLink {
  const trimmed = value.trim();
  if (!trimmed) throw new PostInputError(EMPTY_LINK_MESSAGE);
  if (/\s/.test(trimmed)) throw new PostInputError(BAD_LINK_MESSAGE);
  if (trimmed.length > LINK_MAX) throw new PostInputError(LONG_LINK_MESSAGE);

  let withScheme = trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    if (!/^https?:\/\//i.test(trimmed)) throw new PostInputError(BAD_LINK_MESSAGE);
  } else if (trimmed.startsWith("//")) {
    throw new PostInputError(BAD_LINK_MESSAGE);
  } else {
    withScheme = `https://${trimmed}`;
  }

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new PostInputError(BAD_LINK_MESSAGE);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new PostInputError(BAD_LINK_MESSAGE);
  }
  if (url.username || url.password) throw new PostInputError(BAD_LINK_MESSAGE);
  if (!url.hostname.includes(".")) throw new PostInputError(BAD_LINK_MESSAGE);

  const stored = url.toString();
  if (stored.length > LINK_MAX) throw new PostInputError(LONG_LINK_MESSAGE);
  return {
    url: stored,
    label: linkLabel(stored),
    readable: isUnreadableSocialHost(url.hostname) ? false : null,
  };
}

export function linkProblem(value: string): string | null {
  try {
    parseLink(value);
    return null;
  } catch (error) {
    return error instanceof PostInputError ? error.message : BAD_LINK_MESSAGE;
  }
}

export function parsePhotoContentType(value: string): PhotoContentType {
  const contentType = value.trim().toLowerCase();
  const normalized = contentType === "image/jpg" ? "image/jpeg" : contentType;
  if (!(PHOTO_CONTENT_TYPES as readonly string[]).includes(normalized)) {
    throw new PostInputError(PHOTO_TYPE_MESSAGE);
  }
  return normalized as PhotoContentType;
}

export function parsePhotoByteLength(byteLength: number): number {
  if (!Number.isInteger(byteLength) || byteLength < 1) {
    throw new PostInputError(EMPTY_PHOTO_MESSAGE);
  }
  if (byteLength > PHOTO_MAX_BYTES) throw new PostInputError(PHOTO_SIZE_MESSAGE);
  return byteLength;
}

export function parsePhotoBytes(bytes: Uint8Array): Uint8Array {
  if (!(bytes instanceof Uint8Array)) throw new PostInputError(EMPTY_PHOTO_MESSAGE);
  parsePhotoByteLength(bytes.byteLength);
  return bytes;
}

export function parsePhotoFileName(value: string): string {
  const base = value.split(/[/\\]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  const name = cleaned === "" || cleaned === "." || cleaned === ".." ? "photo" : cleaned;
  return Array.from(name).slice(0, 120).join("");
}

export function photoFileProblem(type: string, byteLength: number): string | null {
  try {
    parsePhotoContentType(type);
    parsePhotoByteLength(byteLength);
    return null;
  } catch (error) {
    return error instanceof PostInputError ? error.message : EMPTY_PHOTO_MESSAGE;
  }
}

/** A short-lived Storage signed URL. Public object links are refused. */
export function isPrivateInspirationUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.pathname.includes("/object/public/")) return false;
  if (!url.pathname.includes(`/object/sign/${INSPIRATION_BUCKET}/`)) return false;
  const token = url.searchParams.get("token");
  return typeof token === "string" && token.length > 0;
}

function uuidOf(value: string, label: "workspace" | "post" | "item"): string {
  const id = parseWorkspaceId(value);
  if (!id) {
    throw new PostInputError(
      label === "workspace" ? "Unknown workspace." : label === "post" ? "Unknown post." : "That item is already gone.",
    );
  }
  return id;
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function wholeNumber(value: unknown): number | null {
  const numeric = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof numeric !== "number" || !Number.isInteger(numeric) || numeric < 1) return null;
  return numeric;
}

type InputRow = {
  id?: unknown;
  workspace_id?: unknown;
  note?: unknown;
  status?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
};

function postInputFromRow(value: unknown, status: PostInputStatus = "open"): PostInput {
  if (!value || typeof value !== "object") throw new PostInputError("Couldn't load what you're writing. Try again.");
  const row = value as InputRow;
  const id = text(row.id);
  const workspaceId = text(row.workspace_id);
  const note = text(row.note);
  const createdAt = text(row.created_at);
  const updatedAt = text(row.updated_at);
  const parsedId = id ? parseWorkspaceId(id) : null;
  const parsedWorkspaceId = workspaceId ? parseWorkspaceId(workspaceId) : null;
  if (!parsedId || !parsedWorkspaceId || note === null || row.status !== status || !createdAt || !updatedAt) {
    throw new PostInputError("Couldn't load what you're writing. Try again.");
  }
  return { id: parsedId, workspaceId: parsedWorkspaceId, note, status, createdAt, updatedAt };
}

function inspirationFromRow(value: unknown): PostInspiration {
  if (!value || typeof value !== "object") throw new PostInputError("Couldn't load inspiration. Try again.");
  const row = value as Record<string, unknown>;
  const id = text(row.id);
  const workspaceId = text(row.workspace_id);
  const postInputId = text(row.post_input_id);
  const createdAt = text(row.created_at);
  const parsedId = id ? parseWorkspaceId(id) : null;
  const parsedWorkspaceId = workspaceId ? parseWorkspaceId(workspaceId) : null;
  const parsedPostId = postInputId ? parseWorkspaceId(postInputId) : null;
  if (!parsedId || !parsedWorkspaceId || !parsedPostId || !createdAt) {
    throw new PostInputError("Couldn't load inspiration. Try again.");
  }
  if (row.kind === "link") {
    const url = text(row.link_url);
    if (!url) throw new PostInputError("Couldn't load inspiration. Try again.");
    const readable = row.link_readable;
    if (readable !== null && readable !== false) {
      throw new PostInputError("Couldn't load inspiration. Try again.");
    }
    return {
      id: parsedId,
      workspaceId: parsedWorkspaceId,
      postInputId: parsedPostId,
      kind: "link",
      url,
      label: linkLabel(url),
      readable,
      createdAt,
    };
  }
  if (row.kind !== "image") throw new PostInputError("Couldn't load inspiration. Try again.");
  const path = text(row.path);
  const fileName = text(row.file_name);
  const contentType = text(row.content_type);
  const sizeBytes = wholeNumber(row.size_bytes);
  if (!path || !fileName || !contentType || sizeBytes === null) {
    throw new PostInputError("Couldn't load inspiration. Try again.");
  }
  return {
    id: parsedId,
    workspaceId: parsedWorkspaceId,
    postInputId: parsedPostId,
    kind: "image",
    path,
    sizeBytes,
    contentType: parsePhotoContentType(contentType),
    fileName,
    createdAt,
  };
}

function saveFailure(error: { message: string; code?: string } | null): PostInputError {
  const message = error?.message ?? "";
  if (message.includes(TOO_MANY_PHOTOS_MESSAGE)) return new PostInputError(TOO_MANY_PHOTOS_MESSAGE);
  if (message.includes(TOO_MANY_LINKS_MESSAGE)) return new PostInputError(TOO_MANY_LINKS_MESSAGE);
  if (error?.code === "23514" && message.toLowerCase().includes("note")) {
    return new PostInputError(LONG_NOTE_MESSAGE);
  }
  return new PostInputError("Couldn't save that. Try again.");
}

export async function openPostInput(
  supabase: SupabaseClient,
  workspaceId: string,
): Promise<PostInput | null> {
  const id = uuidOf(workspaceId, "workspace");
  const { data, error } = await supabase
    .from("post_inputs")
    .select(inputColumns)
    .eq("workspace_id", id)
    .eq("status", "open")
    .maybeSingle();
  if (error) throw new PostInputError("Couldn't load what you're writing. Try again.");
  if (!data) return null;
  return postInputFromRow(data);
}

async function listForInput(supabase: SupabaseClient, postInputId: string): Promise<PostInspiration[]> {
  const { data, error } = await supabase
    .from("post_inspirations")
    .select(inspirationColumns)
    .eq("post_input_id", postInputId)
    .order("created_at", { ascending: true });
  if (error) throw new PostInputError("Couldn't load inspiration. Try again.");
  if (!Array.isArray(data)) throw new PostInputError("Couldn't load inspiration. Try again.");
  return data.map(inspirationFromRow);
}

async function writeNote(supabase: SupabaseClient, id: string, note: string): Promise<PostInput> {
  const updated = await supabase
    .from("post_inputs")
    .update({ note })
    .eq("id", id)
    .select(inputColumns)
    .maybeSingle();
  if (updated.error || !updated.data) throw saveFailure(updated.error);
  return postInputFromRow(updated.data);
}

async function insertOpen(supabase: SupabaseClient, workspaceId: string, note: string): Promise<PostInput> {
  const inserted = await supabase
    .from("post_inputs")
    .insert({ workspace_id: workspaceId, note, status: "open" })
    .select(inputColumns)
    .single();
  if (inserted.error?.code === "23505") {
    const again = await openPostInput(supabase, workspaceId);
    if (!again) throw new PostInputError("Couldn't save that. Try again.");
    if (again.note === note) return again;
    return writeNote(supabase, again.id, note);
  }
  if (inserted.error || !inserted.data) throw saveFailure(inserted.error);
  return postInputFromRow(inserted.data);
}

async function ensureOpen(supabase: SupabaseClient, workspaceId: string, note: string): Promise<PostInput> {
  const existing = await openPostInput(supabase, workspaceId);
  if (!existing) return insertOpen(supabase, workspaceId, note);
  if (existing.note === note) return existing;
  return writeNote(supabase, existing.id, note);
}

export async function loadPostDraft(
  supabase: SupabaseClient,
  workspaceId: string,
): Promise<{ note: string; items: PostInspiration[] }> {
  const open = await openPostInput(supabase, workspaceId);
  if (!open) return { note: "", items: [] };
  return { note: open.note, items: await listForInput(supabase, open.id) };
}

const CHILD_TABLES = ["post_inspirations", "post_idea_sets", "post_briefs"] as const;

async function hasChild(
  supabase: SupabaseClient,
  table: (typeof CHILD_TABLES)[number],
  postInputId: string,
): Promise<boolean> {
  const { data, error } = await supabase.from(table).select("id").eq("post_input_id", postInputId).limit(1);
  if (error) throw new PostInputError("Couldn't load what you're writing. Try again.");
  return Array.isArray(data) && data.length > 0;
}

async function hasPhotoOriginal(supabase: SupabaseClient, postInputId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("post_photo_originals")
    .select("id")
    .eq("post_input_id", postInputId)
    .limit(1);
  if (error) throw new PostInputError("Couldn't load what you're writing. Try again.");
  return Array.isArray(data) && data.length > 0;
}

async function captureIsEmpty(supabase: SupabaseClient, id: string, note: string): Promise<boolean> {
  if (note.trim() !== "") return false;
  for (const table of CHILD_TABLES) {
    if (await hasChild(supabase, table, id)) return false;
  }
  if (await hasPhotoOriginal(supabase, id)) return false;
  return true;
}

async function hasDraft(supabase: SupabaseClient, postInputId: string): Promise<boolean> {
  const { data, error } = await supabase.from("post_drafts").select("id").eq("post_input_id", postInputId).limit(1);
  if (error) throw new PostInputError("Couldn't load what you're writing. Try again.");
  return Array.isArray(data) && data.length > 0;
}

async function hasLink(supabase: SupabaseClient, postInputId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("post_inspirations")
    .select("id")
    .eq("post_input_id", postInputId)
    .eq("kind", "link")
    .limit(1);
  if (error) throw new PostInputError("Couldn't load what you're writing. Try again.");
  return Array.isArray(data) && data.length > 0;
}

/**
 * Real work is a typed note, a link, an idea, a brief, or a generated draft.
 * An empty row, or a row that only holds an uploaded photo, is not real work.
 */
async function hasRealWork(supabase: SupabaseClient, id: string, note: string): Promise<boolean> {
  if (note.trim() !== "") return true;
  if (await hasChild(supabase, "post_idea_sets", id)) return true;
  if (await hasChild(supabase, "post_briefs", id)) return true;
  if (await hasDraft(supabase, id)) return true;
  if (await hasLink(supabase, id)) return true;
  return false;
}

async function markStatus(
  supabase: SupabaseClient,
  id: string,
  workspaceId: string,
  from: PostInputStatus,
  to: PostInputStatus,
): Promise<PostInput | null> {
  const updated = await supabase
    .from("post_inputs")
    .update({ status: to })
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .eq("status", from)
    .select(inputColumns)
    .maybeSingle();
  if (updated.error) throw new PostInputError("Couldn't save that. Try again.");
  if (!updated.data) return null;
  return postInputFromRow(updated.data, to);
}

export async function latestUnfinishedDraft(
  supabase: SupabaseClient,
  workspaceId: string,
): Promise<PostInput | null> {
  const workspace = uuidOf(workspaceId, "workspace");
  const { data, error } = await supabase
    .from("post_inputs")
    .select(inputColumns)
    .eq("workspace_id", workspace)
    .eq("status", "draft")
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);
  if (error || !Array.isArray(data)) throw new PostInputError("Couldn't load what you're writing. Try again.");
  for (const row of data) {
    const draft = postInputFromRow(row, "draft");
    if (await hasRealWork(supabase, draft.id, draft.note)) return draft;
  }
  return null;
}

/** Park an open capture that holds real work. An empty or photo-only one stays open. */
export async function startBlankPost(supabase: SupabaseClient, workspaceId: string): Promise<void> {
  const open = await openPostInput(supabase, workspaceId);
  if (!open) return;
  if (!(await hasRealWork(supabase, open.id, open.note))) return;
  const parked = await markStatus(supabase, open.id, open.workspaceId, "open", "draft");
  if (parked) return;
  const still = await openPostInput(supabase, workspaceId);
  if (!still || still.id !== open.id) return;
  throw new PostInputError("Couldn't start a new post. Try again.");
}

/**
 * Make the newest real draft the open capture.
 * A capture with a note, a link, an idea, a brief, or a generated draft is left alone.
 * An empty open shell is removed only after the real draft is open again.
 * A photo-only open shell is set aside so the real draft can open, and its files stay.
 */
export async function continueLastDraft(supabase: SupabaseClient, workspaceId: string): Promise<void> {
  const draft = await latestUnfinishedDraft(supabase, workspaceId);
  if (!draft) return;
  const open = await openPostInput(supabase, workspaceId);
  let emptyShellId: string | null = null;
  if (open) {
    if (await hasRealWork(supabase, open.id, open.note)) return;
    const parked = await markStatus(supabase, open.id, open.workspaceId, "open", "draft");
    if (!parked) {
      const still = await openPostInput(supabase, workspaceId);
      if (still) throw new PostInputError("Couldn't open that draft. Try again.");
    } else if (await captureIsEmpty(supabase, open.id, open.note)) {
      emptyShellId = open.id;
    }
  }
  const reopened = await markStatus(supabase, draft.id, draft.workspaceId, "draft", "open");
  if (!reopened) {
    const now = await openPostInput(supabase, workspaceId);
    if (now?.id !== draft.id) throw new PostInputError("Couldn't open that draft. Try again.");
  }
  if (!emptyShellId) return;
  const shell = await supabase
    .from("post_inputs")
    .select(inputColumns)
    .eq("id", emptyShellId)
    .eq("status", "draft")
    .maybeSingle();
  if (shell.error || !shell.data) return;
  const row = postInputFromRow(shell.data, "draft");
  if (!(await captureIsEmpty(supabase, row.id, row.note))) return;
  await supabase.from("post_inputs").delete().eq("id", row.id).eq("status", "draft").select("id");
}

export async function loadNewPostScreen(
  supabase: SupabaseClient,
  workspaceId: string,
): Promise<{ note: string; items: PostInspiration[]; continueDraft: boolean }> {
  const open = await openPostInput(supabase, workspaceId);
  if (!open) {
    const draft = await latestUnfinishedDraft(supabase, workspaceId);
    return { note: "", items: [], continueDraft: draft !== null };
  }
  const items = await listForInput(supabase, open.id);
  if (await hasRealWork(supabase, open.id, open.note)) return { note: open.note, items, continueDraft: false };
  const draft = await latestUnfinishedDraft(supabase, workspaceId);
  return { note: open.note, items, continueDraft: draft !== null };
}

export async function ensurePostInput(
  supabase: SupabaseClient,
  workspaceId: string,
  note: string,
): Promise<PostInput> {
  return ensureOpen(supabase, workspaceId, parseNote(note));
}

/**
 * A photo-first post does not continue the open capture.
 * Only real work is parked: a note, a link, an idea, a brief, or a generated draft.
 * An empty capture, or one that only holds a photo, stays open and is reused.
 * Stored photo files are left where they are.
 */
export async function beginPhotoStartInput(supabase: SupabaseClient, workspaceId: string): Promise<PostInput> {
  const open = await openPostInput(supabase, workspaceId);
  if (open && (await hasRealWork(supabase, open.id, open.note))) {
    const parked = await markStatus(supabase, open.id, open.workspaceId, "open", "draft");
    if (!parked) {
      const still = await openPostInput(supabase, workspaceId);
      if (still?.id === open.id) throw new PostInputError("Couldn't start a new post. Try again.");
    }
  }
  return ensurePostInput(supabase, workspaceId, "");
}

export async function savePostNote(
  supabase: SupabaseClient,
  workspaceId: string,
  note: string,
): Promise<boolean> {
  const parsed = parseNote(note);
  const workspace = uuidOf(workspaceId, "workspace");
  const existing = await openPostInput(supabase, workspace);
  if (!existing) {
    if (parsed === "") return false;
    await insertOpen(supabase, workspace, parsed);
    return true;
  }
  if (existing.note === parsed) return false;
  await writeNote(supabase, existing.id, parsed);
  return true;
}

export async function addPostLink(
  supabase: SupabaseClient,
  workspaceId: string,
  note: string,
  rawLink: string,
): Promise<PostLink> {
  const parsed = parseLink(rawLink);
  const row = await ensureOpen(supabase, workspaceId, parseNote(note));
  const items = await listForInput(supabase, row.id);
  if (items.filter((item) => item.kind === "link").length >= LINK_MAX_COUNT) {
    throw new PostInputError(TOO_MANY_LINKS_MESSAGE);
  }
  const inserted = await supabase
    .from("post_inspirations")
    .insert({
      workspace_id: row.workspaceId,
      post_input_id: row.id,
      kind: "link",
      link_url: parsed.url,
      link_readable: parsed.readable,
    })
    .select(inspirationColumns)
    .single();
  if (inserted.error || !inserted.data) throw saveFailure(inserted.error);
  const item = inspirationFromRow(inserted.data);
  if (item.kind !== "link") throw new PostInputError("Couldn't save that. Try again.");
  return item;
}

function extensionFor(contentType: PhotoContentType): string {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return "jpg";
}

export async function addPostPhoto(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    note: string;
    bytes: Uint8Array;
    contentType: string;
    fileName: string;
  },
): Promise<PostImage> {
  const bytes = parsePhotoBytes(input.bytes);
  const fileName = parsePhotoFileName(input.fileName);
  const contentType = parsePhotoContentType(input.contentType);
  const row = await ensureOpen(supabase, input.workspaceId, parseNote(input.note));
  const items = await listForInput(supabase, row.id);
  if (items.filter((item) => item.kind === "image").length >= PHOTO_MAX_COUNT) {
    throw new PostInputError(TOO_MANY_PHOTOS_MESSAGE);
  }
  const path = `${row.workspaceId}/${row.id}/${crypto.randomUUID()}.${extensionFor(contentType)}`;
  const uploaded = await supabase.storage.from(INSPIRATION_BUCKET).upload(path, bytes, {
    contentType,
    upsert: false,
  });
  if (uploaded.error) throw new PostInputError("Couldn't save that photo. Try again.");

  const inserted = await supabase
    .from("post_inspirations")
    .insert({
      workspace_id: row.workspaceId,
      post_input_id: row.id,
      kind: "image",
      path,
      size_bytes: bytes.byteLength,
      content_type: contentType,
      file_name: fileName,
    })
    .select(inspirationColumns)
    .single();
  if (inserted.error || !inserted.data) {
    await supabase.storage.from(INSPIRATION_BUCKET).remove([path]);
    throw saveFailure(inserted.error);
  }
  const item = inspirationFromRow(inserted.data);
  if (item.kind !== "image") throw new PostInputError("Couldn't save that photo. Try again.");
  return item;
}

export async function signedUrlForPostPhoto(supabase: SupabaseClient, photo: PostImage): Promise<string> {
  const url = await signedInspirationUrl(supabase, photo.path);
  if (!url) throw new PostInputError("Photo link was not private.");
  return url;
}

/** A short-lived private link, or "" when the file cannot be shown. Never a public object URL. */
export async function signedInspirationUrl(supabase: SupabaseClient, path: string): Promise<string> {
  if (!path) return "";
  const signed = await supabase.storage.from(INSPIRATION_BUCKET).createSignedUrl(path, INSPIRATION_URL_SECONDS);
  const url = signed.data?.signedUrl ?? "";
  if (signed.error || !isPrivateInspirationUrl(url)) return "";
  return url;
}

export async function removePostInspiration(
  supabase: SupabaseClient,
  workspaceId: string,
  inspirationId: string,
): Promise<void> {
  const open = await openPostInput(supabase, workspaceId);
  if (!open) throw new PostInputError("That item is already gone.");
  const itemId = uuidOf(inspirationId, "item");
  const items = await listForInput(supabase, open.id);
  const item = items.find((entry) => entry.id === itemId);
  if (!item) throw new PostInputError("That item is already gone.");
  // The file stays in private storage. This only takes the photo off the open note,
  // so a picture another draft already stored can still be opened.
  const deleted = await supabase.from("post_inspirations").delete().eq("id", item.id).select("id");
  if (deleted.error) throw new PostInputError("Couldn't remove that. Try again.");
  if (!Array.isArray(deleted.data) || deleted.data.length === 0) {
    throw new PostInputError("That item is already gone.");
  }
}
