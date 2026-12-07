// Turn an uploaded logo into a PNG.
// SVG can hide scripts and links to other sites, so only the PNG is kept.
// Callers store that PNG. This file does not talk to the database.

import sharp from "sharp";
import {
  LOGO_EMPTY_MESSAGE,
  LOGO_LONG_SIDE,
  LOGO_MAX_BYTES,
  LOGO_READ_MESSAGE,
  LOGO_SIZE_MESSAGE,
  LOGO_SVG_MESSAGE,
  LOGO_TYPE_MESSAGE,
  LogoDataError,
  PNG_MAX_LONG_SIDE,
} from "@/lib/logo-copy";

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export type PreparedLogo = {
  bytes: Uint8Array;
  width: number;
  height: number;
};

export function isPngMagic(bytes: Uint8Array): boolean {
  return bytes.byteLength >= PNG_MAGIC.length && PNG_MAGIC.every((byte, index) => bytes[index] === byte);
}

function asUtf8(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

// Drop links that would make the converter fetch another file.
// A #name inside the same SVG can stay. Script tags stay in the text
// sharp receives; the PNG pixels do not keep them.
function quarantineSvg(source: string): string {
  const withoutRemotePaint = source.replace(/url\(\s*(['"]?)(?:https?:|file:|ftp:|data:)[^)]*\)/gi, "url()");
  const withoutRemoteLinks = withoutRemotePaint.replace(
    /(\s(?:href|xlink:href|src)\s*=\s*)(['"])([\s\S]*?)\2/gi,
    (full, attr: string, quote: string, value: string) => {
      const trimmed = value.trim();
      if (trimmed.startsWith("#") && !trimmed.includes(":") && !trimmed.includes("//")) return full;
      return `${attr}${quote}${quote}`;
    },
  );
  return withoutRemoteLinks.replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, "");
}

function svgDocument(bytes: Uint8Array): string | null {
  const text = asUtf8(bytes);
  if (!text) return null;
  const source = text.replace(/^\uFEFF/, "").trim();
  if (/<!doctype/i.test(source) || /<!entity/i.test(source)) {
    throw new LogoDataError(LOGO_SVG_MESSAGE);
  }
  if (!/^(?:<\?xml\b[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b/i.test(source)) return null;
  return quarantineSvg(source);
}

async function encodePng(
  input: Buffer,
  options: { maxLongSide: number; enlarge: boolean; density?: number; failure: string },
): Promise<PreparedLogo> {
  const sharpOptions = {
    animated: false,
    pages: 1,
    limitInputPixels: 4096 * 4096,
    unlimited: false,
    density: options.density,
    failOn: "error" as const,
  };
  try {
    const meta = await sharp(input, sharpOptions).metadata();
    if (options.density) {
      if (meta.format !== "svg") throw new LogoDataError(options.failure);
    } else if (meta.format !== "png") {
      throw new LogoDataError(LOGO_TYPE_MESSAGE);
    }
    const out = await sharp(input, sharpOptions)
      .resize({
        width: options.maxLongSide,
        height: options.maxLongSide,
        fit: "inside",
        withoutEnlargement: !options.enlarge,
      })
      .ensureAlpha()
      .png({ compressionLevel: 9, force: true })
      .toBuffer({ resolveWithObject: true });
    const bytes = new Uint8Array(out.data);
    if (out.info.format !== "png" || !isPngMagic(bytes)) throw new LogoDataError(options.failure);
    if (bytes.byteLength < 1 || bytes.byteLength > LOGO_MAX_BYTES) throw new LogoDataError(LOGO_SIZE_MESSAGE);
    if (out.info.width < 1 || out.info.height < 1 || out.info.width > 4096 || out.info.height > 4096) {
      throw new LogoDataError(options.failure);
    }
    return { bytes, width: out.info.width, height: out.info.height };
  } catch (error) {
    if (error instanceof LogoDataError) throw error;
    throw new LogoDataError(options.failure);
  }
}

export async function prepareLogoPng(bytes: Uint8Array): Promise<PreparedLogo> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1) throw new LogoDataError(LOGO_EMPTY_MESSAGE);
  if (bytes.byteLength > LOGO_MAX_BYTES) throw new LogoDataError(LOGO_SIZE_MESSAGE);
  if (isPngMagic(bytes)) {
    return encodePng(Buffer.from(bytes), {
      maxLongSide: PNG_MAX_LONG_SIDE,
      enlarge: false,
      failure: LOGO_READ_MESSAGE,
    });
  }
  const svg = svgDocument(bytes);
  if (!svg) throw new LogoDataError(LOGO_TYPE_MESSAGE);
  return encodePng(Buffer.from(svg), {
    maxLongSide: LOGO_LONG_SIDE,
    enlarge: true,
    density: 72,
    failure: LOGO_SVG_MESSAGE,
  });
}
