import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";
import { knockOutNearWhite } from "../src/lib/brand-matte.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const brandDir = path.join(root, "public", "brand");
const originalPath = path.join(brandDir, "madacorns-logo-original.jpg");

const headerHeight = 72;
const wordHeight = 40;
const headerGap = 12;
const ogWidth = 1200;
const ogHeight = 630;
const paper = { r: 255, g: 255, b: 255, alpha: 1 };

const isDirect = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

function boundsOf(rgba, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3] <= 8) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { minX, minY, maxX, maxY };
}

function crop(rgba, width, box) {
  const cropWidth = box.maxX - box.minX + 1;
  const cropHeight = box.maxY - box.minY + 1;
  const out = new Uint8Array(cropWidth * cropHeight * 4);
  for (let y = 0; y < cropHeight; y += 1) {
    const start = ((box.minY + y) * width + box.minX) * 4;
    out.set(rgba.subarray(start, start + cropWidth * 4), y * cropWidth * 4);
  }
  return { rgba: out, width: cropWidth, height: cropHeight };
}

function trimAlpha(rgba, width, height) {
  const box = boundsOf(rgba, width, height);
  if (!box) throw new Error("The logo has no visible pixels after the background cut.");
  return crop(rgba, width, box);
}

function sliceRows(rgba, width, y0, y1) {
  return crop(rgba, width, { minX: 0, minY: y0, maxX: width - 1, maxY: y1 });
}

function splitMarkAndWord(rgba, width, height) {
  const counts = new Array(height).fill(0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3] > 12) counts[y] += 1;
    }
  }
  const emptyLimit = Math.max(2, Math.round(width * 0.004));
  let best = null;
  let y = 0;
  while (y < height) {
    if (counts[y] > emptyLimit) {
      y += 1;
      continue;
    }
    const start = y;
    while (y < height && counts[y] <= emptyLimit) y += 1;
    const end = y - 1;
    if (start === 0 || end === height - 1) continue;
    const len = end - start + 1;
    if (!best || len > best.len) best = { start, end, len };
  }
  if (!best) {
    throw new Error("Could not find a clear gap between the acorns and the wordmark.");
  }
  const markSlice = sliceRows(rgba, width, 0, best.start - 1);
  const wordSlice = sliceRows(rgba, width, best.end + 1, height - 1);
  return {
    mark: trimAlpha(markSlice.rgba, markSlice.width, markSlice.height),
    word: trimAlpha(wordSlice.rgba, wordSlice.width, wordSlice.height),
    gap: best,
  };
}

function raw(rgba, width, height) {
  return sharp(Buffer.from(rgba), { raw: { width, height, channels: 4 } });
}

async function writePngWebp(image, pngPath, webpPath, palette = false) {
  const pngOptions = palette
    ? { compressionLevel: 9, palette: true, quality: 90, effort: 10 }
    : { compressionLevel: 9 };
  await image.clone().png(pngOptions).toFile(pngPath);
  if (webpPath) {
    await image.clone().webp({ quality: 86, alphaQuality: 100, effort: 6 }).toFile(webpPath);
  }
}

async function squareIcon(markPng, size, background) {
  const pad = Math.round(size * 0.16);
  const inner = size - pad * 2;
  const resized = await sharp(markPng).resize(inner, inner, { fit: "inside" }).png().toBuffer();
  const meta = await sharp(resized).metadata();
  const left = Math.round((size - meta.width) / 2);
  const top = Math.round((size - meta.height) / 2);
  return sharp({
    create: { width: size, height: size, channels: 4, background },
  })
    .composite([{ input: resized, left, top }])
    .png()
    .toBuffer();
}

function encodeIco(images) {
  const count = images.length;
  let offset = 6 + count * 16;
  const entries = [];
  const blobs = [];
  for (const image of images) {
    const { width, height, rgba } = image;
    const xorSize = width * height * 4;
    const andStride = Math.ceil(width / 32) * 4;
    const andSize = andStride * height;
    const dib = Buffer.alloc(40 + xorSize + andSize);
    dib.writeUInt32LE(40, 0);
    dib.writeInt32LE(width, 4);
    dib.writeInt32LE(height * 2, 8);
    dib.writeUInt16LE(1, 12);
    dib.writeUInt16LE(32, 14);
    dib.writeUInt32LE(xorSize + andSize, 20);
    let cursor = 40;
    for (let y = height - 1; y >= 0; y -= 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        dib[cursor] = rgba[i + 2];
        dib[cursor + 1] = rgba[i + 1];
        dib[cursor + 2] = rgba[i];
        dib[cursor + 3] = rgba[i + 3];
        cursor += 4;
      }
    }
    for (let y = height - 1; y >= 0; y -= 1) {
      const row = cursor;
      for (let x = 0; x < width; x += 1) {
        const alpha = rgba[(y * width + x) * 4 + 3];
        if (alpha < 128) dib[row + (x >> 3)] |= 0x80 >> (x & 7);
      }
      cursor += andStride;
    }
    const entry = Buffer.alloc(16);
    entry.writeUInt8(width >= 256 ? 0 : width, 0);
    entry.writeUInt8(height >= 256 ? 0 : height, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(dib.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += dib.length;
    entries.push(entry);
    blobs.push(dib);
  }
  const dir = Buffer.alloc(6);
  dir.writeUInt16LE(0, 0);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(count, 4);
  return Buffer.concat([dir, ...entries, ...blobs]);
}

async function iconRgba(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, rgba: data };
}

function even(value) {
  return value % 2 === 0 ? value : value + 1;
}

async function build() {
  const source = sharp(originalPath).ensureAlpha();
  const { data, info } = await source.raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== 4) throw new Error("Expected an RGBA read of the original logo.");

  const cut = knockOutNearWhite(data, info.width, info.height);
  const trimmed = trimAlpha(cut, info.width, info.height);
  const gapHint = splitMarkAndWord(trimmed.rgba, trimmed.width, trimmed.height).gap;
  const opened = knockOutNearWhite(trimmed.rgba, trimmed.width, trimmed.height, {
    enclosed: true,
    y0: gapHint.end + 1,
    y1: trimmed.height - 1,
  });
  const full = trimAlpha(opened, trimmed.width, trimmed.height);
  const { mark, word, gap } = splitMarkAndWord(full.rgba, full.width, full.height);

  await mkdir(brandDir, { recursive: true });
  const fullImage = raw(full.rgba, full.width, full.height);
  await writePngWebp(
    fullImage,
    path.join(brandDir, "madacorns-logo.png"),
    path.join(brandDir, "madacorns-logo.webp"),
    true,
  );
  const markImage = raw(mark.rgba, mark.width, mark.height);
  await writePngWebp(markImage, path.join(brandDir, "madacorns-mark.png"), null, true);
  const markPng = await markImage.clone().png().toBuffer();

  const markWidth = even(Math.round((mark.width * headerHeight) / mark.height));
  const scaledWordHeight = wordHeight;
  const wordWidth = even(Math.round((word.width * scaledWordHeight) / word.height));
  const lockupWidth = markWidth + headerGap + wordWidth;
  const markBuf = await sharp(markPng).resize(markWidth, headerHeight, { fit: "fill" }).png().toBuffer();
  const wordBuf = await raw(word.rgba, word.width, word.height)
    .resize(wordWidth, scaledWordHeight, { fit: "fill" })
    .png()
    .toBuffer();
  const wordTop = Math.round((headerHeight - scaledWordHeight) / 2);
  const header = sharp({
    create: {
      width: lockupWidth,
      height: headerHeight,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  }).composite([
    { input: markBuf, left: 0, top: 0 },
    { input: wordBuf, left: markWidth + headerGap, top: wordTop },
  ]);
  await writePngWebp(
    header,
    path.join(brandDir, "madacorns-header.png"),
    path.join(brandDir, "madacorns-header.webp"),
  );

  const logoMaxHeight = 500;
  const logoMaxWidth = 880;
  const fitted = await fullImage
    .clone()
    .resize(logoMaxWidth, logoMaxHeight, { fit: "inside" })
    .png()
    .toBuffer();
  const fittedMeta = await sharp(fitted).metadata();
  await sharp({
    create: { width: ogWidth, height: ogHeight, channels: 4, background: paper },
  })
    .composite([
      {
        input: fitted,
        left: Math.round((ogWidth - fittedMeta.width) / 2),
        top: Math.round((ogHeight - fittedMeta.height) / 2),
      },
    ])
    .png({ compressionLevel: 9, palette: true, quality: 90, effort: 10 })
    .toFile(path.join(brandDir, "og.png"));

  const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
  const sizes = [32, 48, 180, 192, 512];
  const icons = {};
  for (const size of sizes) {
    const background = size >= 180 ? paper : transparent;
    icons[size] = await squareIcon(markPng, size, background);
  }
  await writeFile(path.join(brandDir, "icon-32.png"), icons[32]);
  await writeFile(path.join(brandDir, "icon-48.png"), icons[48]);
  await writeFile(path.join(brandDir, "apple-icon.png"), icons[180]);
  await writeFile(path.join(brandDir, "icon-192.png"), icons[192]);
  await writeFile(path.join(brandDir, "icon-512.png"), icons[512]);

  const icoImages = [];
  for (const size of [16, 32, 48]) {
    const png = size === 16 ? await squareIcon(markPng, 16, transparent) : icons[size];
    icoImages.push(await iconRgba(png));
  }
  await writeFile(path.join(root, "src", "app", "favicon.ico"), encodeIco(icoImages));

  const logoModule = `/** Pixel size of the derived logo files. Regenerated by \`npm run brand:assets\`. */
export const headerLogo = {
  src: "/brand/madacorns-header.webp",
  width: ${lockupWidth},
  height: ${headerHeight},
} as const;

export const fullLogo = {
  src: "/brand/madacorns-logo.webp",
  width: ${full.width},
  height: ${full.height},
} as const;

export const ogImage = {
  path: "/brand/og.png",
  width: ${ogWidth},
  height: ${ogHeight},
  alt: "MadAcorns",
} as const;
`;
  await writeFile(path.join(root, "src", "lib", "brand-logo.ts"), logoModule);

  const headerWebp = await readFile(path.join(brandDir, "madacorns-header.webp"));
  const fullPng = await readFile(path.join(brandDir, "madacorns-logo.png"));
  let opaqueWhite = 0;
  let clear = 0;
  for (let i = 0; i < full.rgba.length; i += 4) {
    const alpha = full.rgba[i + 3];
    if (alpha === 0) clear += 1;
    else if (alpha > 240 && full.rgba[i] > 245 && full.rgba[i + 1] > 245 && full.rgba[i + 2] > 245) {
      opaqueWhite += 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        full: { width: full.width, height: full.height, pngBytes: fullPng.length },
        mark: { width: mark.width, height: mark.height },
        word: { width: word.width, height: word.height },
        gapRows: gap.len,
        header: { width: lockupWidth, height: headerHeight, webpBytes: headerWebp.length },
        opaqueWhite,
        clear,
      },
      null,
      2,
    ),
  );
}

if (isDirect) {
  build().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
