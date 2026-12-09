// Burns the shared text SVG onto a picture. The clean bytes are not changed.
// No model is called.

import sharp from "sharp";
import { FINISHED_MAX_BYTES, type ImageContentType } from "@/lib/logo-overlay";
import { layoutText } from "@/lib/picture-text-layout";
import type { TextLayer } from "@/lib/picture-text";

async function encode(pipeline: ReturnType<typeof sharp>, contentType: ImageContentType): Promise<Uint8Array> {
  if (contentType === "image/png") return new Uint8Array(await pipeline.png({ compressionLevel: 6 }).toBuffer());
  if (contentType === "image/webp") return new Uint8Array(await pipeline.webp({ quality: 95 }).toBuffer());
  return new Uint8Array(await pipeline.jpeg({ quality: 95, mozjpeg: true }).toBuffer());
}

function matchesType(bytes: Uint8Array, contentType: ImageContentType): boolean {
  if (contentType === "image/png") return bytes[0] === 0x89 && bytes[1] === 0x50;
  if (contentType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8;
  return bytes.byteLength > 12 && bytes[0] === 0x52 && bytes[1] === 0x49;
}

export async function drawTextOnImage(input: {
  base: Uint8Array;
  contentType: ImageContentType;
  layers: readonly TextLayer[];
}): Promise<{ ok: true; bytes: Uint8Array; layers: TextLayer[] } | { ok: false }> {
  if (input.layers.length === 0) return { ok: true, bytes: input.base, layers: [] };
  try {
    const meta = await sharp(input.base, { animated: false, pages: 1, limitInputPixels: 4096 * 4096, failOn: "error" }).metadata();
    const pictureWidth = meta.width ?? 0;
    const pictureHeight = meta.height ?? 0;
    if (pictureWidth < 1 || pictureHeight < 1) return { ok: false };
    const composites: { input: Buffer; left: number; top: number }[] = [];
    const layers: TextLayer[] = [];
    for (const layer of input.layers) {
      const laid = layoutText(layer, pictureWidth, pictureHeight);
      if (!laid) return { ok: false };
      composites.push({ input: Buffer.from(laid.svg), left: laid.pixel.x, top: laid.pixel.y });
      layers.push(laid.layer);
    }
    const pipeline = sharp(input.base, { animated: false, pages: 1, limitInputPixels: 4096 * 4096, failOn: "error" }).composite(composites);
    const bytes = await encode(pipeline, input.contentType);
    if (bytes.byteLength < 1 || bytes.byteLength > FINISHED_MAX_BYTES || !matchesType(bytes, input.contentType)) return { ok: false };
    return { ok: true, bytes, layers };
  } catch {
    return { ok: false };
  }
}
