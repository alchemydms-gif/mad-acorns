import { expect, test, vi } from "vitest";
import { SCREENSHOT_MAX_BYTES } from "@/lib/handle-screenshots";
import {
  HEIC_SAVE_AS_MESSAGE,
  IMAGE_PREPARE_MESSAGE,
  PHOTO_HEIC_MESSAGE,
  JPEG_MIME,
  JPEG_QUALITY,
  ImageShrinkError,
  fittedSize,
  jpegFileName,
  preparePhotoUpload,
  prepareScreenshotUpload,
  shrinkImageFile,
} from "@/lib/client-image-shrink";
import { PHOTO_MAX_BYTES } from "@/lib/post-inputs";

test("fitted size never upscales, caps the long side at 1600, and keeps the aspect", () => {
  expect(fittedSize(800, 600)).toEqual({ width: 800, height: 600 });
  expect(fittedSize(1600, 900)).toEqual({ width: 1600, height: 900 });
  expect(fittedSize(100, 100)).toEqual({ width: 100, height: 100 });
  expect(fittedSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
  expect(fittedSize(3000, 4000)).toEqual({ width: 1200, height: 1600 });
  expect(fittedSize(5000, 5000)).toEqual({ width: 1600, height: 1600 });
  expect(fittedSize(1920, 1080)).toEqual({ width: 1600, height: 900 });
  expect(fittedSize(100, 2500)).toEqual({ width: 64, height: 1600 });

  for (const [width, height] of [
    [4000, 3000],
    [3000, 4000],
    [1920, 1080],
    [1080, 1920],
    [800, 600],
    [1601, 900],
    [100, 2500],
  ] as const) {
    const fitted = fittedSize(width, height);
    expect(fitted.width).toBeLessThanOrEqual(width);
    expect(fitted.height).toBeLessThanOrEqual(height);
    expect(Math.max(fitted.width, fitted.height)).toBeLessThanOrEqual(1600);
    if (Math.max(width, height) > 1600) expect(Math.max(fitted.width, fitted.height)).toBe(1600);
    const sourceRatio = width / height;
    const fittedRatio = fitted.width / fitted.height;
    expect(Math.abs(fittedRatio - sourceRatio) / sourceRatio).toBeLessThan(0.02);
  }

  expect(() => fittedSize(0, 400)).toThrow(ImageShrinkError);
});

test("jpeg names drop the old extension", () => {
  expect(jpegFileName("IMG_0001.PNG")).toBe("IMG_0001.jpg");
  expect(jpegFileName("already.jpg")).toBe("already.jpg");
  expect(jpegFileName("shot.heic")).toBe("shot.jpg");
  expect(jpegFileName("my.screenshot.webp")).toBe("my.screenshot.jpg");
  expect(jpegFileName(".heic")).toBe("screenshot.jpg");
});

function installCanvas(size: { width: number; height: number }, mode: "ok" | "retry" | "fail" = "ok") {
  const draws: { width: number; height: number; mime: string; quality: number }[] = [];
  vi.stubGlobal("createImageBitmap", async (_file: Blob, options?: { imageOrientation?: string }) => {
    if (mode === "fail") throw new Error("undecodable");
    if (options?.imageOrientation) {
      expect(options.imageOrientation).toBe("from-image");
      if (mode === "retry") throw new TypeError("imageOrientation is not supported");
    }
    return { width: size.width, height: size.height, close() {} };
  });
  vi.stubGlobal("document", {
    createElement(tag: string) {
      if (tag !== "canvas") throw new Error(tag);
      const canvas = {
        width: 0,
        height: 0,
        getContext() {
          return { drawImage() {} };
        },
        toBlob(callback: (blob: Blob | null) => void, mime: string, quality: number) {
          draws.push({ width: canvas.width, height: canvas.height, mime, quality });
          callback(new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])], { type: mime }));
        },
      };
      return canvas;
    },
  });
  return draws;
}

test("shrinks a large picture to a jpeg with the long side at 1600", async () => {
  const draws = installCanvas({ width: 4000, height: 3000 });
  try {
    const shrunk = await shrinkImageFile(new File([Uint8Array.from([1, 2, 3])], "phone.PNG", { type: "image/png" }));
    expect(shrunk.type).toBe(JPEG_MIME);
    expect(shrunk.name).toBe("phone.jpg");
    expect(draws).toEqual([{ width: 1600, height: 1200, mime: JPEG_MIME, quality: JPEG_QUALITY }]);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("a small picture is re-encoded as jpeg and is not upscaled", async () => {
  const draws = installCanvas({ width: 800, height: 600 });
  try {
    const shrunk = await shrinkImageFile(new File([Uint8Array.from([1])], "already.jpg", { type: "image/jpeg" }));
    expect(shrunk.type).toBe("image/jpeg");
    expect(shrunk.name).toBe("already.jpg");
    expect(draws[0]).toMatchObject({ width: 800, height: 600, mime: "image/jpeg" });
  } finally {
    vi.unstubAllGlobals();
  }
});

test("retries without the orientation option when the browser rejects it", async () => {
  const draws = installCanvas({ width: 3000, height: 4000 }, "retry");
  try {
    const shrunk = await shrinkImageFile(new File([Uint8Array.from([1])], "tall.png", { type: "image/png" }));
    expect(shrunk.type).toBe("image/jpeg");
    expect(draws[0]).toMatchObject({ width: 1200, height: 1600 });
  } finally {
    vi.unstubAllGlobals();
  }
});

test("a HEIC the browser cannot read asks for a PNG or JPEG", async () => {
  installCanvas({ width: 1, height: 1 }, "fail");
  try {
    const heic = new File([Uint8Array.from([1, 2])], "IMG.HEIC", { type: "image/heic" });
    await expect(shrinkImageFile(heic)).rejects.toThrow(HEIC_SAVE_AS_MESSAGE);
    const prepared = await prepareScreenshotUpload(heic);
    expect(prepared).toEqual({ error: HEIC_SAVE_AS_MESSAGE });
    const photo = await preparePhotoUpload(heic);
    expect(photo).toEqual({ error: PHOTO_HEIC_MESSAGE });
  } finally {
    vi.unstubAllGlobals();
  }
});

test("a non-image is refused before resize, and a shrunk file over 4 MB uses the size message", async () => {
  const notes = new File(["hello"], "notes.txt", { type: "text/plain" });
  let calls = 0;
  const skipped = await prepareScreenshotUpload(notes, async () => {
    calls += 1;
    return new File([Uint8Array.from([1])], "notes.jpg", { type: "image/jpeg" });
  });
  expect(calls).toBe(0);
  expect(skipped).toEqual({ error: "Use a PNG, JPEG, or WebP image." });

  const huge = new File([new Uint8Array(SCREENSHOT_MAX_BYTES + 1)], "phone.png", { type: "image/png" });
  const resized = await prepareScreenshotUpload(huge, async (file) => {
    calls += 1;
    expect(file.size).toBeGreaterThan(SCREENSHOT_MAX_BYTES);
    return new File([Uint8Array.from([1, 2, 3])], "phone.jpg", { type: "image/jpeg" });
  });
  expect(calls).toBe(1);
  expect(resized).toEqual({ file: expect.any(File) });
  if ("file" in resized) expect(resized.file.type).toBe("image/jpeg");

  const stillBig = await prepareScreenshotUpload(huge, async () => {
    return new File([new Uint8Array(SCREENSHOT_MAX_BYTES + 1)], "phone.jpg", { type: "image/jpeg" });
  });
  expect(stillBig).toEqual({ error: "Each screenshot must be 4 MB or smaller." });

  const junk = new File([new Uint8Array(SCREENSHOT_MAX_BYTES + 1)], "big.jpg", { type: "image/jpeg" });
  const refused = await prepareScreenshotUpload(junk, async () => {
    throw new ImageShrinkError("decode", IMAGE_PREPARE_MESSAGE);
  });
  expect(refused).toEqual({ error: "Each screenshot must be 4 MB or smaller." });

  const photoNotes = new File(["hello"], "notes.txt", { type: "text/plain" });
  const photoSkipped = await preparePhotoUpload(photoNotes, async () => {
    throw new Error("should not shrink");
  });
  expect(photoSkipped).toEqual({ error: "Use a PNG, JPEG, or WebP image." });

  const bigPhoto = new File([new Uint8Array(PHOTO_MAX_BYTES + 1)], "phone.png", { type: "image/png" });
  const photoReady = await preparePhotoUpload(bigPhoto, async (file) => {
    expect(file.size).toBeGreaterThan(PHOTO_MAX_BYTES);
    return new File([Uint8Array.from([1, 2, 3])], "phone.jpg", { type: "image/jpeg" });
  });
  expect(photoReady).toEqual({ file: expect.any(File) });
  if ("file" in photoReady) expect(photoReady.file.type).toBe("image/jpeg");

  const photoStillBig = await preparePhotoUpload(bigPhoto, async () => {
    return new File([new Uint8Array(PHOTO_MAX_BYTES + 1)], "phone.jpg", { type: "image/jpeg" });
  });
  expect(photoStillBig).toEqual({ error: "Each photo must be 4 MB or smaller." });
});
