import sharp from "sharp";
import { expect, test } from "vitest";
import type { GenerateRequest, GenerateResult } from "@/lib/ai/gateway";
import { parseCreativeBrief, type CreativeBrief } from "@/lib/brief-schema";
import { buildImageRequest, makePost, redoCaptionAndImage, redoImagePiece } from "@/lib/make-post";
import { pictureEditPrompt, runPictureEdit } from "@/lib/picture-edit";
import { drawTextOnImage } from "@/lib/picture-text-draw";
import { layoutText, textWidth, wrapText } from "@/lib/picture-text-layout";
import { buildPictureTakeRequest } from "@/lib/picture-take";
import { runTestEdits } from "@/lib/test-edits";
import {
  NO_LETTERING_PHRASE,
  applyTextPointer,
  clampTextBox,
  decorationsForVersion,
  hasAppDrawnText,
  newTextLayer,
  parseTextLayers,
  withNoLettering,
  type TextLayer,
} from "@/lib/picture-text";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function brief(): CreativeBrief {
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
    imagePrompt: "A glass jar of red sauce on a wooden table.",
    imageAspectRatio: "4:5",
    variations: 1,
  });
  if (!parsed) throw new Error("brief");
  return parsed;
}

function layer(patch: Partial<TextLayer> = {}): TextLayer {
  return { ...newTextLayer("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), text: "HELLO", ...patch };
}

function reply(request: GenerateRequest, body: string, images?: string[]): GenerateResult {
  return {
    generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    modelId: request.assetType === "image" ? "fixture/image" : "fixture/text",
    reply: body,
    inputTokens: 1,
    outputTokens: request.assetType === "image" ? 0 : 1,
    imageCount: request.assetType === "image" ? 1 : null,
    costUsd: 0.01,
    ...(images ? { images } : {}),
  };
}

test("text stays inside the picture and resize keeps the opposite corner", () => {
  const parked = clampTextBox({ x: 0.9, y: 0.85, width: 0.5, height: 0.3, fontSize: 0.5 });
  expect(parked).not.toBeNull();
  if (!parked) return;
  expect(parked.x + parked.width).toBeLessThanOrEqual(1);
  expect(parked.y + parked.height).toBeLessThanOrEqual(1);
  expect(parked.fontSize).toBeLessThanOrEqual(0.16);
  expect(parked.width).toBeGreaterThanOrEqual(0.22);
  const box = clampTextBox({ x: 0.2, y: 0.25, width: 0.3, height: 0.16, fontSize: 0.06 });
  expect(box).not.toBeNull();
  if (!box) return;
  const grown = applyTextPointer(box, { kind: "resize", handle: "se", pointerType: "mouse", dx: 0.08, dy: 0.04 });
  expect(grown).not.toBeNull();
  if (!grown) return;
  expect(grown.x).toBeCloseTo(box.x, 3);
  expect(grown.y).toBeCloseTo(box.y, 3);
  expect(grown.width).toBeGreaterThan(box.width);
  expect(grown.fontSize).toBeGreaterThan(box.fontSize);
  const moved = applyTextPointer(box, { kind: "move", pointerType: "touch", dx: -0.5, dy: -0.5 });
  expect(moved?.x).toBe(0);
  expect(moved?.y).toBe(0);
});

test("the five fonts wrap on the box and stay in bounds at two picture sizes", () => {
  const words = "Hot sauce for everyone on the block tonight";
  const narrow = wrapText("atkinson", words, 40, 120);
  const wide = wrapText("atkinson", words, 40, 800);
  expect(narrow.length).toBeGreaterThan(1);
  expect(wide).toEqual([words]);
  expect(textWidth("oswald", "HELLO", 48)).toBeLessThan(textWidth("playfair", "HELLO", 48));
  expect(textWidth("baskerville", "HELLO", 48)).toBeGreaterThan(0);
  expect(textWidth("handlee", "HELLO", 48)).toBeGreaterThan(0);
  const sample = layer({ text: words, width: 0.7, fontSize: 0.06, x: 0.1, y: 0.2 });
  const small = layoutText(sample, 800, 1000);
  const large = layoutText(sample, 1600, 2000);
  expect(small && large).toBeTruthy();
  if (!small || !large) return;
  expect(small.layer.x).toBeCloseTo(large.layer.x, 2);
  expect(small.layer.fontSize).toBeCloseTo(large.layer.fontSize, 3);
  expect(small.pixel.x).toBe(Math.round(small.layer.x * 800));
  expect(large.pixel.x).toBe(Math.round(large.layer.x * 1600));
  expect(small.pixel.x + small.pixel.width).toBeLessThanOrEqual(800);
  expect(small.pixel.y + small.pixel.height).toBeLessThanOrEqual(1000);
  expect(small.lines.length).toBeGreaterThan(1);
  expect(small.svg).toContain("<path ");
  expect(small.svg).not.toContain(words);
  for (const fontId of ["atkinson", "baskerville", "oswald", "handlee", "playfair"] as const) {
    const laid = layoutText(layer({ fontId, text: "HI" }), 600, 800);
    expect(laid?.svg).toContain("fill=\"#ffffff\"");
    expect(laid?.layer.fontId).toBe(fontId);
  }
});

test("drawn text changes the finished picture and leaves the clean bytes alone", async () => {
  const clean = new Uint8Array(
    await sharp({ create: { width: 480, height: 600, channels: 3, background: { r: 180, g: 40, b: 40 } } }).png().toBuffer(),
  );
  const before = Buffer.from(clean);
  const empty = await drawTextOnImage({ base: clean, contentType: "image/png", layers: [] });
  expect(empty.ok).toBe(true);
  if (!empty.ok) return;
  expect(Buffer.from(empty.bytes).equals(before)).toBe(true);
  const drawn = await drawTextOnImage({
    base: clean,
    contentType: "image/png",
    layers: [layer({ text: "HELLO", x: 0.12, y: 0.4, width: 0.76, fontSize: 0.1, outline: true })],
  });
  expect(drawn.ok).toBe(true);
  if (!drawn.ok) return;
  expect(Buffer.from(clean).equals(before)).toBe(true);
  expect(Buffer.from(drawn.bytes).equals(before)).toBe(false);
  const raw = await sharp(drawn.bytes).raw().toBuffer();
  let light = 0;
  for (let index = 0; index < raw.length; index += 3) {
    if ((raw[index] ?? 0) > 230 && (raw[index + 1] ?? 0) > 230 && (raw[index + 2] ?? 0) > 230) light += 1;
  }
  expect(light).toBeGreaterThan(40);
  expect(drawn.layers[0]?.x).toBeGreaterThanOrEqual(0);
  expect((drawn.layers[0]?.x ?? 1) + (drawn.layers[0]?.width ?? 1)).toBeLessThanOrEqual(1);
});

test("positions copy onto the next version, including the chosen picture", () => {
  const text = layer({ x: 0.21, y: 0.33, width: 0.4, fontSize: 0.05 });
  const other = layer({ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", x: 0.55, text: "Later" });
  const logo = { corner: "bottom-right", x: 0.7, y: 0.8, width: 0.12 };
  const pictures = [
    { id: "11111111-1111-4111-8111-111111111111", createdAt: "2026-12-01T00:00:00.000Z", placements: [{ ...logo, x: 0.2 }], text: [text] },
    { id: "22222222-2222-4222-8222-222222222222", createdAt: "2026-12-02T00:00:00.000Z", placements: [{ ...logo, x: 0.4 }], text: [other] },
  ];
  const original = { placements: [logo], text: [layer({ x: 0.08, text: "First" })] };
  const chosen = decorationsForVersion({
    pictureId: "",
    original,
    pictures,
    choice: { kind: "picture", pictureId: pictures[0]?.id ?? "" },
  });
  expect(chosen.text[0]?.x).toBe(0.21);
  expect(chosen.text[0]?.text).toBe("HELLO");
  expect(chosen.placements[0]?.x).toBe(0.2);
  chosen.text[0]!.x = 0.99;
  expect(pictures[0]?.text[0]?.x).toBe(0.21);
  const newest = decorationsForVersion({ pictureId: "", original, pictures, choice: { kind: "unset", pictureId: null } });
  expect(newest.text[0]?.text).toBe("Later");
  expect(newest.placements[0]?.x).toBe(0.4);
  const first = decorationsForVersion({ pictureId: "original", original, pictures, choice: { kind: "unset", pictureId: null } });
  expect(first.text[0]?.text).toBe("First");
  expect(first.placements[0]?.x).toBe(0.7);
  const named = decorationsForVersion({
    pictureId: pictures[1]?.id ?? "",
    original,
    pictures,
    choice: { kind: "original", pictureId: null },
  });
  expect(named.text[0]?.x).toBe(0.55);
  expect(hasAppDrawnText(chosen.text)).toBe(true);
  expect(hasAppDrawnText([])).toBe(false);
});

test("picture prompts gain the no-lettering line only when the post has app text", async () => {
  const plain = buildImageRequest({ brief: brief(), workspaceId, userId, match: { onImageText: "FOCUS", subject: "a jar" } });
  const marked = buildImageRequest({
    brief: brief(),
    workspaceId,
    userId,
    match: { onImageText: "FOCUS", subject: "a jar" },
    hasAppText: true,
  });
  expect(plain.prompt).toBe(buildImageRequest({ brief: brief(), workspaceId, userId, match: { onImageText: "FOCUS", subject: "a jar" } }).prompt);
  expect(plain.prompt.toLowerCase()).not.toContain(NO_LETTERING_PHRASE);
  expect(marked.prompt.toLowerCase()).toContain(NO_LETTERING_PHRASE);
  expect(marked.prompt).not.toContain("render exactly");
  expect(marked.prompt.endsWith("Aspect ratio: 4:5")).toBe(true);
  expect(withNoLettering(plain.prompt, false)).toBe(plain.prompt);

  const notes = pictureEditPrompt("make the jar blue", "4:5", ["bottom-right"]);
  const notesMarked = pictureEditPrompt("make the jar blue", "4:5", ["bottom-right"], true);
  const precise = pictureEditPrompt("remove the spoon", "4:5");
  const preciseMarked = pictureEditPrompt("remove the spoon", "4:5", [], true);
  expect(notes.toLowerCase()).not.toContain(NO_LETTERING_PHRASE);
  expect(precise.toLowerCase()).not.toContain(NO_LETTERING_PHRASE);
  expect(notesMarked.toLowerCase()).toContain(NO_LETTERING_PHRASE);
  expect(preciseMarked.toLowerCase()).toContain(NO_LETTERING_PHRASE);
  expect(notesMarked).toContain("Leave the bottom right corner clear");

  const take = buildPictureTakeRequest({
    workspaceId,
    userId,
    currentPrompt: "A jar on a wooden table.",
    priorPrompts: [],
    pictureDirection: "warm light",
    onImageText: "FOCUS",
    subject: "a jar",
  });
  const takeMarked = buildPictureTakeRequest({
    workspaceId,
    userId,
    currentPrompt: "A jar on a wooden table.",
    priorPrompts: [],
    pictureDirection: "warm light",
    onImageText: "FOCUS",
    subject: "a jar",
    appText: true,
  });
  expect(take.prompt.toLowerCase()).not.toContain(NO_LETTERING_PHRASE);
  expect(take.prompt).toContain("Words on the picture to keep: FOCUS");
  expect(takeMarked.prompt.toLowerCase()).toContain(NO_LETTERING_PHRASE);
  expect(takeMarked.prompt).not.toContain("FOCUS");

  const png = await sharp({ create: { width: 32, height: 40, channels: 3, background: { r: 180, g: 40, b: 40 } } }).png().toBuffer();
  const url = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
  const sent: GenerateRequest[] = [];
  const capture = async (request: GenerateRequest) => {
    sent.push(request);
    if (request.assetType === "image") return reply(request, "Image ready.", [url]);
    if (request.prompt.includes("Rewrite the picture prompt")) {
      return reply(request, JSON.stringify({ imagePrompt: "A low side view of the same jar on a stone ledge, cool morning light." }));
    }
    return reply(
      request,
      JSON.stringify({
        caption: "Wear gloves.",
        hashtags: ["#hotsauce"],
        altText: "A jar.",
        onImageText: "FOCUS",
        subject: "a glass jar of hot sauce",
      }),
    );
  };
  const fetchImpl = async () => new Response(Buffer.from(png));
  await redoImagePiece({
    brief: brief(),
    workspaceId,
    userId,
    variant: 1,
    match: { onImageText: "FOCUS", subject: "a jar" },
    hasAppText: false,
    generateImpl: capture,
    fetchImpl,
    onImage: async () => undefined,
  });
  await redoImagePiece({
    brief: brief(),
    workspaceId,
    userId,
    variant: 1,
    match: { onImageText: "FOCUS", subject: "a jar" },
    hasAppText: true,
    generateImpl: capture,
    fetchImpl,
    onImage: async () => undefined,
  });
  await redoCaptionAndImage({
    brief: brief(),
    workspaceId,
    userId,
    variant: 1,
    handleId: "22222222-2222-4222-8222-222222222222",
    priorMatch: { onImageText: "FOCUS", subject: "a jar" },
    hasAppText: true,
    generateImpl: capture,
    fetchImpl,
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  await makePost({
    brief: brief(),
    workspaceId,
    userId,
    hasAppText: true,
    generateImpl: capture,
    fetchImpl,
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  const image = { mediaType: "image/png" as const, base64: Buffer.from(png).toString("base64") };
  await runPictureEdit({
    workspaceId,
    userId,
    note: "make the jar blue",
    ratio: "4:5",
    image,
    mode: "notes",
    hasAppText: true,
    generateImpl: capture,
  });
  await runPictureEdit({
    workspaceId,
    userId,
    note: "remove the spoon",
    ratio: "4:5",
    image,
    mode: "precise",
    hasAppText: false,
    generateImpl: capture,
  });
  await runTestEdits({
    isAdmin: true,
    workspaceId,
    userId,
    note: "make the jar blue",
    image,
    hasAppText: true,
    generateImpl: capture,
  });

  const imagePrompts = sent.filter((request) => request.assetType === "image").map((request) => request.prompt);
  const redoPlain = imagePrompts[0] ?? "";
  const redoMarked = imagePrompts[1] ?? "";
  const bothMarked = imagePrompts[2] ?? "";
  const made = imagePrompts[3] ?? "";
  const notesRun = imagePrompts[4] ?? "";
  const preciseRun = imagePrompts[5] ?? "";
  const testEdit = imagePrompts[6] ?? "";
  expect(redoPlain.toLowerCase()).not.toContain(NO_LETTERING_PHRASE);
  expect(redoMarked.toLowerCase()).toContain(NO_LETTERING_PHRASE);
  expect(bothMarked.toLowerCase()).toContain(NO_LETTERING_PHRASE);
  expect(made.toLowerCase()).toContain(NO_LETTERING_PHRASE);
  expect(notesRun.toLowerCase()).toContain(NO_LETTERING_PHRASE);
  expect(notesRun).toContain("make the jar blue");
  expect(preciseRun.toLowerCase()).not.toContain(NO_LETTERING_PHRASE);
  expect(preciseRun).toContain("remove the spoon");
  expect(testEdit.toLowerCase()).toContain(NO_LETTERING_PHRASE);
  const parsed = parseTextLayers([layer()]);
  expect(parsed.ok).toBe(true);
});
