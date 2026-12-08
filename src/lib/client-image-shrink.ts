// Resize a picture in the browser before it is uploaded.
// Screenshots and new-post photos both use this. The long side stays at most
// 1600 pixels, and the file comes back as a JPEG.
// This file does not upload anything and does not call a model.

import { screenshotFileProblem } from "@/lib/handle-form";
import { SCREENSHOT_MAX_BYTES } from "@/lib/handle-screenshots";
import { EMPTY_PHOTO_MESSAGE, PHOTO_MAX_BYTES, PHOTO_SIZE_MESSAGE, photoFileProblem } from "@/lib/post-inputs";

export const SHRINK_MAX_LONG_SIDE = 1600;
export const JPEG_QUALITY = 0.85;
export const JPEG_MIME = "image/jpeg";
export const HEIC_SAVE_AS_MESSAGE = "Please save this screenshot as a PNG or JPEG and try again.";
export const PHOTO_HEIC_MESSAGE = "Please save this photo as a PNG or JPEG and try again.";
export const IMAGE_PREPARE_MESSAGE = "Couldn't prepare this image. Try a PNG or JPEG.";

export class ImageShrinkError extends Error {
  readonly reason: "heic" | "decode" | "encode";

  constructor(reason: "heic" | "decode" | "encode", message: string) {
    super(message);
    this.name = "ImageShrinkError";
    this.reason = reason;
  }
}

export function fittedSize(
  width: number,
  height: number,
  maxLongSide = SHRINK_MAX_LONG_SIDE,
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new ImageShrinkError("decode", "Image has no size.");
  }
  const longSide = Math.max(width, height);
  if (longSide <= maxLongSide) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  if (width >= height) {
    const nextHeight = Math.max(1, Math.round((height / width) * maxLongSide));
    return { width: maxLongSide, height: Math.min(maxLongSide, nextHeight) };
  }
  const nextWidth = Math.max(1, Math.round((width / height) * maxLongSide));
  return { width: Math.min(maxLongSide, nextWidth), height: maxLongSide };
}

export function isHeicFile(file: { name?: string; type?: string }): boolean {
  const type = (file.type ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
  if (
    type === "image/heic" ||
    type === "image/heif" ||
    type === "image/heic-sequence" ||
    type === "image/heif-sequence"
  ) {
    return true;
  }
  const name = (file.name ?? "").trim().toLowerCase();
  return name.endsWith(".heic") || name.endsWith(".heif");
}

export function jpegFileName(name: string): string {
  const base = name.trim().split(/[/\\]/).pop() ?? "";
  const stem = base.replace(/\.[^./\\]+$/, "").trim();
  return `${stem || "screenshot"}.jpg`;
}

export function isRasterImage(file: { name?: string; type?: string }): boolean {
  const type = (file.type ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
  if (type === "image/png" || type === "image/jpeg" || type === "image/webp") return true;
  const name = (file.name ?? "").trim().toLowerCase();
  return name.endsWith(".png") || name.endsWith(".jpg") || name.endsWith(".jpeg") || name.endsWith(".webp");
}

function prepareFailure(file: File): ImageShrinkError {
  if (isHeicFile(file)) return new ImageShrinkError("heic", HEIC_SAVE_AS_MESSAGE);
  return new ImageShrinkError("decode", IMAGE_PREPARE_MESSAGE);
}

async function decodeBitmap(file: File): Promise<ImageBitmap> {
  if (typeof createImageBitmap !== "function") throw prepareFailure(file);
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    try {
      return await createImageBitmap(file);
    } catch {
      throw prepareFailure(file);
    }
  }
}

function encodeJpeg(bitmap: ImageBitmap, size: { width: number; height: number }): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new ImageShrinkError("encode", IMAGE_PREPARE_MESSAGE);
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new ImageShrinkError("encode", IMAGE_PREPARE_MESSAGE));
          return;
        }
        resolve(blob);
      },
      JPEG_MIME,
      JPEG_QUALITY,
    );
  });
}

/** Long side at most 1600, never upscaled, returned as a JPEG file. */
export async function shrinkImageFile(file: File): Promise<File> {
  if (!Number.isFinite(file.size) || file.size < 1) {
    throw new ImageShrinkError("decode", "Choose an image first.");
  }
  const bitmap = await decodeBitmap(file);
  try {
    const size = fittedSize(bitmap.width, bitmap.height);
    const blob = await encodeJpeg(bitmap, size);
    return new File([blob], jpegFileName(file.name), { type: JPEG_MIME, lastModified: Date.now() });
  } finally {
    bitmap.close();
  }
}

export type PreparedImage = { file: File } | { error: string };

export type ImageUploadRules = {
  maxBytes: number;
  tooBigMessage: string;
  heicMessage: string;
  emptyMessage: string;
  /** An error for a file we will not shrink. Null means the file can be resized. */
  typeProblem: (file: File) => string | null;
};

/**
 * Shrink a picture, then apply the caller's size limit.
 * HEIC that the browser cannot read uses heicMessage. Other files keep the caller's type check.
 */
export async function prepareImageUpload(
  file: File,
  rules: ImageUploadRules,
  shrink: (file: File) => Promise<File> = shrinkImageFile,
): Promise<PreparedImage> {
  if (!Number.isFinite(file.size) || file.size < 1) return { error: rules.emptyMessage };
  const heic = isHeicFile(file);
  if (!heic) {
    const typeError = rules.typeProblem(file);
    if (typeError) return { error: typeError };
  }
  try {
    const shrunk = await shrink(file);
    if (shrunk.size > rules.maxBytes) return { error: rules.tooBigMessage };
    if (shrunk.size < 1 || shrunk.type !== JPEG_MIME) return { error: IMAGE_PREPARE_MESSAGE };
    return { file: shrunk };
  } catch (error) {
    if (heic || (error instanceof ImageShrinkError && error.reason === "heic")) {
      return { error: rules.heicMessage };
    }
    if (file.size > rules.maxBytes) return { error: rules.tooBigMessage };
    if (error instanceof ImageShrinkError) return { error: error.message };
    return { error: IMAGE_PREPARE_MESSAGE };
  }
}

function screenshotTooBig(): string {
  return screenshotFileProblem("image/png", SCREENSHOT_MAX_BYTES + 1) ?? "Each screenshot must be 4 MB or smaller.";
}

/** Shrink a handle example screenshot, then apply the same 4 MB check the server uses. */
export async function prepareScreenshotUpload(
  file: File,
  shrink: (file: File) => Promise<File> = shrinkImageFile,
): Promise<PreparedImage> {
  return prepareImageUpload(
    file,
    {
      maxBytes: SCREENSHOT_MAX_BYTES,
      tooBigMessage: screenshotTooBig(),
      heicMessage: HEIC_SAVE_AS_MESSAGE,
      emptyMessage: screenshotFileProblem("image/png", 0) ?? "Choose an image first.",
      typeProblem: (item) => (isRasterImage(item) ? null : screenshotFileProblem(item.type, item.size)),
    },
    shrink,
  );
}

/** Shrink a new-post photo, then apply the same 4 MB check the server uses. */
export async function preparePhotoUpload(
  file: File,
  shrink: (file: File) => Promise<File> = shrinkImageFile,
): Promise<PreparedImage> {
  return prepareImageUpload(
    file,
    {
      maxBytes: PHOTO_MAX_BYTES,
      tooBigMessage: PHOTO_SIZE_MESSAGE,
      heicMessage: PHOTO_HEIC_MESSAGE,
      emptyMessage: EMPTY_PHOTO_MESSAGE,
      typeProblem: (item) => (isRasterImage(item) ? null : photoFileProblem(item.type, item.size)),
    },
    shrink,
  );
}
