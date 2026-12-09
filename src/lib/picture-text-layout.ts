// Lays out app text as SVG paths from the bundled font outlines.
// The draft screen and the finished-picture drawing both use this SVG.
// This file does not call a model and does not touch the picture bytes.

import atkinsonJson from "@/lib/fonts/atkinson.json";
import baskervilleJson from "@/lib/fonts/baskerville.json";
import handleeJson from "@/lib/fonts/handlee.json";
import oswaldJson from "@/lib/fonts/oswald.json";
import playfairJson from "@/lib/fonts/playfair.json";
import {
  roundFraction,
  TEXT_FONT_MAX,
  TEXT_FONT_MIN,
  type TextFontId,
  type TextLayer,
} from "@/lib/picture-text";

type Glyph = { advance: number; path: string };
type FontFile = {
  id: string;
  unitsPerEm: number;
  ascender: number;
  descender: number;
  glyphs: Record<string, Glyph>;
};

const FONTS: Record<TextFontId, FontFile> = {
  atkinson: atkinsonJson as FontFile,
  baskerville: baskervilleJson as FontFile,
  oswald: oswaldJson as FontFile,
  handlee: handleeJson as FontFile,
  playfair: playfairJson as FontFile,
};

const PATH_CHARS = /[^MmLlHhVvCcSsQqTtAaZz0-9+\-.,\s]/g;

export type LaidText = {
  layer: TextLayer;
  height: number;
  lines: string[];
  pixel: { x: number; y: number; width: number; height: number };
  svg: string;
};

function fontOf(id: TextFontId): FontFile {
  return FONTS[id];
}

function advanceOf(font: FontFile, char: string): number {
  return font.glyphs[char]?.advance ?? Math.round(font.unitsPerEm * 0.5);
}

export function textWidth(fontId: TextFontId, text: string, fontPx: number): number {
  const font = fontOf(fontId);
  const scale = fontPx / font.unitsPerEm;
  let width = 0;
  for (const char of Array.from(text)) width += advanceOf(font, char) * scale;
  return width;
}

export function wrapText(fontId: TextFontId, text: string, fontPx: number, maxWidth: number): string[] {
  const words = text.split(" ").filter((word) => word.length > 0);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  const pushWord = (word: string) => {
    if (textWidth(fontId, word, fontPx) <= maxWidth) {
      current = word;
      return;
    }
    let piece = "";
    for (const char of Array.from(word)) {
      const next = piece + char;
      if (!piece || textWidth(fontId, next, fontPx) <= maxWidth) piece = next;
      else {
        lines.push(piece);
        piece = char;
      }
    }
    current = piece;
  };
  for (const word of words) {
    const trial = current ? `${current} ${word}` : word;
    if (current && textWidth(fontId, trial, fontPx) <= maxWidth) current = trial;
    else {
      if (current) lines.push(current);
      pushWord(word);
    }
  }
  if (current) lines.push(current);
  return lines;
}

function strokeFor(color: string): string {
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  const light = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255 > 0.62;
  return light ? "#1a1a1a" : "#ffffff";
}

function safePath(path: string): string {
  return path.replace(PATH_CHARS, "");
}

function lineSvg(input: {
  font: FontFile;
  line: string;
  fontPx: number;
  baseline: number;
  pad: number;
  color: string;
  outline: boolean;
}): string {
  const scale = input.fontPx / input.font.unitsPerEm;
  const stroke = strokeFor(input.color);
  const strokeWidth = Math.max(1, Math.round(input.font.unitsPerEm * 0.07));
  let pen = input.pad;
  let body = "";
  for (const char of Array.from(input.line)) {
    const glyph = input.font.glyphs[char];
    const advance = (glyph?.advance ?? Math.round(input.font.unitsPerEm * 0.5)) * scale;
    const path = safePath(glyph?.path ?? "");
    if (path) {
      const placed = `translate(${roundFraction(pen)} ${roundFraction(input.baseline)}) scale(${roundFraction(scale)} ${roundFraction(-scale)})`;
      if (input.outline) {
        const shadow = input.fontPx * 0.045;
        body += `<g transform="translate(${roundFraction(pen + shadow)} ${roundFraction(input.baseline + shadow)}) scale(${roundFraction(scale)} ${roundFraction(-scale)})"><path d="${path}" fill="#000000" opacity="0.4"/></g>`;
        body += `<g transform="${placed}"><path d="${path}" fill="${input.color}" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linejoin="round" paint-order="stroke fill"/></g>`;
      } else {
        body += `<g transform="${placed}"><path d="${path}" fill="${input.color}"/></g>`;
      }
    }
    pen += advance;
  }
  return body;
}

export function layoutText(layer: TextLayer, pictureWidth: number, pictureHeight: number): LaidText | null {
  const widthPxPicture = Math.round(pictureWidth);
  const heightPxPicture = Math.round(pictureHeight);
  if (widthPxPicture < 1 || heightPxPicture < 1) return null;
  const font = fontOf(layer.fontId);
  let fontSize = Math.min(TEXT_FONT_MAX, Math.max(TEXT_FONT_MIN, layer.fontSize));
  let boxWidth = Math.min(0.98, Math.max(0.12, layer.width));
  const content = (font.ascender - font.descender) / font.unitsPerEm;
  const build = (size: number, fractionWidth: number) => {
    const px = Math.max(1, size * widthPxPicture);
    const pad = px * 0.2;
    const inner = Math.max(1, fractionWidth * widthPxPicture - pad * 2);
    const lines = wrapText(layer.fontId, layer.text, px, inner);
    const lineHeight = content * px * 1.2;
    const heightPx = Math.max(1, Math.ceil(pad * 2 + Math.max(1, lines.length) * lineHeight));
    return { px, pad, inner, lines, lineHeight, heightPx };
  };
  let laid = build(fontSize, boxWidth);
  if (laid.heightPx > heightPxPicture && laid.heightPx > 0) {
    const scale = (heightPxPicture * 0.96) / laid.heightPx;
    fontSize = Math.max(TEXT_FONT_MIN, fontSize * scale);
    boxWidth = Math.min(0.98, Math.max(0.12, boxWidth * scale));
    laid = build(fontSize, boxWidth);
  }
  const boxWidthPx = Math.max(1, Math.min(widthPxPicture, Math.round(boxWidth * widthPxPicture)));
  const boxHeightPx = Math.max(1, Math.min(heightPxPicture, laid.heightPx));
  const height = boxHeightPx / heightPxPicture;
  let x = Math.min(Math.max(layer.x, 0), Math.max(0, 1 - boxWidthPx / widthPxPicture));
  let y = Math.min(Math.max(layer.y, 0), Math.max(0, 1 - height));
  let left = Math.round(x * widthPxPicture);
  let top = Math.round(y * heightPxPicture);
  if (left + boxWidthPx > widthPxPicture) left = widthPxPicture - boxWidthPx;
  if (top + boxHeightPx > heightPxPicture) top = heightPxPicture - boxHeightPx;
  if (left < 0) left = 0;
  if (top < 0) top = 0;
  x = left / widthPxPicture;
  y = top / heightPxPicture;
  const baseline0 = laid.pad + (font.ascender / font.unitsPerEm) * laid.px;
  let body = "";
  laid.lines.forEach((line, index) => {
    body += lineSvg({
      font,
      line,
      fontPx: laid.px,
      baseline: baseline0 + index * laid.lineHeight,
      pad: laid.pad,
      color: layer.color,
      outline: layer.outline,
    });
  });
  const svg = `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${boxWidthPx}" height="${boxHeightPx}" viewBox="0 0 ${boxWidthPx} ${boxHeightPx}">${body}</svg>`;
  const placed: TextLayer = {
    ...layer,
    x: roundFraction(x),
    y: roundFraction(y),
    width: roundFraction(boxWidthPx / widthPxPicture),
    fontSize: roundFraction(fontSize),
  };
  return {
    layer: placed,
    height: roundFraction(boxHeightPx / heightPxPicture),
    lines: laid.lines,
    pixel: { x: left, y: top, width: boxWidthPx, height: boxHeightPx },
    svg,
  };
}

