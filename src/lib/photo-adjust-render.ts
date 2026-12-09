// Renders a clean JPEG from an untouched photo plus adjustment settings.
// EXIF orientation is applied first, then the quarter turn, then the crop,
// then brightness. The long side stays at most 1600 pixels. The input bytes
// are not written and are not modified. No model is called.

import sharp from "sharp";
import { fittedSize } from "@/lib/client-image-shrink";
import { PHOTO_MAX_BYTES } from "@/lib/post-inputs";
import { brightnessMultiplier, cropPixels, type PhotoAdjustments } from "@/lib/photo-adjust";

const SHARP_LIMIT = { animated: false, pages: 1, limitInputPixels: 4096 * 4096, failOn: "error" as const };

export type AdjustedPhoto = {
  ok: true;
  bytes: Uint8Array;
  width: number;
  height: number;
};

async function encodeJpeg(pipeline: ReturnType<typeof sharp>): Promise<Uint8Array | null> {
  const raw = await pipeline.raw().toBuffer({ resolveWithObject: true });
  const channels = raw.info.channels;
  if (channels !== 3 && channels !== 4) return null;
  const spec = { raw: { width: raw.info.width, height: raw.info.height, channels } };
  let quality = 85;
  let bytes = new Uint8Array(await sharp(raw.data, spec).jpeg({ quality, mozjpeg: true }).toBuffer());
  while (bytes.byteLength > PHOTO_MAX_BYTES && quality > 40) {
    quality -= 15;
    bytes = new Uint8Array(await sharp(raw.data, spec).jpeg({ quality, mozjpeg: true }).toBuffer());
  }
  if (bytes.byteLength < 1 || bytes.byteLength > PHOTO_MAX_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  return bytes;
}

export async function renderAdjustedPhoto(original: Uint8Array, adjustments: PhotoAdjustments): Promise<AdjustedPhoto | { ok: false }> {
  try {
    const oriented = await sharp(original, SHARP_LIMIT).rotate().toBuffer({ resolveWithObject: true });
    const turned =
      adjustments.rotation === 0
        ? oriented
        : await sharp(oriented.data, SHARP_LIMIT).rotate(adjustments.rotation).toBuffer({ resolveWithObject: true });
    const width = turned.info.width ?? 0;
    const height = turned.info.height ?? 0;
    if (width < 1 || height < 1) return { ok: false };
    const box = cropPixels(width, height, adjustments.crop);
    let pipeline = sharp(turned.data, SHARP_LIMIT).extract(box);
    if (adjustments.brightness !== 0) pipeline = pipeline.modulate({ brightness: brightnessMultiplier(adjustments.brightness) });
    const fitted = fittedSize(box.width, box.height);
    if (fitted.width !== box.width || fitted.height !== box.height) {
      pipeline = pipeline.resize(fitted.width, fitted.height, { fit: "fill", withoutEnlargement: true });
    }
    const bytes = await encodeJpeg(pipeline);
    if (!bytes) return { ok: false };
    const meta = await sharp(bytes).metadata();
    const outWidth = meta.width ?? 0;
    const outHeight = meta.height ?? 0;
    if (outWidth < 1 || outHeight < 1) return { ok: false };
    return { ok: true, bytes, width: outWidth, height: outHeight };
  } catch {
    return { ok: false };
  }
}
