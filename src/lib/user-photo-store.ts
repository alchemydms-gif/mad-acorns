// Loads a photo the owner chose as the picture, and refuses one from another workspace.
// The caller's Supabase client is used, so row security applies as well as the checks here.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { GenerateImageInput } from "@/lib/ai/gateway";
import { DRAFT_IMAGE_BUCKET } from "@/lib/draft-image";
import { INSPIRATION_BUCKET, PHOTO_MAX_BYTES, PHOTO_SIZE_MESSAGE, PHOTO_TYPE_MESSAGE, parsePhotoBytes, parsePhotoFileName, signedInspirationUrl } from "@/lib/post-inputs";
import { jpegInput } from "@/lib/photo-caption";
import {
  ORIGINAL_BUCKET,
  ORIGINAL_MAX_BYTES,
  ORIGINAL_TOO_BIG_MESSAGE,
  PHOTO_NOT_IN_WORKSPACE,
  PHOTO_READ_MESSAGE,
  PHOTO_SAVE_MESSAGE,
  isJpeg,
  originalContentType,
  originalExtension,
  parseUserPhotoChoice,
  pathInWorkspace,
  referencePhotoProblem,
  shrunkPathForOriginal,
  sniffOriginal,
  versionOnePhotoPath,
  type PictureSource,
  type ReferencePhotoRow,
  type UserPhotoChoice,
} from "@/lib/user-photo";

export type LoadedUserPhoto = {
  bytes: Uint8Array;
  contentType: "image/jpeg";
  extension: "jpg";
  originalBucket: UserPhotoChoice["originalBucket"];
  originalPath: string;
  fileName: string;
};

export type ReferencePhotoOption = {
  id: string;
  fileName: string;
  url: string;
};

async function downloadBytes(
  supabase: SupabaseClient,
  bucket: string,
  path: string,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const downloaded = await supabase.storage.from(bucket).download(path);
  if (downloaded.error || !downloaded.data) return null;
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  if (bytes.byteLength < 1 || bytes.byteLength > maxBytes) return null;
  return bytes;
}

export async function readReferencePhoto(
  supabase: SupabaseClient,
  workspaceId: string,
  inspirationId: string,
): Promise<ReferencePhotoRow | null> {
  const found = await supabase
    .from("post_inspirations")
    .select("id, workspace_id, path, kind, file_name, content_type")
    .eq("id", inspirationId)
    .maybeSingle();
  if (found.error || !found.data) return null;
  const row = found.data;
  const id = typeof row.id === "string" ? row.id : "";
  const owner = typeof row.workspace_id === "string" ? row.workspace_id : "";
  const path = typeof row.path === "string" ? row.path : "";
  if (owner !== workspaceId || !pathInWorkspace(workspaceId, path)) return null;
  return {
    id,
    workspaceId: owner,
    path,
    kind: typeof row.kind === "string" ? row.kind : "",
    fileName: typeof row.file_name === "string" ? row.file_name : "",
    contentType: typeof row.content_type === "string" ? row.content_type : "",
  };
}

/** A reference photo from another workspace is refused, even if the caller names its id. */
export async function referenceChoiceForWorkspace(
  supabase: SupabaseClient,
  workspaceId: string,
  inspirationId: string,
): Promise<{ photo: UserPhotoChoice } | { error: string }> {
  const row = await readReferencePhoto(supabase, workspaceId, inspirationId);
  const problem = referencePhotoProblem(workspaceId, inspirationId, row);
  if (problem || !row) return { error: problem ?? PHOTO_NOT_IN_WORKSPACE };
  return {
    photo: {
      kind: "reference",
      fileName: row.fileName || "Photo",
      shrunkPath: row.path,
      originalPath: row.path,
      originalBucket: "post-inspiration-images",
      inspirationId: row.id,
    },
  };
}

export async function listReferencePhotoOptions(
  supabase: SupabaseClient,
  workspaceId: string,
): Promise<ReferencePhotoOption[]> {
  const listed = await supabase
    .from("post_inspirations")
    .select("id, workspace_id, file_name, kind, path")
    .eq("workspace_id", workspaceId)
    .eq("kind", "image")
    .order("created_at", { ascending: false })
    .limit(40);
  if (listed.error || !Array.isArray(listed.data)) return [];
  const rows: { id: string; fileName: string; path: string }[] = [];
  for (const row of listed.data) {
    const id = typeof row.id === "string" ? row.id : "";
    const owner = typeof row.workspace_id === "string" ? row.workspace_id : "";
    const fileName = typeof row.file_name === "string" ? row.file_name.trim() : "";
    const path = typeof row.path === "string" ? row.path : "";
    if (!id || owner !== workspaceId || !fileName || !path) continue;
    rows.push({ id, fileName, path });
  }
  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      fileName: row.fileName,
      url: await signedInspirationUrl(supabase, row.path),
    })),
  );
}

export async function storeUploadedUserPhoto(
  supabase: SupabaseClient,
  input: { workspaceId: string; postInputId: string; shrunk: Uint8Array; originalPath: string; fileName: string },
): Promise<{ photo: UserPhotoChoice } | { error: string }> {
  const fileName = parsePhotoFileName(input.fileName);
  const extension = originalExtension(fileName);
  const contentType = extension ? originalContentType(extension) : null;
  if (!extension || !contentType) return { error: PHOTO_TYPE_MESSAGE };
  if (!pathInWorkspace(input.workspaceId, input.originalPath)) return { error: PHOTO_NOT_IN_WORKSPACE };
  if (input.originalPath.split("/")[1] !== input.postInputId) return { error: PHOTO_NOT_IN_WORKSPACE };
  let shrunk: Uint8Array;
  try {
    shrunk = parsePhotoBytes(input.shrunk);
  } catch (error) {
    const message = error instanceof Error ? error.message : PHOTO_READ_MESSAGE;
    return { error: message === PHOTO_SIZE_MESSAGE ? message : PHOTO_READ_MESSAGE };
  }
  if (!isJpeg(shrunk) || shrunk.byteLength > PHOTO_MAX_BYTES) return { error: PHOTO_READ_MESSAGE };
  const shrunkPath = shrunkPathForOriginal(input.originalPath);
  if (!shrunkPath) return { error: PHOTO_NOT_IN_WORKSPACE };
  const original = await downloadBytes(supabase, ORIGINAL_BUCKET, input.originalPath, ORIGINAL_MAX_BYTES + 1);
  if (!original) return { error: PHOTO_READ_MESSAGE };
  if (original.byteLength > ORIGINAL_MAX_BYTES) {
    await supabase.storage.from(ORIGINAL_BUCKET).remove([input.originalPath]);
    return { error: ORIGINAL_TOO_BIG_MESSAGE };
  }
  if (!sniffOriginal(original, extension)) {
    await supabase.storage.from(ORIGINAL_BUCKET).remove([input.originalPath]);
    return { error: PHOTO_READ_MESSAGE };
  }
  const uploaded = await supabase.storage.from(INSPIRATION_BUCKET).upload(shrunkPath, shrunk, {
    contentType: "image/jpeg",
    upsert: false,
  });
  if (uploaded.error) return { error: PHOTO_SAVE_MESSAGE };
  const inserted = await supabase.from("post_photo_originals").insert({
    workspace_id: input.workspaceId,
    post_input_id: input.postInputId,
    path: input.originalPath,
    content_type: contentType,
    size_bytes: original.byteLength,
    file_name: fileName,
  }).select("id");
  if (inserted.error || !Array.isArray(inserted.data) || inserted.data.length !== 1) {
    await supabase.storage.from(INSPIRATION_BUCKET).remove([shrunkPath]);
    await supabase.storage.from(ORIGINAL_BUCKET).remove([input.originalPath]);
    return { error: PHOTO_SAVE_MESSAGE };
  }
  return {
    photo: {
      kind: "upload",
      fileName,
      shrunkPath,
      originalPath: input.originalPath,
      originalBucket: ORIGINAL_BUCKET,
      inspirationId: null,
    },
  };
}

export async function loadUserPhotoBytes(
  supabase: SupabaseClient,
  workspaceId: string,
  source: PictureSource,
  raw: unknown,
): Promise<{ photo: LoadedUserPhoto } | { error: string } | null> {
  if (source !== "user_photo") return null;
  const choice = parseUserPhotoChoice(raw, workspaceId);
  if (!choice || !pathInWorkspace(workspaceId, choice.shrunkPath) || !pathInWorkspace(workspaceId, choice.originalPath)) {
    return { error: PHOTO_NOT_IN_WORKSPACE };
  }
  let preferredPath = "";
  if (choice.kind === "reference") {
    if (!choice.inspirationId) return { error: PHOTO_NOT_IN_WORKSPACE };
    const checked = await referenceChoiceForWorkspace(supabase, workspaceId, choice.inspirationId);
    if ("error" in checked) return checked;
    if (checked.photo.shrunkPath !== choice.shrunkPath) return { error: PHOTO_NOT_IN_WORKSPACE };
  } else {
    const row = await supabase
      .from("post_photo_originals")
      .select("workspace_id, path")
      .eq("path", choice.originalPath)
      .maybeSingle();
    const owner = typeof row.data?.workspace_id === "string" ? row.data.workspace_id : "";
    const path = typeof row.data?.path === "string" ? row.data.path : "";
    if (row.error || owner !== workspaceId || path !== choice.originalPath) return { error: PHOTO_NOT_IN_WORKSPACE };
    preferredPath = shrunkPathForOriginal(choice.originalPath) ?? "";
  }
  // An upload's shrunk file is named from the original. A client path that
  // names some other photo is not used when that file is present.
  let bytes: Uint8Array | null = null;
  if (preferredPath && preferredPath !== choice.shrunkPath && pathInWorkspace(workspaceId, preferredPath)) {
    const preferred = await downloadBytes(supabase, INSPIRATION_BUCKET, preferredPath, PHOTO_MAX_BYTES);
    if (preferred && isJpeg(preferred)) bytes = preferred;
  }
  if (!bytes) bytes = await downloadBytes(supabase, INSPIRATION_BUCKET, choice.shrunkPath, PHOTO_MAX_BYTES);
  if (!bytes || !isJpeg(bytes)) return { error: PHOTO_READ_MESSAGE };
  if (choice.kind === "upload") {
    const original = await downloadBytes(supabase, ORIGINAL_BUCKET, choice.originalPath, ORIGINAL_MAX_BYTES);
    if (!original) return { error: PHOTO_READ_MESSAGE };
  }
  return {
    photo: {
      bytes,
      contentType: "image/jpeg",
      extension: "jpg",
      originalBucket: choice.originalBucket,
      originalPath: choice.originalPath,
      fileName: choice.fileName,
    },
  };
}

/** The version-1 JPEG in the draft picture bucket. Never the 25 MB original. */
export async function loadVersionOnePhoto(
  supabase: SupabaseClient,
  workspaceId: string,
  source: PictureSource,
  imagePath: string | null,
): Promise<{ image: GenerateImageInput } | { error: string } | null> {
  const located = versionOnePhotoPath(workspaceId, source, imagePath);
  if (!located) return null;
  if ("error" in located) return located;
  const bytes = await downloadBytes(supabase, DRAFT_IMAGE_BUCKET, located.path, PHOTO_MAX_BYTES);
  const image = bytes ? jpegInput(bytes) : null;
  if (!image) return { error: PHOTO_READ_MESSAGE };
  return { image };
}
