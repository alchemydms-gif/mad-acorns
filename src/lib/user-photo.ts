// "Use my photo" chooses the picture. It does not call a model.
// The shrunk JPEG becomes version 1. The untouched original stays in private storage.
// A reference photo already stored for the workspace uses that file as the original.

export const PICTURE_SOURCE_AI = "ai";
export const PICTURE_SOURCE_PHOTO = "user_photo";
export const ORIGINAL_BUCKET = "post-photo-originals";
export const ORIGINAL_MAX_BYTES = 25 * 1024 * 1024;
export const ORIGINAL_TOO_BIG_MESSAGE = "This photo is over 25 MB. Choose a smaller one so we can keep your original.";
export const CHOOSE_PHOTO_MESSAGE = "Choose a photo, or switch back to Make an AI picture.";
export const PHOTO_NOT_IN_WORKSPACE = "That photo isn't in this workspace.";
export const PHOTO_READ_MESSAGE = "Couldn't read that photo. Try another one.";
export const PHOTO_SAVE_MESSAGE = "Couldn't save that photo. Try again.";
export const YOUR_PHOTO = "Your photo";
export const PHOTO_VERSION_LABEL = "Version 1 of 1";
export const PHOTO_HISTORY_LABEL = "Version 1 of 1 · Your photo";
export const PHOTO_BUTTONS_NOTE =
  "Redo picture stays off, so your photo is not replaced. Change with my notes and Precise edit change this photo. Your original file is kept.";
export const REDO_BOTH_PHOTO_NOTE = "Your photo stays. Redo both rewrites the caption only.";
export const PHOTO_REDO_STAYS = "Redo picture stays off for your photo. Change with my notes and Precise edit change the photo.";
export const BACK_TO_ORIGINAL_PHOTO = "Back to my original photo";
export const BACK_TO_ORIGINAL_UNAVAILABLE = "This photo has no edited version to leave.";
export const BACK_TO_ORIGINAL_FAILED = "Couldn't go back to your photo. Try again.";
export const NO_PICTURE_COST_NOTE = "No picture cost. The caption is still charged.";
export const PHOTO_CAPTION_NOTE = "The caption and alt text are written from your photo. That call counts toward the monthly cap.";
export const DRAFT_PHOTO_MISSING = "This draft has no photo, so the caption was not written.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_PART = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

export type PictureSource = "ai" | "user_photo";

export type OriginalBucket = "post-photo-originals" | "post-inspiration-images";

export type UserPhotoChoice = {
  kind: "upload" | "reference";
  fileName: string;
  shrunkPath: string;
  originalPath: string;
  originalBucket: OriginalBucket;
  inspirationId: string | null;
};

export type ReferencePhotoRow = {
  id: string;
  workspaceId: string;
  path: string;
  kind: string;
  fileName: string;
  contentType: string;
};

export function pictureSourceOf(value: unknown): PictureSource {
  return value === PICTURE_SOURCE_PHOTO ? PICTURE_SOURCE_PHOTO : PICTURE_SOURCE_AI;
}

/** An AI picture reserves a picture cost. A photo post does not. */
export function reservesPictureCost(source: PictureSource): boolean {
  return source !== PICTURE_SOURCE_PHOTO;
}

/** Redo picture would replace the photo with a new picture from the brief. */
export function hidesRedoPicture(source: PictureSource): boolean {
  return source === PICTURE_SOURCE_PHOTO;
}

/**
 * Back to my original photo is on once this draft's photo has an AI-edited version.
 * A missing source is not treated as an edit, so an ordinary AI picture does not show it.
 */
export function showsOriginalPhotoButton(pictures: readonly { source?: PictureSource }[]): boolean {
  let photo = false;
  let edited = false;
  for (const picture of pictures) {
    if (picture.source === PICTURE_SOURCE_PHOTO) photo = true;
    else if (picture.source === PICTURE_SOURCE_AI) edited = true;
  }
  return photo && edited;
}

/**
 * Redo both would make a new AI picture and show that instead of the photo.
 * On a photo version it rewrites the caption only.
 */
export function redoBothPiece(source: PictureSource, piece: "image" | "caption" | "both"): "image" | "caption" | "both" {
  if (source === PICTURE_SOURCE_PHOTO && piece === "both") return "caption";
  return piece;
}

export function photoRedoBothLabel(captionLabel: string | null): string {
  if (!captionLabel) return "Redo both";
  return captionLabel.replace("Redo caption", "Redo both · caption only");
}

/**
 * The shrunk JPEG saved as version 1. A path from another workspace is refused.
 * The untouched original is a different bucket and is not this path.
 */
export function versionOnePhotoPath(
  workspaceId: string,
  source: PictureSource,
  imagePath: string | null,
): { path: string } | { error: string } | null {
  if (source !== PICTURE_SOURCE_PHOTO) return null;
  if (!imagePath || !pathInWorkspace(workspaceId, imagePath)) return { error: PHOTO_NOT_IN_WORKSPACE };
  return { path: imagePath };
}

export function pathInWorkspace(workspaceId: string, path: string): boolean {
  if (!UUID.test(workspaceId) || path.includes("..")) return false;
  const parts = path.split("/");
  if (parts.length !== 3 || parts[0] !== workspaceId) return false;
  if (!UUID.test(parts[1] ?? "")) return false;
  return FILE_PART.test(parts[2] ?? "");
}

export function originalExtension(fileName: string): string | null {
  const name = fileName.trim().toLowerCase();
  if (name.endsWith(".png")) return "png";
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "jpg";
  if (name.endsWith(".webp")) return "webp";
  if (name.endsWith(".heic")) return "heic";
  if (name.endsWith(".heif")) return "heif";
  return null;
}

export function originalContentType(extension: string): string | null {
  if (extension === "png") return "image/png";
  if (extension === "jpg") return "image/jpeg";
  if (extension === "webp") return "image/webp";
  if (extension === "heic") return "image/heic";
  if (extension === "heif") return "image/heif";
  return null;
}

export function originalObjectPath(workspaceId: string, postInputId: string, photoId: string, extension: string): string {
  return `${workspaceId}/${postInputId}/${photoId}.${extension}`;
}

export function shrunkObjectPath(workspaceId: string, postInputId: string, photoId: string): string {
  return `${workspaceId}/${postInputId}/${photoId}.jpg`;
}

/**
 * The shrunk JPEG that belongs to an uploaded original.
 * The id is taken from the original's own file name, so a client cannot point
 * this post at a different file by sending another path.
 */
export function shrunkPathForOriginal(originalPath: string): string | null {
  const parts = originalPath.split("/");
  const workspaceId = parts[0] ?? "";
  const postInputId = parts[1] ?? "";
  const file = parts[2] ?? "";
  if (!pathInWorkspace(workspaceId, originalPath)) return null;
  const dot = file.lastIndexOf(".");
  if (dot <= 0) return null;
  const photoId = file.slice(0, dot);
  if (!UUID.test(photoId)) return null;
  return shrunkObjectPath(workspaceId, postInputId, photoId);
}

function oneLine(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return Array.from(value.replace(/\s+/g, " ").trim()).slice(0, max).join("");
}

export function parseUserPhotoChoice(value: unknown, workspaceId?: string): UserPhotoChoice | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const kind = row.kind === "upload" || row.kind === "reference" ? row.kind : "";
  const fileName = oneLine(row.fileName, 120);
  const shrunkPath = typeof row.shrunkPath === "string" ? row.shrunkPath : "";
  const originalPath = typeof row.originalPath === "string" ? row.originalPath : "";
  const originalBucket = row.originalBucket === ORIGINAL_BUCKET || row.originalBucket === "post-inspiration-images" ? row.originalBucket : "";
  const inspirationId = typeof row.inspirationId === "string" && UUID.test(row.inspirationId) ? row.inspirationId : null;
  if (!kind || !fileName || !originalBucket) return null;
  if (!pathInWorkspace(workspaceId ?? shrunkPath.split("/")[0] ?? "", shrunkPath)) return null;
  if (!pathInWorkspace(shrunkPath.split("/")[0] ?? "", originalPath)) return null;
  if (shrunkPath.split("/")[0] !== originalPath.split("/")[0]) return null;
  if (workspaceId && !pathInWorkspace(workspaceId, shrunkPath)) return null;
  if (kind === "reference") {
    if (!inspirationId || originalBucket !== "post-inspiration-images" || originalPath !== shrunkPath) return null;
  } else if (inspirationId || originalBucket !== ORIGINAL_BUCKET || !shrunkPath.endsWith(".jpg")) {
    return null;
  }
  return { kind, fileName, shrunkPath, originalPath, originalBucket, inspirationId };
}

export function referencePhotoProblem(workspaceId: string, inspirationId: string, row: ReferencePhotoRow | null): string | null {
  if (!UUID.test(workspaceId) || !UUID.test(inspirationId)) return PHOTO_NOT_IN_WORKSPACE;
  if (!row || row.id !== inspirationId || row.workspaceId !== workspaceId) return PHOTO_NOT_IN_WORKSPACE;
  if (row.kind !== "image" || !pathInWorkspace(workspaceId, row.path)) return PHOTO_NOT_IN_WORKSPACE;
  return null;
}

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export function sniffOriginal(bytes: Uint8Array, extension: string): boolean {
  if (extension === "jpg") return isJpeg(bytes);
  if (extension === "png") {
    return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (extension === "webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (extension === "heic" || extension === "heif") {
    if (bytes.length < 12) return false;
    const box = String.fromCharCode(...bytes.slice(4, Math.min(bytes.length, 32)));
    return box.startsWith("ftyp") && /heic|heif|mif1|msf1/i.test(box);
  }
  return false;
}
