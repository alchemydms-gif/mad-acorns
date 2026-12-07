// Draws a logo onto a finished picture in this process.
// The logo bytes never go to a model. Callers keep the clean file when this fails.

import sharp from "sharp";
import {
  LOGO_CORNERS,
  LOGO_CORNER_LABELS,
  type LogoCorner,
  type LogoRole,
} from "@/lib/logo-copy";

export {
  ADD_LOGO_AGAIN,
  CORNER_TAKEN_MESSAGE,
  LOGO_HARD_TO_SEE,
  LOGO_LIMIT_MESSAGE,
  LOGO_OVERLAY_FAILED,
  SAVE_TO_LIBRARY_LABEL,
} from "@/lib/logo-copy";

export const LOW_CONTRAST_RATIO = 2;
export const FINISHED_MAX_BYTES = 4 * 1024 * 1024;

export type ImageContentType = "image/png" | "image/jpeg" | "image/webp";

export type OverlayVersion = {
  role: LogoRole;
  bytes: Uint8Array;
  filePath: string;
};

export type OverlaySource = {
  source: "library" | "exact";
  logoId: string;
  photoId: string;
  name: string;
  corner: LogoCorner;
  sizePercent: number;
  marginPercent: number;
  versions: OverlayVersion[];
};

export type StoredLogoPlacement = {
  source: "library" | "exact";
  logoId: string;
  photoId: string;
  name: string;
  role: LogoRole;
  filePath: string;
  corner: LogoCorner;
  sizePercent: number;
  marginPercent: number;
  // Fractions of the picture. x and y are the top-left. width is a fraction of
  // the picture width. height is a fraction of the picture height, so a later
  // drag can reuse the box without guessing the logo's shape.
  x: number;
  y: number;
  width: number;
  height: number;
  lowContrast: boolean;
};

export type LogoBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  nx: number;
  ny: number;
  nw: number;
  nh: number;
};

export type OverlayResult =
  | {
      ok: true;
      finished: Uint8Array;
      contentType: ImageContentType;
      placements: StoredLogoPlacement[];
      lowContrast: boolean;
      separateFile: boolean;
    }
  | { ok: false; placements: StoredLogoPlacement[] };

const SHARP_LIMIT = {
  animated: false,
  pages: 1,
  limitInputPixels: 4096 * 4096,
  failOn: "error" as const,
};

function linearize(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(red: number, green: number, blue: number): number {
  return 0.2126 * linearize(red) + 0.7152 * linearize(green) + 0.0722 * linearize(blue);
}

export function averageLuminance(data: Uint8Array, channels: number, alpha = false): number | null {
  if (channels < 3 || data.byteLength < channels) return null;
  let total = 0;
  let count = 0;
  for (let index = 0; index + channels - 1 < data.byteLength; index += channels) {
    if (alpha && (data[index + 3] ?? 0) < 16) continue;
    total += relativeLuminance(data[index] ?? 0, data[index + 1] ?? 0, data[index + 2] ?? 0);
    count += 1;
  }
  if (count === 0) return null;
  return total / count;
}

export function contrastRatio(left: number, right: number): number {
  const lighter = Math.max(left, right);
  const darker = Math.min(left, right);
  return (lighter + 0.05) / (darker + 0.05);
}

// The best-contrasting file wins. A single file under 2:1 is used as-is.
// Main is the fallback when a reading is missing.
export function pickContrastingRole(
  background: number | null,
  versions: readonly { role: LogoRole; luminance: number | null }[],
): { role: LogoRole; lowContrast: boolean } {
  const readable = versions.filter((version): version is { role: LogoRole; luminance: number } => version.luminance !== null);
  if (background === null || readable.length === 0) {
    const main = versions.find((version) => version.role === "main") ?? versions[0];
    return { role: main?.role ?? "main", lowContrast: false };
  }
  let best = readable[0];
  let bestScore = contrastRatio(background, best.luminance);
  for (const version of readable.slice(1)) {
    const score = contrastRatio(background, version.luminance);
    if (score > bestScore) {
      best = version;
      bestScore = score;
    }
  }
  return {
    role: best.role,
    lowContrast: readable.length === 1 && bestScore < LOW_CONTRAST_RATIO,
  };
}

function fraction(value: number): number {
  return Math.round(value * 10000) / 10000;
}

// Size is a percent of the picture width. The logo's own shape is kept.
// Margin is a percent of the width from both edges. The box is clamped so it
// stays fully inside, including tall frames such as 9:16 and 3:4.
export function logoBox(input: {
  pictureWidth: number;
  pictureHeight: number;
  logoWidth: number;
  logoHeight: number;
  corner: LogoCorner;
  sizePercent: number;
  marginPercent: number;
}): LogoBox | null {
  const pictureWidth = Math.round(input.pictureWidth);
  const pictureHeight = Math.round(input.pictureHeight);
  if (pictureWidth < 1 || pictureHeight < 1 || input.logoWidth < 1 || input.logoHeight < 1) return null;
  const size = Math.min(Math.max(input.sizePercent, 1), 80) / 100;
  const margin = Math.min(Math.max(input.marginPercent, 0), 40) / 100;
  let marginPx = Math.round(pictureWidth * margin);
  let drawW = Math.max(1, Math.round(pictureWidth * size));
  const maxW = Math.max(1, pictureWidth - 1);
  const maxH = Math.max(1, pictureHeight - 1);
  if (marginPx * 2 >= pictureWidth) marginPx = Math.max(0, Math.floor((pictureWidth - 1) / 2));
  if (marginPx * 2 >= pictureHeight) marginPx = Math.min(marginPx, Math.max(0, Math.floor((pictureHeight - 1) / 2)));
  const roomW = Math.max(1, pictureWidth - marginPx * 2);
  const roomH = Math.max(1, pictureHeight - marginPx * 2);
  drawW = Math.min(drawW, roomW, maxW);
  let drawH = Math.max(1, Math.round((drawW * input.logoHeight) / input.logoWidth));
  if (drawH > roomH) {
    drawH = Math.min(roomH, maxH);
    drawW = Math.max(1, Math.round((drawH * input.logoWidth) / input.logoHeight));
  drawW = Math.min(drawW, roomW, maxW);
  drawH = Math.max(1, Math.min(roomH, maxH, Math.round((drawW * input.logoHeight) / input.logoWidth)));
  }
  let x = input.corner.endsWith("right") ? pictureWidth - marginPx - drawW : marginPx;
  let y = input.corner.startsWith("bottom") ? pictureHeight - marginPx - drawH : marginPx;
  x = Math.max(0, Math.min(x, pictureWidth - drawW));
  y = Math.max(0, Math.min(y, pictureHeight - drawH));
  return {
    x,
    y,
    width: drawW,
    height: drawH,
    nx: fraction(x / pictureWidth),
    ny: fraction(y / pictureHeight),
    nw: fraction(drawW / pictureWidth),
    nh: fraction(drawH / pictureHeight),
  };
}

export function clearCornerInstruction(corners: readonly LogoCorner[]): string {
  const unique = LOGO_CORNERS.filter((corner) => corners.includes(corner));
  if (unique.length === 0) return "";
  const names = unique.map((corner) => LOGO_CORNER_LABELS[corner].toLowerCase());
  if (names.length === 1) {
    return `Leave the ${names[0]} corner clear, with no text and no important subject, so a logo can sit there.`;
  }
  const list = names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
  return `Leave these corners clear, with no text and no important subject, so a logo can sit in each: ${list}.`;
}

export function withClearCorners(prompt: string, corners: readonly LogoCorner[]): string {
  const line = clearCornerInstruction(corners);
  if (!line || prompt.includes(line)) return prompt;
  const mark = "Aspect ratio: ";
  const at = prompt.lastIndexOf(mark);
  if (at >= 0) {
    const body = prompt.slice(0, at).trim();
    const tail = prompt.slice(at);
    return body ? `${body} ${line} ${tail}` : `${line} ${tail}`;
  }
  const trimmed = prompt.trim();
  return trimmed ? `${trimmed} ${line}` : line;
}

function blankPlacement(source: OverlaySource, role: LogoRole, filePath: string): StoredLogoPlacement {
  return {
    source: source.source,
    logoId: source.logoId,
    photoId: source.photoId,
    name: source.name,
    role,
    filePath,
    corner: source.corner,
    sizePercent: source.sizePercent,
    marginPercent: source.marginPercent,
    x: 0,
    y: 0,
    width: fraction(source.sizePercent / 100),
    height: fraction(source.sizePercent / 100),
    lowContrast: false,
  };
}

export function plannedPlacements(sources: readonly OverlaySource[]): StoredLogoPlacement[] {
  return sources.map((source) => {
    const main = source.versions.find((version) => version.role === "main") ?? source.versions[0];
    return blankPlacement(source, main?.role ?? "main", main?.filePath ?? "");
  });
}

async function versionLuminance(bytes: Uint8Array): Promise<{ luminance: number | null; width: number; height: number }> {
  const out = await sharp(bytes, SHARP_LIMIT).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    luminance: averageLuminance(out.data, out.info.channels, true),
    width: out.info.width,
    height: out.info.height,
  };
}

async function backgroundLuminance(clean: Uint8Array, box: LogoBox): Promise<number | null> {
  const out = await sharp(clean, SHARP_LIMIT)
    .extract({ left: box.x, top: box.y, width: box.width, height: box.height })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return averageLuminance(out.data, out.info.channels, false);
}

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

export async function overlayLogos(input: {
  clean: Uint8Array;
  contentType: ImageContentType;
  sources: readonly OverlaySource[];
}): Promise<OverlayResult> {
  if (input.sources.length === 0) {
    return {
      ok: true,
      finished: input.clean,
      contentType: input.contentType,
      placements: [],
      lowContrast: false,
      separateFile: false,
    };
  }
  const planned = plannedPlacements(input.sources);
  try {
    const meta = await sharp(input.clean, SHARP_LIMIT).metadata();
    const pictureWidth = meta.width ?? 0;
    const pictureHeight = meta.height ?? 0;
    if (pictureWidth < 1 || pictureHeight < 1) return { ok: false, placements: planned };
    const layers: { input: Buffer; left: number; top: number }[] = [];
    const placements: StoredLogoPlacement[] = [];
    for (const source of input.sources) {
      if (source.versions.length === 0) return { ok: false, placements: planned };
      const measured = [];
      for (const version of source.versions) {
        const read = await versionLuminance(version.bytes);
        measured.push({ version, ...read });
      }
      const usable = measured.filter((item) => item.width > 0 && item.height > 0);
      if (usable.length === 0) return { ok: false, placements: planned };
      const choice = pickContrastingRole(
        null,
        usable.map((item) => ({ role: item.version.role, luminance: item.luminance })),
      );
      const probe = usable.find((item) => item.version.role === choice.role) ?? usable[0];
      if (!probe) return { ok: false, placements: planned };
      const probeBox = logoBox({
        pictureWidth,
        pictureHeight,
        logoWidth: probe.width,
        logoHeight: probe.height,
        corner: source.corner,
        sizePercent: source.sizePercent,
        marginPercent: source.marginPercent,
      });
      if (!probeBox) return { ok: false, placements: planned };
      const background = await backgroundLuminance(input.clean, probeBox);
      const picked = pickContrastingRole(
        background,
        usable.map((item) => ({ role: item.version.role, luminance: item.luminance })),
      );
      const chosen = usable.find((item) => item.version.role === picked.role) ?? probe;
      const box = logoBox({
        pictureWidth,
        pictureHeight,
        logoWidth: chosen.width,
        logoHeight: chosen.height,
        corner: source.corner,
        sizePercent: source.sizePercent,
        marginPercent: source.marginPercent,
      });
      if (!box || box.x < 0 || box.y < 0 || box.x + box.width > pictureWidth || box.y + box.height > pictureHeight) {
        return { ok: false, placements: planned };
      }
      const resized = await sharp(chosen.version.bytes, SHARP_LIMIT)
        .resize(box.width, box.height, { fit: "fill" })
        .png()
        .toBuffer();
      layers.push({ input: resized, left: box.x, top: box.y });
      placements.push({
        source: source.source,
        logoId: source.logoId,
        photoId: source.photoId,
        name: source.name,
        role: chosen.version.role,
        filePath: chosen.version.filePath,
        corner: source.corner,
        sizePercent: source.sizePercent,
        marginPercent: source.marginPercent,
        x: box.nx,
        y: box.ny,
        width: box.nw,
        height: box.nh,
        lowContrast: picked.lowContrast,
      });
    }
    const pipeline = sharp(input.clean, SHARP_LIMIT).composite(layers);
    const finished = await encode(pipeline, input.contentType);
    if (finished.byteLength < 1 || finished.byteLength > FINISHED_MAX_BYTES || !matchesType(finished, input.contentType)) {
      return { ok: false, placements };
    }
    return {
      ok: true,
      finished,
      contentType: input.contentType,
      placements,
      lowContrast: placements.some((placement) => placement.lowContrast),
      separateFile: true,
    };
  } catch {
    return { ok: false, placements: planned };
  }
}
