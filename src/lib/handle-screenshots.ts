// Screenshots for "Learn it from examples".
// The picture lives in a private Storage bucket. Postgres keeps only the link.
// Callers pass a Supabase client. This module does not call a platform or a model.

import type { SupabaseClient } from "@supabase/supabase-js";
import { getHandle, HandleDataError } from "@/lib/handles";
import { parseWorkspaceId } from "@/lib/workspace-choice";

export const HANDLE_EXAMPLE_BUCKET = "handle-example-screenshots";
// 4 MB stays under Vercel's request body limit of about 4.5 MB.
export const SCREENSHOT_MAX_BYTES = 4 * 1024 * 1024;
export const SCREENSHOT_CONTENT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export type ScreenshotContentType = (typeof SCREENSHOT_CONTENT_TYPES)[number];

export type HandleExampleScreenshot = {
  id: string;
  workspaceId: string;
  handleId: string;
  path: string;
  sizeBytes: number;
  contentType: ScreenshotContentType;
  createdAt: string;
};

export type NewHandleScreenshot = {
  workspaceId: string;
  handleId: string;
  bytes: Uint8Array;
  contentType: string;
};

const columns = "id, workspace_id, handle_id, path, size_bytes, content_type, created_at";

export function parseScreenshotContentType(value: string): ScreenshotContentType {
  const contentType = value.trim().toLowerCase();
  if (!(SCREENSHOT_CONTENT_TYPES as readonly string[]).includes(contentType)) {
    throw new HandleDataError("Use a PNG, JPEG, or WebP image.");
  }
  return contentType as ScreenshotContentType;
}

export const SCREENSHOT_URL_SECONDS = 15 * 60;

export function parseScreenshotByteLength(byteLength: number): number {
  if (!Number.isInteger(byteLength) || byteLength < 1) {
    throw new HandleDataError("Choose an image first.");
  }
  if (byteLength > SCREENSHOT_MAX_BYTES) {
    throw new HandleDataError("Each screenshot must be 4 MB or smaller.");
  }
  return byteLength;
}

export function parseScreenshotBytes(bytes: Uint8Array): Uint8Array {
  if (!(bytes instanceof Uint8Array)) {
    throw new HandleDataError("Choose an image first.");
  }
  parseScreenshotByteLength(bytes.byteLength);
  return bytes;
}

/** A short-lived Storage signed URL. Public object links are refused. */
export function isPrivateSignedUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const path = url.pathname;
  if (path.includes("/object/public/")) return false;
  if (!path.includes(`/object/sign/${HANDLE_EXAMPLE_BUCKET}/`)) return false;
  const token = url.searchParams.get("token");
  return typeof token === "string" && token.length > 0;
}

function extensionFor(contentType: ScreenshotContentType): string {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return "jpg";
}

type ScreenshotRow = {
  id?: unknown;
  workspace_id?: unknown;
  handle_id?: unknown;
  path?: unknown;
  size_bytes?: unknown;
  content_type?: unknown;
  created_at?: unknown;
};

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function wholeNumber(value: unknown): number | null {
  const numeric = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof numeric !== "number" || !Number.isInteger(numeric) || numeric < 1) return null;
  return numeric;
}

function screenshotFromRow(value: unknown): HandleExampleScreenshot {
  if (!value || typeof value !== "object") throw new HandleDataError("Screenshot row was incomplete.");
  const row = value as ScreenshotRow;
  const id = text(row.id);
  const workspaceId = text(row.workspace_id);
  const handleId = text(row.handle_id);
  const path = text(row.path);
  const contentType = text(row.content_type);
  const createdAt = text(row.created_at);
  const sizeBytes = wholeNumber(row.size_bytes);
  if (!id || !workspaceId || !handleId || !path || !contentType || !createdAt || sizeBytes === null) {
    throw new HandleDataError("Screenshot row was incomplete.");
  }
  return {
    id,
    workspaceId,
    handleId,
    path,
    sizeBytes,
    contentType: parseScreenshotContentType(contentType),
    createdAt,
  };
}

async function ownedHandle(supabase: SupabaseClient, workspaceId: string, handleId: string) {
  const workspace = parseWorkspaceId(workspaceId);
  if (!workspace) throw new HandleDataError("Unknown workspace.");
  const handle = await getHandle(supabase, handleId);
  if (!handle || handle.workspaceId !== workspace) {
    throw new HandleDataError("No handle with that id.");
  }
  return handle;
}

export async function listHandleScreenshots(
  supabase: SupabaseClient,
  workspaceId: string,
  handleId: string,
): Promise<HandleExampleScreenshot[]> {
  const handle = await ownedHandle(supabase, workspaceId, handleId);
  const { data, error } = await supabase
    .from("handle_example_screenshots")
    .select(columns)
    .eq("handle_id", handle.id)
    .order("created_at", { ascending: true });
  if (error) throw new HandleDataError(`Screenshot lookup failed: ${error.message}`);
  if (!Array.isArray(data)) throw new HandleDataError("Screenshot lookup failed.");
  return data.map(screenshotFromRow);
}

export async function addHandleScreenshot(
  supabase: SupabaseClient,
  input: NewHandleScreenshot,
): Promise<HandleExampleScreenshot> {
  const contentType = parseScreenshotContentType(input.contentType);
  const bytes = parseScreenshotBytes(input.bytes);
  const handle = await ownedHandle(supabase, input.workspaceId, input.handleId);
  const path = `${handle.workspaceId}/${handle.id}/${crypto.randomUUID()}.${extensionFor(contentType)}`;
  const uploaded = await supabase.storage.from(HANDLE_EXAMPLE_BUCKET).upload(path, bytes, {
    contentType,
    upsert: false,
  });
  if (uploaded.error) throw new HandleDataError(`Screenshot save failed: ${uploaded.error.message}`);

  const inserted = await supabase
    .from("handle_example_screenshots")
    .insert({
      workspace_id: handle.workspaceId,
      handle_id: handle.id,
      path,
      size_bytes: bytes.byteLength,
      content_type: contentType,
    })
    .select(columns)
    .single();
  if (inserted.error || !inserted.data) {
    await supabase.storage.from(HANDLE_EXAMPLE_BUCKET).remove([path]);
    throw new HandleDataError(`Screenshot save failed: ${inserted.error?.message ?? "missing row"}`);
  }
  return screenshotFromRow(inserted.data);
}

export async function readHandleScreenshot(
  supabase: SupabaseClient,
  screenshotId: string,
): Promise<{ screenshot: HandleExampleScreenshot; bytes: Uint8Array }> {
  const { data, error } = await supabase
    .from("handle_example_screenshots")
    .select(columns)
    .eq("id", screenshotId)
    .maybeSingle();
  if (error) throw new HandleDataError(`Screenshot lookup failed: ${error.message}`);
  if (!data) throw new HandleDataError("No screenshot with that id.");
  const screenshot = screenshotFromRow(data);
  const downloaded = await supabase.storage.from(HANDLE_EXAMPLE_BUCKET).download(screenshot.path);
  if (downloaded.error || !downloaded.data) {
    throw new HandleDataError(`Screenshot lookup failed: ${downloaded.error?.message ?? "missing file"}`);
  }
  return { screenshot, bytes: new Uint8Array(await downloaded.data.arrayBuffer()) };
}

export async function signedUrlForHandleScreenshot(
  supabase: SupabaseClient,
  screenshot: HandleExampleScreenshot,
): Promise<string> {
  const signed = await supabase.storage
    .from(HANDLE_EXAMPLE_BUCKET)
    .createSignedUrl(screenshot.path, SCREENSHOT_URL_SECONDS);
  const url = signed.data?.signedUrl;
  if (signed.error || !url || !isPrivateSignedUrl(url)) {
    throw new HandleDataError("Screenshot link was not private.");
  }
  return url;
}

export async function removeHandleScreenshot(supabase: SupabaseClient, screenshotId: string): Promise<void> {
  const { data, error } = await supabase
    .from("handle_example_screenshots")
    .select(columns)
    .eq("id", screenshotId)
    .maybeSingle();
  if (error) throw new HandleDataError(`Screenshot lookup failed: ${error.message}`);
  if (!data) throw new HandleDataError("No screenshot with that id.");
  const screenshot = screenshotFromRow(data);
  const removed = await supabase.storage.from(HANDLE_EXAMPLE_BUCKET).remove([screenshot.path]);
  if (removed.error) throw new HandleDataError(`Screenshot delete failed: ${removed.error.message}`);
  const deleted = await supabase.from("handle_example_screenshots").delete().eq("id", screenshot.id).select("id");
  if (deleted.error) throw new HandleDataError(`Screenshot delete failed: ${deleted.error.message}`);
  if (!Array.isArray(deleted.data) || deleted.data.length === 0) {
    throw new HandleDataError("No screenshot with that id.");
  }
}
