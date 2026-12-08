// Resize a picture in the browser before it is uploaded.
// The long side stays at most 1600 pixels, and the file comes back as a JPEG.
// This file does not upload anything and does not call a model.

import { screenshotFileProblem } from "@/lib/handle-form";
import { SCREENSHOT_MAX_BYTES } from "@/lib/handle-screenshots";

export const SHRINK_MAX_LONG_SIDE = 1600;
export const JPEG_QUALITY = 0.85;
export const JPEG_MIME = "image/jpeg";
export const HEIC_SAVE_AS_MESSAGE = "Please save this screenshot as a PNG or JPEG and try again.";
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

function isScreenshotRaster(file: File): boolean {
  const type = file.type.toLowerCase().split(";")[0]?.trim() ?? "";
  if (type === "image/png" || type === "image/jpeg" || type === "image/webp") return true;
  const name = file.name.trim().toLowerCase();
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

function tooBigMessage(): string {
  return (
    screenshotFileProblem("image/png", SCREENSHOT_MAX_BYTES + 1) ?? "Each screenshot must be 4 MB or smaller."
  );
}

export type PreparedScreenshot = { file: File } | { error: string };

/**
 * Shrink a handle example screenshot, then apply the same 4 MB check the server uses.
 * A file that is not a picture is refused before any resize.
 */
export async function prepareScreenshotUpload(
  file: File,
  shrink: (file: File) => Promise<File> = shrinkImageFile,
): Promise<PreparedScreenshot> {
  if (!Number.isFinite(file.size) || file.size < 1) {
    return { error: screenshotFileProblem(file.type || "image/png", 0) ?? "Choose an image first." };
  }
  const heic = isHeicFile(file);
  if (!heic && !isScreenshotRaster(file)) {
    return { error: screenshotFileProblem(file.type, file.size) ?? "Use a PNG, JPEG, or WebP image." };
  }
  try {
    const shrunk = await shrink(file);
    if (shrunk.size > SCREENSHOT_MAX_BYTES) return { error: tooBigMessage() };
    if (shrunk.size < 1 || shrunk.type !== JPEG_MIME) return { error: IMAGE_PREPARE_MESSAGE };
    return { file: shrunk };
  } catch (error) {
    if (heic || (error instanceof ImageShrinkError && error.reason === "heic")) {
      return { error: HEIC_SAVE_AS_MESSAGE };
    }
    const problem = screenshotFileProblem(file.type, file.size);
    if (problem) return { error: problem };
    if (error instanceof ImageShrinkError) return { error: error.message };
    return { error: IMAGE_PREPARE_MESSAGE };
  }
}
