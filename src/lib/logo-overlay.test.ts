import sharp from "sharp";
import { expect, test } from "vitest";
import type { GenerateRequest } from "@/lib/ai/gateway";
import { parseCreativeBrief, type CreativeBrief } from "@/lib/brief-schema";
import { LOGO_CORNERS, type LogoCorner } from "@/lib/logo-copy";
import {
  LOGO_HARD_TO_SEE,
  LOW_CONTRAST_RATIO,
  clearCornerInstruction,
  contrastRatio,
  logoBox,
  overlayLogos,
  pickContrastingRole,
  replacePlacedLogos,
  relativeLuminance,
  withClearCorners,
  type OverlaySource,
} from "@/lib/logo-overlay";
import { normalizeLogoSlots } from "@/lib/picture-logos";
import { buildImageRequest } from "@/lib/make-post";
import { pictureEditPrompt } from "@/lib/picture-edit";
import { describePicture } from "@/lib/alt-text";
import { runPictureEdit } from "@/lib/picture-edit";
import { runTestEdits } from "@/lib/test-edits";
import { makePost, redoImagePiece } from "@/lib/make-post";
import { photosForModel, postPhotoProblem } from "@/lib/reference-photos";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const logoId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const photoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const RATIOS: { name: string; width: number; height: number }[] = [
  { name: "1:1", width: 1000, height: 1000 },
  { name: "16:9", width: 1600, height: 900 },
  { name: "4:5", width: 1080, height: 1350 },
  { name: "9:16", width: 1080, height: 1920 },
  { name: "3:4", width: 1200, height: 1600 },
  { name: "2:3", width: 1000, height: 1500 },
];

async function solid(width: number, height: number, color: { r: number; g: number; b: number }): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width, height, channels: 3, background: color },
    })
      .png()
      .toBuffer(),
  );
}

async function logoPng(width: number, height: number, color: { r: number; g: number; b: number; alpha?: number }): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width, height, channels: 4, background: { ...color, alpha: color.alpha ?? 1 } },
    })
      .png()
      .toBuffer(),
  );
}

function source(partial: Partial<OverlaySource> & Pick<OverlaySource, "versions" | "corner">): OverlaySource {
  return {
    source: "library",
    logoId,
    photoId: "",
    name: "Garden mark",
    sizePercent: 12,
    marginPercent: 3,
    ...partial,
  };
}

test("the logo box stays inside every frame and every corner", () => {
  const shapes = [
    { logoWidth: 400, logoHeight: 100 },
    { logoWidth: 80, logoHeight: 400 },
    { logoWidth: 200, logoHeight: 200 },
  ];
  for (const frame of RATIOS) {
    for (const corner of LOGO_CORNERS) {
      for (const shape of shapes) {
        const box = logoBox({
          pictureWidth: frame.width,
          pictureHeight: frame.height,
          ...shape,
          corner,
          sizePercent: 40,
          marginPercent: 15,
        });
        expect(box, `${frame.name} ${corner}`).not.toBeNull();
        if (!box) continue;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(frame.width);
        expect(box.y + box.height).toBeLessThanOrEqual(frame.height);
        expect(box.width).toBeGreaterThan(0);
        expect(box.height).toBeGreaterThan(0);
        expect(box.nw).toBeGreaterThan(0);
        expect(box.nw).toBeLessThanOrEqual(1);
      }
    }
  }
});

test("contrast picks the light logo on a dark corner and the dark logo on a light corner", () => {
  const dark = relativeLuminance(10, 12, 16);
  const light = relativeLuminance(250, 250, 250);
  const whiteLogo = relativeLuminance(255, 255, 255);
  const blackLogo = relativeLuminance(0, 0, 0);
  const onDark = pickContrastingRole(dark, [
    { role: "main", luminance: blackLogo },
    { role: "light", luminance: whiteLogo },
    { role: "dark", luminance: blackLogo },
  ]);
  const onLight = pickContrastingRole(light, [
    { role: "main", luminance: whiteLogo },
    { role: "light", luminance: whiteLogo },
    { role: "dark", luminance: blackLogo },
  ]);
  expect(onDark.role).toBe("light");
  expect(onDark.lowContrast).toBe(false);
  expect(onLight.role).toBe("dark");
  expect(onLight.lowContrast).toBe(false);
  const only = pickContrastingRole(light, [{ role: "main", luminance: whiteLogo }]);
  expect(only.role).toBe("main");
  expect(only.lowContrast).toBe(true);
  expect(contrastRatio(light, whiteLogo)).toBeLessThan(LOW_CONTRAST_RATIO);
});

test("a single low-contrast logo is drawn as-is, with no background box", async () => {
  const clean = await solid(80, 45, { r: 255, g: 255, b: 255 });
  const mark = await logoPng(20, 10, { r: 250, g: 250, b: 250 });
  const drawn = await overlayLogos({
    clean,
    contentType: "image/png",
    sources: [source({ corner: "bottom-right", versions: [{ role: "main", bytes: mark, filePath: "a/b/main.png" }] })],
  });
  expect(drawn.ok).toBe(true);
  if (!drawn.ok) return;
  expect(drawn.lowContrast).toBe(true);
  expect(drawn.placements[0]?.lowContrast).toBe(true);
  expect(drawn.placements[0]?.role).toBe("main");
  expect(LOGO_HARD_TO_SEE).toContain("Add a light or dark version");
  const pixels = await sharp(drawn.finished).removeAlpha().raw().toBuffer();
  const darkest = Math.min(...pixels);
  expect(darkest).toBeGreaterThan(240);
});

test("the finished file uses the contrasting logo and records the box", async () => {
  const clean = await solid(160, 90, { r: 8, g: 10, b: 18 });
  const white = await logoPng(40, 20, { r: 255, g: 255, b: 255 });
  const black = await logoPng(40, 20, { r: 0, g: 0, b: 0 });
  const drawn = await overlayLogos({
    clean,
    contentType: "image/png",
    sources: [
      source({
        corner: "bottom-right",
        versions: [
          { role: "main", bytes: black, filePath: `${workspaceId}/${logoId}/main.png` },
          { role: "light", bytes: white, filePath: `${workspaceId}/${logoId}/light.png` },
          { role: "dark", bytes: black, filePath: `${workspaceId}/${logoId}/dark.png` },
        ],
      }),
    ],
  });
  expect(drawn.ok).toBe(true);
  if (!drawn.ok) return;
  expect(drawn.separateFile).toBe(true);
  expect(drawn.placements[0]?.role).toBe("light");
  expect(drawn.placements[0]?.corner).toBe("bottom-right");
  expect(drawn.placements[0]?.x + drawn.placements[0]?.width).toBeLessThanOrEqual(1);
  expect(drawn.placements[0]?.y + drawn.placements[0]?.height).toBeLessThanOrEqual(1);
  const raw = await sharp(drawn.finished).raw().toBuffer({ resolveWithObject: true });
  const channels = raw.info.channels;
  const x = Math.round(drawn.placements[0]!.x * raw.info.width) + 2;
  const y = Math.round(drawn.placements[0]!.y * raw.info.height) + 2;
  const index = (y * raw.info.width + x) * channels;
  expect(raw.data[index]).toBeGreaterThan(200);
  expect(drawn.finished.byteLength).toBeGreaterThan(clean.byteLength / 4);
  expect(clean.byteLength).toBeGreaterThan(0);
});

test("a broken logo keeps the failure result and does not invent a picture", async () => {
  const clean = await solid(32, 18, { r: 20, g: 80, b: 40 });
  const drawn = await overlayLogos({
    clean,
    contentType: "image/png",
    sources: [source({ corner: "top-left", versions: [{ role: "main", bytes: new Uint8Array([1, 2, 3, 4]), filePath: "bad" }] })],
  });
  expect(drawn.ok).toBe(false);
  if (drawn.ok) return;
  expect(drawn.placements[0]?.corner).toBe("top-left");
  expect(clean[0]).toBe(0x89);
});

test("one logo per corner, and at most four", () => {
  const handle = { defaultLogoId: logoId, logoCorner: "bottom-right" as const, logoSizePercent: 12, logoMarginPercent: 3 };
  const exact = ["p1", "p2", "p3", "p4", "p5"];
  const slots = normalizeLogoSlots({
    chosen: [
      { source: "library", logoId, photoId: "", corner: "bottom-right", sizePercent: 12, marginPercent: 3, saveToLibrary: false },
      { source: "library", logoId: photoId, photoId: "", corner: "bottom-right", sizePercent: 12, marginPercent: 3, saveToLibrary: false },
      { source: "exact", logoId: "", photoId: "p1", corner: "top-left", sizePercent: 10, marginPercent: 2, saveToLibrary: true },
    ],
    exactPhotoIds: exact,
    handle,
  });
  const corners = slots.map((slot) => slot.corner);
  expect(new Set(corners).size).toBe(corners.length);
  expect(slots.length).toBeLessThanOrEqual(4);
  expect(slots.filter((slot) => slot.corner === "bottom-right")).toHaveLength(1);
  expect(slots.some((slot) => slot.photoId === "p5")).toBe(false);
});

test("the clear-corner line stays with the aspect line for make, redo, and edits", () => {
  const corners: LogoCorner[] = ["bottom-right", "top-left"];
  const line = clearCornerInstruction(corners);
  expect(line).toContain("bottom right");
  expect(line).toContain("top left");
  expect(line).toContain("no text and no important subject");
  const brief = parseCreativeBrief({
    idea: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Homemade gift",
      hook: "This year everyone's getting hot sauce.",
      why: "",
      source: "",
      remix: "",
    },
    inspiration: { note: "", items: [] },
    handles: [{ id: "22222222-2222-4222-8222-222222222222", name: "@dave.grows", platform: "Instagram", learnedStyle: "Short.", wordsToAvoid: [] }],
    tones: ["Funny"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "",
    mustInclude: "",
    callToAction: "",
    timing: "",
    angle: "A homemade gift.",
    keyMessage: "Hot sauce.",
    visualConcept: "A jar.",
    imagePrompt: "A glass jar of red sauce on a wooden table.",
    imageAspectRatio: "16:9",
    variations: 1,
  });
  if (!brief) throw new Error("brief");
  const made = buildImageRequest({ brief, workspaceId, userId, logoCorners: ["bottom-right"] });
  expect(made.prompt).toContain("Leave the bottom right corner clear");
  expect(made.prompt.endsWith("Aspect ratio: 16:9")).toBe(true);
  expect(made.images).toBeUndefined();
  const edited = pictureEditPrompt("make the jar blue", "16:9", ["bottom-right"]);
  expect(edited).toContain("Leave the bottom right corner clear");
  expect(edited).toContain("Aspect ratio: 16:9");
  expect(withClearCorners(made.prompt, ["bottom-right"])).toBe(made.prompt);
});

function briefWith(extra: Record<string, unknown> = {}): CreativeBrief {
  const parsed = parseCreativeBrief({
    idea: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Homemade gift",
      hook: "This year everyone's getting hot sauce.",
      why: "",
      source: "",
      remix: "",
    },
    inspiration: { note: "", items: [] },
    handles: [{ id: "22222222-2222-4222-8222-222222222222", name: "@dave.grows", platform: "Instagram", learnedStyle: "Short.", wordsToAvoid: [] }],
    tones: ["Funny"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "",
    mustInclude: "",
    callToAction: "",
    timing: "",
    angle: "A homemade gift.",
    keyMessage: "Hot sauce.",
    visualConcept: "A jar.",
    imagePrompt: "A glass jar of red sauce.",
    imageAspectRatio: "16:9",
    variations: 1,
    ...extra,
  });
  if (!parsed) throw new Error("brief");
  return parsed;
}

test("logo bytes never reach a model, and edits and alt text are given the clean picture", async () => {
  const logoBytes = await logoPng(12, 8, { r: 1, g: 2, b: 3 });
  const logoBase64 = Buffer.from(logoBytes).toString("base64");
  const clean = await solid(24, 16, { r: 40, g: 90, b: 140 });
  const cleanUrl = `data:image/png;base64,${Buffer.from(clean).toString("base64")}`;
  const sent: GenerateRequest[] = [];
  const capture = async (request: GenerateRequest) => {
    sent.push(request);
    if (request.assetType === "image") {
      return {
        generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        modelId: "fixture/image",
        reply: "Image ready.",
        inputTokens: 1,
        outputTokens: 0,
        imageCount: 1,
        costUsd: 0.01,
        images: [cleanUrl],
      };
    }
    return {
      generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      modelId: "fixture/text",
      reply: request.images?.length ? "A blue jar on a table." : '{"caption":"Hello.","hashtags":[],"altText":"A jar.","onImageText":"","subject":"a jar"}',
      inputTokens: 1,
      outputTokens: 1,
      imageCount: null,
      costUsd: 0.001,
    };
  };
  await makePost({
    brief: briefWith(),
    workspaceId,
    userId,
    logoCorners: ["bottom-right"],
    generateImpl: capture,
    fetchImpl: async () => new Response(Buffer.from(clean)),
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  await redoImagePiece({
    brief: briefWith(),
    workspaceId,
    userId,
    variant: 1,
    logoCorners: ["bottom-right"],
    generateImpl: capture,
    fetchImpl: async () => new Response(Buffer.from(clean)),
    onImage: async () => undefined,
  });
  const cleanInput = { mediaType: "image/png" as const, base64: Buffer.from(clean).toString("base64") };
  await runPictureEdit({
    workspaceId,
    userId,
    note: "make the jar blue",
    ratio: "16:9",
    image: cleanInput,
    mode: "precise",
    logoCorners: ["bottom-right"],
    generateImpl: capture,
  });
  await describePicture({
    workspaceId,
    userId,
    image: cleanInput,
    previousAlt: "A jar.",
    hint: "A jar.",
    generateImpl: capture,
  });
  await runTestEdits({
    isAdmin: true,
    workspaceId,
    userId,
    note: "make the jar blue",
    image: cleanInput,
    logoCorners: ["bottom-right"],
    generateImpl: capture,
  });
  const packed = JSON.stringify(sent);
  expect(packed).not.toContain(logoBase64);
  expect(packed).not.toContain(Buffer.from(logoBytes).toString("base64"));
  const pictureCalls = sent.filter((request) => request.assetType === "image" || (request.images?.length ?? 0) > 0);
  expect(pictureCalls.length).toBeGreaterThan(0);
  for (const request of pictureCalls) {
    const images = request.images ?? [];
    for (const image of images) {
      expect(image.base64).toBe(cleanInput.base64);
      expect(image.base64).not.toBe(logoBase64);
    }
  }
  expect(sent.some((request) => request.prompt.includes("Leave the bottom right corner clear"))).toBe(true);
  expect(photosForModel([{ use: "exact" }, { use: "likeness", consent: true }])).toEqual([{ use: "likeness", consent: true }]);
  expect(postPhotoProblem([{ use: "exact" }, { use: "likeness", consent: true }])).toBe("");
});

async function splitPicture(): Promise<Uint8Array> {
  const left = await sharp({ create: { width: 100, height: 80, channels: 3, background: { r: 255, g: 255, b: 255 } } })
    .png()
    .toBuffer();
  const right = await sharp({ create: { width: 100, height: 80, channels: 3, background: { r: 8, g: 8, b: 8 } } })
    .png()
    .toBuffer();
  return new Uint8Array(
    await sharp({ create: { width: 200, height: 80, channels: 3, background: { r: 8, g: 8, b: 8 } } })
      .composite([
        { input: left, left: 0, top: 0 },
        { input: right, left: 100, top: 0 },
      ])
      .png()
      .toBuffer(),
  );
}

test("moving a logo redraws that box on the clean picture and picks contrast for the new spot", async () => {
  const clean = await splitPicture();
  const white = await logoPng(40, 20, { r: 255, g: 255, b: 255 });
  const black = await logoPng(40, 20, { r: 0, g: 0, b: 0 });
  const versions = [
    { role: "main" as const, bytes: black, filePath: `${workspaceId}/${logoId}/main.png` },
    { role: "light" as const, bytes: white, filePath: `${workspaceId}/${logoId}/light.png` },
    { role: "dark" as const, bytes: black, filePath: `${workspaceId}/${logoId}/dark.png` },
  ];
  const placement = {
    source: "library" as const,
    logoId,
    photoId: "",
    name: "Garden mark",
    role: "main" as const,
    filePath: versions[0]!.filePath,
    corner: "bottom-right" as const,
    sizePercent: 12,
    marginPercent: 3,
    x: 0.85,
    y: 0.7,
    width: 0.12,
    height: 0.15,
    lowContrast: false,
  };
  const onDark = await replacePlacedLogos({
    clean,
    contentType: "image/png",
    items: [{ placement, versions, x: 0.62, y: 0.2, width: 0.2 }],
  });
  expect(onDark.ok).toBe(true);
  if (!onDark.ok) return;
  expect(onDark.placements[0]?.role).toBe("light");
  expect(onDark.placements[0]?.corner).toBe("bottom-right");
  expect(onDark.placements[0]?.lowContrast).toBe(false);
  expect(onDark.placements[0]?.x).toBeGreaterThan(0.5);
  const drawn = await sharp(onDark.finished).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => {
    const index = (y * drawn.info.width + x) * drawn.info.channels;
    return drawn.data[index] ?? 0;
  };
  const logoX = Math.round((onDark.placements[0]?.x ?? 0) * drawn.info.width) + 2;
  const logoY = Math.round((onDark.placements[0]?.y ?? 0) * drawn.info.height) + 2;
  expect(at(logoX, logoY)).toBeGreaterThan(200);
  expect(at(10, 10)).toBeGreaterThan(240);
  expect(at(190, 70)).toBeLessThan(30);
  const onLight = await replacePlacedLogos({
    clean,
    contentType: "image/png",
    items: [{ placement, versions, x: 0.05, y: 0.2, width: 0.2 }],
  });
  expect(onLight.ok).toBe(true);
  if (!onLight.ok) return;
  expect(onLight.placements[0]?.role).not.toBe("light");
  expect(onLight.placements[0]?.lowContrast).toBe(false);
  const only = await replacePlacedLogos({
    clean,
    contentType: "image/png",
    items: [
      {
        placement,
        versions: [{ role: "main", bytes: white, filePath: `${workspaceId}/${logoId}/main.png` }],
        x: 0.05,
        y: 0.2,
        width: 0.2,
      },
    ],
  });
  expect(only.ok).toBe(true);
  if (!only.ok) return;
  expect(only.placements[0]?.role).toBe("main");
  expect(only.placements[0]?.lowContrast).toBe(true);
  expect(only.separateFile).toBe(true);
});
