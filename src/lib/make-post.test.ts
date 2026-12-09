import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { CostCeilingError, GatewayError, SpendCapError, generate, type GenerateRequest, type GenerateResult } from "@/lib/ai/gateway";
import { parseCreativeBrief, type CreativeBrief } from "@/lib/brief-schema";
import {
  alignImagePrompt,
  buildCaptionRequest,
  buildImageRequest,
  imageFileFromDataUrl,
  makePost,
  modelProblem,
  parseCaptionReply,
  parsePictureMatch,
  pictureMatchFromStored,
  redoCaptionAndImage,
  redoCaptionPiece,
  redoImagePiece,
  type MadeCaption,
} from "@/lib/make-post";
import { POST_CAP_MESSAGE } from "@/lib/brief-view";
import { CHOOSE_PHOTO_MESSAGE, PHOTO_READ_MESSAGE } from "@/lib/user-photo";
import {
  CAPTION_BAD_MESSAGE,
  IMAGE_PROVIDER_MESSAGE,
  POST_CAP_OFF_MESSAGE,
} from "@/lib/post-view";
import {
  CONSENT_MESSAGE,
  LIKENESS_LINE,
  PHOTO_OVER_CEILING_MESSAGE,
  PHOTO_REFUSED_MESSAGE,
  SECOND_PERSON_MESSAGE,
  type ReferenceImage,
} from "@/lib/reference-photos";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const handleId = "22222222-2222-4222-8222-222222222222";
const secondHandle = "33333333-3333-4333-8333-333333333333";
const KEY = "unit-test-openrouter-key";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function brief(
  patch: {
    variations?: number;
    handles?: CreativeBrief["handles"];
    postType?: string;
    imageAspectRatio?: string;
    imagePrompt?: string;
    pictureDirection?: string;
  } = {},
): CreativeBrief {
  const parsed = parseCreativeBrief({
    idea: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Homemade gift",
      hook: "This year everyone's getting hot sauce.",
      why: "Timely.",
      source: "From the season",
      remix: "",
    },
    inspiration: { note: "", items: [] },
    handles: patch.handles ?? [
      {
        id: handleId,
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "Short and jokey.",
        wordsToAvoid: ["#blessed"],
      },
    ],
    tones: ["Funny"],
    postType: patch.postType ?? "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "Wear gloves.",
    mustInclude: "Habaneros from the garden.",
    callToAction: "",
    timing: "",
    angle: "A homemade gift feels personal.",
    keyMessage: "Homemade hot sauce beats a store gift.",
    visualConcept: "A jar of red sauce on a wooden table.",
    imagePrompt: patch.imagePrompt ?? "A glass jar of red sauce on a wooden table.",
    pictureDirection: patch.pictureDirection,
    imageAspectRatio: patch.imageAspectRatio,
    variations: patch.variations ?? 1,
  });
  if (!parsed) throw new Error("fixture brief");
  return parsed;
}

function reply(text: string, images?: string[]): GenerateResult {
  return {
    generationId: "gen",
    modelId: "fixture/post",
    reply: text,
    inputTokens: 3,
    outputTokens: 5,
    imageCount: images ? 1 : null,
    costUsd: 0.01,
    ...(images ? { images } : {}),
  };
}

const captionJson = JSON.stringify({
  caption: "Wear gloves when you bottle the hot sauce.",
  hashtags: ["hotsauce", "#hotsauce"],
  altText: "A jar of red sauce on a wooden table.",
});

test("a charged refusal is copied onto the picture so the post total includes it", async () => {
  const captionId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const imageId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const refusalId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  let calls: { providerGenerationId: string; refused: boolean; costUsd: number; costIsActual: boolean | null }[] = [];
  await makePost({
    brief: brief(),
    workspaceId,
    userId,
    generateImpl: async (request) => {
      if (request.assetType === "image") {
        return {
          ...reply("Image ready.", [PNG]),
          generationId: imageId,
          modelId: "openai/gpt-image-2.6-sunburst",
          costUsd: 0.04,
          costIsActual: true,
          providerGenerationId: "gen-fallbackimage001",
          ceilingUsd: 0.15,
          calledAt: "2026-12-05T18:01:00.000Z",
          chargedRefusal: {
            generationId: refusalId,
            modelId: "microsoft/mai-image-2.7",
            costUsd: 0.02,
            providerGenerationId: "gen-refusedimage0001",
            costIsActual: true,
            ceilingUsd: 0.07,
            calledAt: "2026-12-05T18:00:00.000Z",
          },
        };
      }
      return {
        ...reply(captionJson),
        generationId: captionId,
        modelId: "anthropic/claude-opus-5.5",
        costUsd: 0.02,
        costIsActual: true,
        providerGenerationId: "gen-txtmeasured0001",
        ceilingUsd: 0.1824,
        calledAt: "2026-12-05T18:00:00.000Z",
      };
    },
    onCaption: async () => {},
    onImage: async (image) => {
      calls = image.calls.map((call) => ({
        providerGenerationId: call.providerGenerationId,
        refused: call.refused,
        costUsd: call.costUsd,
        costIsActual: call.costIsActual,
      }));
    },
  });
  expect(calls).toEqual([
    {
      providerGenerationId: "gen-refusedimage0001",
      refused: true,
      costUsd: 0.02,
      costIsActual: true,
    },
    {
      providerGenerationId: "gen-fallbackimage001",
      refused: false,
      costUsd: 0.04,
      costIsActual: true,
    },
  ]);
});

test("a caption retry keeps both prompts, and the picture keeps its model", async () => {
  const saved: MadeCaption[] = [];
  let textCalls = 0;
  await makePost({
    brief: brief(),
    workspaceId,
    userId,
    generateImpl: async (request) => {
      if (request.assetType === "image") {
        return {
          ...reply("Image ready.", [PNG]),
          generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          modelId: "openai/gpt-image-2.6-sunburst",
          costUsd: 0.04,
          fallbackFromModelId: "microsoft/mai-image-2.7",
        };
      }
      textCalls += 1;
      if (textCalls === 1) return reply("{");
      return {
        ...reply(captionJson),
        generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        modelId: "anthropic/claude-opus-5.5",
        costUsd: 0.02,
      };
    },
    onCaption: async (caption) => {
      saved.push(caption);
    },
    onImage: async (image) => {
      expect(image.calls[0]?.modelId).toBe("openai/gpt-image-2.6-sunburst");
      expect(image.calls[0]?.fallbackFromModelId).toBe("microsoft/mai-image-2.7");
      expect(image.calls[0]?.logged).toBe(true);
      expect(image.calls[0]?.prompt).toContain("Aspect ratio: 4:5");
    },
  });
  expect(saved[0]?.calls).toHaveLength(2);
  expect(saved[0]?.calls[0]?.logged).toBe(false);
  expect(saved[0]?.calls[0]?.prompt.length).toBeGreaterThan(0);
  expect(saved[0]?.calls[1]?.modelId).toBe("anthropic/claude-opus-5.5");
  expect(saved[0]?.calls[1]?.logged).toBe(true);
  expect(saved[0]?.calls[1]?.costUsd).toBe(0.02);
  expect(saved[0]?.calls[1]?.prompt).toContain("not valid JSON");
});

test("a caption reply keeps the text, the tags, and the alt text", () => {
  const withPicture = JSON.stringify({
    caption: "Wear gloves when you bottle the hot sauce.",
    hashtags: ["hotsauce", "#hotsauce"],
    altText: "A jar of red sauce on a wooden table.",
    onImageText: "FOCUS",
    subject: "a glass jar of hot sauce",
  });
  const parsed = parseCaptionReply("```json\n" + withPicture + "\n```");
  expect(parsed).toEqual({
    caption: "Wear gloves when you bottle the hot sauce.",
    hashtags: ["#hotsauce"],
    altText: "A jar of red sauce on a wooden table.",
  });
  expect(parsePictureMatch("```json\n" + withPicture + "\n```", parsed?.caption ?? "")).toEqual({
    onImageText: "FOCUS",
    subject: "a glass jar of hot sauce",
  });
  expect(parsePictureMatch(JSON.stringify({ caption: "No words here.", onImageText: "none", subject: "" }), "No words here.")).toEqual({
    onImageText: "",
    subject: "No words here.",
  });
  expect(parsePictureMatch('{"caption":"Bring the jar.","on_image_text":"  Forge  ","main_subject":"a labeled jar"}', "Bring the jar.")).toEqual({
    onImageText: "Forge",
    subject: "a labeled jar",
  });
  expect(parseCaptionReply("nope")).toBeNull();
  expect(parseCaptionReply("Wear gloves today, friends.")?.caption).toBe("Wear gloves today, friends.");
  const visible = "The backyard tomatoes are ready to bottle.";
  const echoed = `${visible}\n\nFollow this brief:\n${"B".repeat(900)}\naltText: Ripe red tomatoes.\nonImageText: \nsubject: backyard tomatoes`;
  expect(Array.from(echoed).length).toBeGreaterThan(900);
  expect(parseCaptionReply(echoed)?.caption).toBe(visible);
  const file = imageFileFromDataUrl(PNG);
  expect(file?.contentType).toBe("image/png");
  expect(file?.bytes[0]).toBe(0x89);
});

test("caption and picture requests use the priced rows and the stored prompts", async () => {
  const source = readFileSync(join(import.meta.dirname, "make-post.ts"), "utf8");
  expect(source).not.toMatch(/claude|gpt-image|flux|mai-image/i);
  expect(source).toContain("CAPTION_COST_ROW");
  expect(source).toContain("IMAGE_COST_ROW");
  expect(source).toContain("pictureDirection");
  expect(source).toContain("different take");
  const actions = readFileSync(join(import.meta.dirname, "../app/shape/actions.ts"), "utf8");
  expect(actions).toContain('MAD_ACORNS_POST_FIXTURE !== "1"');
  expect(actions).toContain('NODE_ENV === "production"');

  const one = brief();
  const caption = buildCaptionRequest({ brief: one, handleIndex: 0, workspaceId, userId, retry: false });
  expect(caption).toMatchObject({ assetType: "text", qualityTier: "best" });
  expect(caption.prompt).toContain("at most 2200 characters");
  expect(caption.prompt).toContain("Words to avoid: #blessed");
  expect(caption.prompt).toContain('{"caption":""');
  const image = buildImageRequest({ brief: one, workspaceId, userId });
  expect(image).toMatchObject({ assetType: "image", qualityTier: "best" });
  const standard = buildImageRequest({ brief: one, workspaceId, userId, pictureTier: "standard" });
  expect(standard).toMatchObject({ assetType: "image", qualityTier: "standard" });
  const sent: GenerateRequest[] = [];
  await makePost({
    brief: one,
    workspaceId,
    userId,
    pictureTier: "standard",
    generateImpl: async (request) => {
      sent.push(request);
      return request.assetType === "image" ? reply("Image ready.", [PNG]) : reply(captionJson);
    },
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  expect(sent.map((request) => `${request.assetType}/${request.qualityTier}`)).toEqual(["text/best", "image/standard"]);
  expect(image.imageAspectRatio).toBe("4:5");
  expect(image.prompt).toContain("Aspect ratio: 4:5");
  expect(image.prompt).not.toContain("Instagram");
  expect(image.prompt).toContain("glass jar of red sauce");
  const sentImage = sent.find((request) => request.assetType === "image");
  expect(sentImage?.imageAspectRatio).toBe("4:5");
  expect(sentImage?.prompt).toContain("Aspect ratio: 4:5");
});

test("make sends the stored prompt, and redo picture asks for a different take", async () => {
  const direction = "close-up, warm evening light, no people, leave the top third empty";
  const stored = `A jar on a wooden table, ${direction}, no words on the picture.`;
  const one = brief({ pictureDirection: direction, imagePrompt: stored });
  const sent: GenerateRequest[] = [];
  const generateImpl = async (request: GenerateRequest) => {
    sent.push(request);
    if (request.assetType === "image") return reply("Image ready.", [PNG]);
    if (request.qualityTier === "draft") {
      return reply(
        JSON.stringify({
          imagePrompt:
            "A low side view of the same jar on a stone ledge, cool morning light, the top third empty, no words on the picture.",
        }),
      );
    }
    return reply(captionJson);
  };
  await makePost({
    brief: one,
    workspaceId,
    userId,
    generateImpl,
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  const images = sent.filter((request) => request.assetType === "image");
  const texts = sent.filter((request) => request.assetType === "text");
  expect(images).toHaveLength(1);
  expect(texts).toHaveLength(1);
  expect(texts[0]?.qualityTier).toBe("best");
  expect(images[0]?.prompt).toContain(direction);
  expect(images[0]?.prompt.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(images[0]?.prompt.endsWith("Aspect ratio: 4:5")).toBe(true);
  expect(sent.some((request) => request.qualityTier === "draft")).toBe(false);

  const previous = images[0]?.prompt ?? "";
  sent.length = 0;
  await redoImagePiece({
    brief: one,
    workspaceId,
    userId,
    variant: 1,
    match: { onImageText: "FOCUS", subject: "a glass jar of hot sauce" },
    pictureTakes: { lastPrompt: previous, priorPrompts: ["An older wide shot of the jar on the table."] },
    imageSeed: 424242,
    generateImpl,
    onImage: async () => undefined,
  });
  expect(sent.map((request) => `${request.assetType}/${request.qualityTier}`)).toEqual(["text/draft", "image/best"]);
  expect(sent[0]?.prompt).toContain(previous);
  expect(sent[0]?.prompt).toContain("An older wide shot of the jar on the table.");
  expect(sent[0]?.prompt).toContain(direction);
  expect(sent[0]?.prompt).toContain("FOCUS");
  const next = sent[1]?.prompt ?? "";
  expect(next).not.toBe(previous);
  expect(next).toContain("stone ledge");
  expect(next).toContain(direction);
  expect(next).toContain("render exactly this and no other words: FOCUS");
  expect(next).toContain("a glass jar of hot sauce");
  expect(next.indexOf("stone ledge")).toBeLessThan(next.indexOf("FOCUS"));
  expect(next.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(next.endsWith("Aspect ratio: 4:5")).toBe(true);
  expect(sent[1]?.imageSeed).toBe(424242);
  expect(one.imagePrompt).toBe(stored);
});

test("the picture follows the first caption, and the stored brief prompt is left as it is", async () => {
  const direction = "close-up, warm evening light, no people, leave the top third empty";
  const stored = `A poster that says FORGE in big letters, ${direction}.`;
  const one = brief({
    pictureDirection: direction,
    imagePrompt: stored,
    handles: [
      brief().handles[0],
      {
        id: secondHandle,
        name: "@dave.writes",
        platform: "X",
        learnedStyle: "Short.",
        wordsToAvoid: [],
      },
    ],
  });
  const first = JSON.stringify({
    caption: "The jar on the table says focus.",
    hashtags: ["#hotsauce"],
    altText: "A jar.",
    onImageText: "FOCUS",
    subject: "a glass jar of hot sauce",
  });
  const second = JSON.stringify({
    caption: "A short note about sneakers.",
    hashtags: [],
    altText: "Shoes.",
    onImageText: "SECOND",
    subject: "a pair of sneakers",
  });
  const sent: GenerateRequest[] = [];
  await makePost({
    brief: one,
    workspaceId,
    userId,
    generateImpl: async (request) => {
      sent.push(request);
      if (request.assetType === "image") return reply("Image ready.", [PNG]);
      return reply(request.prompt.includes("at most 280") ? second : first);
    },
    onCaption: async (caption) => {
      if (caption.handleId === handleId) {
        expect(caption.caption).toBe("The jar on the table says focus.");
        expect(caption.pictureMatch).toEqual({ onImageText: "FOCUS", subject: "a glass jar of hot sauce" });
      } else {
        expect(caption.pictureMatch).toBeNull();
      }
    },
    onImage: async () => undefined,
  });
  const texts = sent.filter((request) => request.assetType === "text");
  const images = sent.filter((request) => request.assetType === "image");
  expect(texts).toHaveLength(2);
  expect(images).toHaveLength(1);
  expect(texts.every((request) => request.images === undefined)).toBe(true);
  expect(texts.every((request) => !request.prompt.includes("Look at the attached photo"))).toBe(true);
  expect(texts[0]?.prompt).toContain("onImageText");
  expect(texts[1]?.prompt).not.toContain("onImageText");
  expect(texts.map((request) => request.qualityTier)).toEqual(["best", "best"]);
  const prompt = images[0]?.prompt ?? "";
  expect(prompt).toContain("render exactly this and no other words: FOCUS");
  expect(prompt).toContain("a glass jar of hot sauce");
  expect(prompt).not.toContain("SECOND");
  expect(prompt).not.toContain("sneakers");
  expect(prompt).toContain(direction);
  expect(prompt).toContain("FORGE");
  expect(prompt.indexOf("FORGE")).toBeLessThan(prompt.indexOf("FOCUS"));
  expect(prompt).toContain("This text rule wins over any words named earlier.");
  expect(prompt.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(prompt.endsWith("Aspect ratio: 4:5")).toBe(true);
  expect(one.imagePrompt).toBe(stored);
  expect(sent.some((request) => request.qualityTier === "draft")).toBe(false);

  const quiet = alignImagePrompt(stored, "4:5", { onImageText: "", subject: "a glass jar of hot sauce" });
  expect(quiet).toContain("do not render any words, letters, or numbers");
  expect(quiet).not.toContain("render exactly this");
  expect(quiet).toContain(direction);
  expect(quiet.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(quiet.endsWith("Aspect ratio: 4:5")).toBe(true);
  const remembered = pictureMatchFromStored(
    [{ modelId: "fixture/post", prompt: "caption prompt" }, { pictureMatch: { onImageText: "none", subject: "a remembered jar" } }],
    "Wear gloves.",
  );
  expect(remembered).toEqual({ onImageText: "", subject: "a remembered jar" });

  const again: GenerateRequest[] = [];
  await redoCaptionAndImage({
    brief: one,
    workspaceId,
    userId,
    variant: 1,
    handleId,
    priorMatch: { onImageText: "OLD", subject: "an old subject" },
    generateImpl: async (request) => {
      again.push(request);
      if (request.assetType === "image") return reply("Image ready.", [PNG]);
      return reply(
        JSON.stringify({
          caption: "Bottled this morning.",
          hashtags: [],
          altText: "A jar.",
          onImageText: "Forge",
          subject: "a jar of hot sauce",
        }),
      );
    },
    onCaption: async (caption) => {
      expect(caption.caption).toBe("Bottled this morning.");
      expect(caption.pictureMatch?.onImageText).toBe("Forge");
    },
    onImage: async () => undefined,
  });
  expect(again.map((request) => `${request.assetType}/${request.qualityTier}`)).toEqual([
    "text/best",
    "text/draft",
    "image/best",
  ]);
  const bothPicture = again.find((request) => request.assetType === "image")?.prompt ?? "";
  expect(bothPicture).toContain("use a noticeably different composition than before");
  expect(bothPicture).toContain("render exactly this and no other words: Forge");
  expect(bothPicture).toContain("a jar of hot sauce");
  expect(bothPicture).not.toContain("OLD");
  expect(bothPicture).toContain(direction);
  expect(bothPicture.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(bothPicture.endsWith("Aspect ratio: 4:5")).toBe(true);
  expect(bothPicture).not.toBe(images[0]?.prompt);
  expect(one.imagePrompt).toBe(stored);

  const skipped: GenerateRequest[] = [];
  await makePost({
    brief: one,
    workspaceId,
    userId,
    existing: [
      {
        variant: 1,
        handleIds: [handleId, secondHandle],
        hasImage: false,
        drivingMatch: { onImageText: "FOCUS", subject: "a glass jar of hot sauce" },
      },
    ],
    generateImpl: async (request) => {
      skipped.push(request);
      return reply("Image ready.", [PNG]);
    },
    onCaption: async () => {
      throw new Error("caption should stay");
    },
    onImage: async () => undefined,
  });
  expect(skipped.map((request) => request.assetType)).toEqual(["image"]);
  expect(skipped[0]?.prompt).toContain("FOCUS");
  expect(skipped[0]?.prompt).toContain(direction);
  expect(skipped[0]?.prompt.match(/Aspect ratio:/g)).toHaveLength(1);
});

test("the picture shape follows the first handle, the post type, or a saved choice", () => {
  const instagram = brief().handles[0];
  const xHandle = { ...instagram, platform: "X" };
  const xSingle = buildImageRequest({ brief: brief({ handles: [xHandle] }), workspaceId, userId });
  expect(xSingle.imageAspectRatio).toBe("16:9");
  expect(xSingle.prompt).toContain("Aspect ratio: 16:9");
  expect(xSingle.prompt).not.toContain(";");
  const xMeme = buildImageRequest({ brief: brief({ handles: [xHandle], postType: "Meme" }), workspaceId, userId });
  const xQuote = buildImageRequest({
    brief: brief({ handles: [xHandle], postType: "Quote or stat card" }),
    workspaceId,
    userId,
  });
  expect(xMeme.imageAspectRatio).toBe("1:1");
  expect(xMeme.prompt).toContain("Aspect ratio: 1:1");
  expect(xQuote.imageAspectRatio).toBe("1:1");
  expect(xQuote.prompt).toContain("Aspect ratio: 1:1");
  const firstX = buildImageRequest({ brief: brief({ handles: [xHandle, instagram] }), workspaceId, userId });
  const firstInstagram = buildImageRequest({ brief: brief({ handles: [instagram, xHandle] }), workspaceId, userId });
  expect(firstX.imageAspectRatio).toBe("16:9");
  expect(firstX.prompt).toContain("Aspect ratio: 16:9");
  expect(firstInstagram.imageAspectRatio).toBe("4:5");
  expect(firstInstagram.prompt).toContain("Aspect ratio: 4:5");
  const overridden = buildImageRequest({
    brief: brief({ handles: [xHandle], imageAspectRatio: "1:1" }),
    workspaceId,
    userId,
  });
  expect(overridden.imageAspectRatio).toBe("1:1");
  expect(overridden.prompt).toContain("Aspect ratio: 1:1");
  expect(overridden.prompt).not.toContain("16:9");
});

test("makes one caption per handle and one picture per version, and skips pieces already stored", async () => {
  const calls: GenerateRequest[] = [];
  const second = brief({
    variations: 2,
    handles: [
      brief().handles[0],
      {
        id: secondHandle,
        name: "@dave.writes",
        platform: "X",
        learnedStyle: "Short.",
        wordsToAvoid: [],
      },
    ],
  });
  const captions: string[] = [];
  const images: number[] = [];
  await makePost({
    brief: second,
    workspaceId,
    userId,
    generateImpl: async (request) => {
      calls.push(request);
      if (request.assetType === "image") return reply("Image ready.", [PNG]);
      return reply(captionJson);
    },
    onCaption: async (caption) => {
      captions.push(`${caption.variant}:${caption.platform}`);
    },
    onImage: async (image) => {
      images.push(image.variant);
    },
  });
  expect(calls.map((call) => `${call.assetType}/${call.qualityTier}`)).toEqual([
    "text/best",
    "text/best",
    "image/best",
    "text/best",
    "text/best",
    "image/best",
  ]);
  expect(captions).toEqual(["1:Instagram", "1:X", "2:Instagram", "2:X"]);
  expect(images).toEqual([1, 2]);
  expect(calls[0]?.prompt).toContain("at most 2200 characters");
  expect(calls[1]?.prompt).toContain("at most 280 characters");

  const again: GenerateRequest[] = [];
  const made = await makePost({
    brief: second,
    workspaceId,
    userId,
    existing: [{ variant: 1, handleIds: [handleId], hasImage: true }],
    generateImpl: async (request) => {
      again.push(request);
      if (request.assetType === "image") return reply("Image ready.", [PNG]);
      return reply(captionJson);
    },
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  expect(made).toEqual({ error: null, complete: true });
  expect(again.map((call) => call.assetType)).toEqual(["text", "text", "text", "image"]);
  expect(again.filter((call) => call.assetType === "text" && call.prompt.includes("Instagram"))).toHaveLength(1);
});

test("a spend cap stops the call and a bad caption is not stored", async () => {
  const stored: string[] = [];
  const blocked = await makePost({
    brief: brief(),
    workspaceId,
    userId,
    generateImpl: async () => {
      throw new SpendCapError("This call could cost up to $0.18 and $0.00 is left this month.");
    },
    onCaption: async () => {
      stored.push("caption");
    },
    onImage: async () => {
      stored.push("image");
    },
  });
  expect(blocked).toEqual({ error: POST_CAP_MESSAGE, complete: false });
  expect(stored).toEqual([]);

  const off = await makePost({
    brief: brief(),
    workspaceId,
    userId,
    generateImpl: async () => {
      throw new SpendCapError("This workspace's monthly cap is $0, so generation is turned off.");
    },
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  expect(off.error).toBe(POST_CAP_OFF_MESSAGE);

  let calls = 0;
  const bad = await makePost({
    brief: brief(),
    workspaceId,
    userId,
    generateImpl: async () => {
      calls += 1;
      return reply("{");
    },
    onCaption: async () => {
      stored.push("caption");
    },
    onImage: async () => undefined,
  });
  expect(calls).toBe(2);
  expect(bad.error).toBe(CAPTION_BAD_MESSAGE);
  expect(stored).toEqual([]);
});

type ModelRow = {
  asset_type: string;
  quality_tier: string;
  model_id: string;
  max_cost_usd: string;
  max_output_tokens: number;
  max_prompt_usd_per_million: string;
  max_completion_usd_per_million: string;
  max_image_usd: string;
  enabled: boolean;
  request_api?: string;
  image_quality?: string | null;
  image_aspect_ratio?: string | null;
  fallback_quality_tier?: string | null;
};

const draftTextRow: ModelRow = {
  asset_type: "text",
  quality_tier: "draft",
  model_id: "anthropic/claude-haiku-5.5",
  max_cost_usd: "0.001140",
  max_output_tokens: 1024,
  max_prompt_usd_per_million: "0.125000",
  max_completion_usd_per_million: "0.625000",
  max_image_usd: "0",
  enabled: true,
  request_api: "chat",
};

const textRow: ModelRow = {
  asset_type: "text",
  quality_tier: "best",
  model_id: "anthropic/claude-opus-5.5",
  max_cost_usd: "0.182400",
  max_output_tokens: 4096,
  max_prompt_usd_per_million: "5.000000",
  max_completion_usd_per_million: "25.000000",
  max_image_usd: "0",
  enabled: true,
  request_api: "chat",
};

const standardImageRow: ModelRow = {
  asset_type: "image",
  quality_tier: "standard",
  model_id: "microsoft/mai-image-2.7",
  max_cost_usd: "0.070000",
  max_output_tokens: 1,
  max_prompt_usd_per_million: "0",
  max_completion_usd_per_million: "0",
  max_image_usd: "0.070000",
  enabled: true,
  request_api: "images",
  image_quality: null,
  image_aspect_ratio: "1:1",
  fallback_quality_tier: "best",
};

const imageRow: ModelRow = {
  asset_type: "image",
  quality_tier: "best",
  model_id: "openai/gpt-image-2.6-sunburst",
  max_cost_usd: "0.150000",
  max_output_tokens: 1,
  max_prompt_usd_per_million: "0",
  max_completion_usd_per_million: "0",
  max_image_usd: "0.150000",
  enabled: true,
  request_api: "images",
  image_quality: "high",
  image_aspect_ratio: null,
  fallback_quality_tier: "standard",
};

function chain(result: { data: unknown; error: { message: string } | null }) {
  const filter = {
    eq() {
      return filter;
    },
    maybeSingle() {
      return Promise.resolve(result);
    },
    single() {
      return Promise.resolve(result);
    },
  };
  return filter;
}

function ledgerMicros(value: unknown): number {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  const [whole, fraction = ""] = text.split(".");
  const digits = (fraction + "000000").slice(0, 6);
  return Number(whole) * 1_000_000 + Number(digits);
}

function ledger(options: {
  spend: { monthly_spend_cap_usd: string; spend_usd: string }[];
  responses: { status?: number; body: unknown }[];
  draft?: boolean;
}) {
  const inserted: Record<string, unknown>[] = [];
  const requests: { url: string; body: unknown }[] = [];
  let responseIndex = 0;
  let spendIndex = 0;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const scripted = options.responses[responseIndex];
    responseIndex += 1;
    requests.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")) });
    if (!scripted) return Response.json({ error: { message: "unexpected extra call" } }, { status: 500 });
    return Response.json(scripted.body, { status: scripted.status ?? 200 });
  }) as typeof fetch;
  const supabase = {
    from(table: string) {
      if (table === "model_configs") {
        const filters: Record<string, string> = {};
        const filter = {
          eq(column: string, value: string) {
            filters[column] = value;
            return filter;
          },
          maybeSingle() {
            const catalog = options.draft ? [draftTextRow, textRow, imageRow, standardImageRow] : [textRow, imageRow, standardImageRow];
            const match =
              catalog.find((row) => row.asset_type === filters.asset_type && row.quality_tier === filters.quality_tier) ??
              null;
            return Promise.resolve({ data: match, error: null });
          },
        };
        return { select: () => filter };
      }
      if (table === "workspace_monthly_spend") {
        throw new Error("cap check must use reserve_spend");
      }
      if (table === "generations") {
        return {
          insert(row: Record<string, unknown>) {
            inserted.push(row);
            return { select: () => chain({ data: { id: `gen-${inserted.length}` }, error: null }) };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
    rpc(name: string, args: Record<string, unknown> = {}) {
      if (name === "settle_spend" || name === "release_spend") {
        return Promise.resolve({ data: { ok: true }, error: null });
      }
      if (name !== "reserve_spend") {
        return Promise.resolve({ data: null, error: { message: `unexpected rpc ${name}` } });
      }
      const row = options.spend[Math.min(spendIndex, options.spend.length - 1)] ?? null;
      spendIndex += 1;
      if (!row) return Promise.resolve({ data: { ok: false, code: "missing" }, error: null });
      const cap = ledgerMicros(row.monthly_spend_cap_usd);
      const spent = ledgerMicros(row.spend_usd);
      const ceiling = ledgerMicros(args.p_ceiling_usd);
      if (cap === 0 || spent + ceiling > cap) {
        return Promise.resolve({
          data: {
            ok: false,
            code: "cap",
            cap_usd: row.monthly_spend_cap_usd,
            spent_usd: row.spend_usd,
            held_usd: "0.000000",
          },
          error: null,
        });
      }
      return Promise.resolve({
        data: { ok: true, hold_id: `hold-${spendIndex}`, cap_usd: row.monthly_spend_cap_usd, spent_usd: row.spend_usd, held_usd: "0" },
        error: null,
      });
    },
  } as unknown as SupabaseClient;
  return { inserted, requests, fetchImpl, supabase };
}

const textBody = {
  choices: [{ message: { content: captionJson } }],
  usage: { prompt_tokens: 20, completion_tokens: 30, cost: 0.02 },
};

const imageBody = {
  data: [
    {
      b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      media_type: "image/png",
    },
  ],
  usage: { prompt_tokens: 12, completion_tokens: 0, cost: 0.04 },
};

test("each paid call writes a generations cost row, including a picture that fails after the caption", async () => {
  const spies = ["log", "info", "warn", "error", "debug"].map((method) =>
    vi.spyOn(console, method as "error").mockImplementation(() => undefined),
  );
  try {
    const ok = ledger({
      spend: [{ monthly_spend_cap_usd: "5.000000", spend_usd: "0" }],
      responses: [{ body: textBody }, { body: imageBody }],
    });
    const images: number[] = [];
    const made = await makePost({
      brief: brief(),
      workspaceId,
      userId,
      generateImpl: (request) => generate(request, { supabase: ok.supabase, fetchImpl: ok.fetchImpl, apiKey: KEY }),
      onCaption: async (caption) => {
        expect(caption.caption).toBe("Wear gloves when you bottle the hot sauce.");
        expect(caption.altText).toContain("jar of red sauce");
      },
      onImage: async (image) => {
        images.push(image.bytes.byteLength);
        expect(image.contentType).toBe("image/png");
      },
    });
    expect(made).toEqual({ error: null, complete: true });
    expect(images).toHaveLength(1);
    expect(ok.requests.map((request) => new URL(request.url).pathname)).toEqual([
      "/api/v1/chat/completions",
      "/api/v1/images",
    ]);
    expect(ok.requests[1]?.body).toMatchObject({ model: "openai/gpt-image-2.6-sunburst" });
    expect(ok.inserted).toHaveLength(2);
    expect(ok.inserted[0]).toMatchObject({ model_id: "anthropic/claude-opus-5.5", cost_usd: 0.02, image_count: null });
    expect(ok.inserted[1]).toMatchObject({ model_id: "openai/gpt-image-2.6-sunburst", cost_usd: 0.04, image_count: 1 });
    expect(JSON.stringify(ok.inserted)).not.toContain(KEY);
    expect(JSON.stringify(ok.inserted[1]?.prompt)).not.toContain("iVBORw0KGgo");

    const blocked = ledger({
      spend: [
        { monthly_spend_cap_usd: "5.000000", spend_usd: "0" },
        { monthly_spend_cap_usd: "0.150000", spend_usd: "0.150000" },
      ],
      responses: [{ body: textBody }],
    });
    const kept: string[] = [];
    const partial = await makePost({
      brief: brief(),
      workspaceId,
      userId,
      generateImpl: (request) =>
        generate(request, { supabase: blocked.supabase, fetchImpl: blocked.fetchImpl, apiKey: KEY }),
      onCaption: async (caption) => {
        kept.push(caption.caption);
      },
      onImage: async () => {
        kept.push("image");
      },
    });
    expect(partial.error).toBe(POST_CAP_MESSAGE);
    expect(partial.complete).toBe(false);
    expect(kept).toEqual(["Wear gloves when you bottle the hot sauce."]);
    expect(blocked.requests).toHaveLength(1);
    expect(blocked.inserted).toHaveLength(1);
    expect(blocked.inserted[0]).toMatchObject({ cost_usd: 0.02 });

    const failed = ledger({
      spend: [{ monthly_spend_cap_usd: "5.000000", spend_usd: "0" }],
      responses: [{ body: textBody }, { status: 500, body: { error: { message: "OpenRouter exploded" } } }],
    });
    const afterFailure: string[] = [];
    const broken = await makePost({
      brief: brief(),
      workspaceId,
      userId,
      generateImpl: (request) =>
        generate(request, { supabase: failed.supabase, fetchImpl: failed.fetchImpl, apiKey: KEY }),
      onCaption: async () => {
        afterFailure.push("caption");
      },
      onImage: async () => {
        afterFailure.push("image");
      },
    });
    expect(broken.error).toBe(IMAGE_PROVIDER_MESSAGE);
    expect(broken.error).not.toMatch(/OpenRouter|claude|gpt-image|exploded/i);
    expect(afterFailure).toEqual(["caption"]);
    expect(failed.inserted).toHaveLength(1);
    expect(failed.inserted[0]).toMatchObject({ cost_usd: 0.02 });
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});

test("a rewrite that fails still redos the picture with one different-composition line", async () => {
  const direction = "close-up, warm evening light, no people";
  const stored = `A jar on a wooden table, ${direction}.`;
  const one = brief({ pictureDirection: direction, imagePrompt: stored });
  const previous = alignImagePrompt(stored, "4:5", { onImageText: "FOCUS", subject: "a glass jar of hot sauce" });
  const sent: GenerateRequest[] = [];
  const image = await redoImagePiece({
    brief: one,
    workspaceId,
    userId,
    variant: 1,
    match: { onImageText: "FOCUS", subject: "a glass jar of hot sauce" },
    pictureTakes: { lastPrompt: previous, priorPrompts: [] },
    generateImpl: async (request) => {
      sent.push(request);
      if (request.qualityTier === "draft") return reply("nope");
      return reply("Image ready.", [PNG]);
    },
    onImage: async () => undefined,
  });
  expect(image.complete).toBe(true);
  expect(sent.map((request) => request.qualityTier)).toEqual(["draft", "best"]);
  const prompt = sent[1]?.prompt ?? "";
  expect(prompt).toContain("use a noticeably different composition than before");
  expect(prompt).toContain(direction);
  expect(prompt).toContain("render exactly this and no other words: FOCUS");
  expect(prompt).toContain("a glass jar of hot sauce");
  expect(prompt.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(prompt.endsWith("Aspect ratio: 4:5")).toBe(true);
  expect(prompt).not.toBe(previous);
  expect(one.imagePrompt).toBe(stored);
});

test("the monthly cap blocks the cheap rewrite before any provider call", async () => {
  const spies = ["log", "info", "warn", "error", "debug"].map((method) =>
    vi.spyOn(console, method as "error").mockImplementation(() => undefined),
  );
  try {
    const capped = ledger({
      draft: true,
      spend: [{ monthly_spend_cap_usd: "0.000500", spend_usd: "0" }],
      responses: [{ body: textBody }, { body: imageBody }],
    });
    const stored: string[] = [];
    const image = await redoImagePiece({
      brief: brief(),
      workspaceId,
      userId,
      variant: 1,
      pictureTier: "best",
      generateImpl: (request) => generate(request, { supabase: capped.supabase, fetchImpl: capped.fetchImpl, apiKey: KEY }),
      onImage: async () => {
        stored.push("image");
      },
    });
    expect(image).toEqual({ error: POST_CAP_MESSAGE, complete: false });
    expect(stored).toEqual([]);
    expect(capped.requests).toHaveLength(0);
    expect(capped.inserted).toHaveLength(0);
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});

test("a redo blocked by the monthly cap logs nothing and keeps the other piece", async () => {
  const spies = ["log", "info", "warn", "error", "debug"].map((method) =>
    vi.spyOn(console, method as "error").mockImplementation(() => undefined),
  );
  try {
    const capped = ledger({
      draft: true,
      spend: [{ monthly_spend_cap_usd: "0.150000", spend_usd: "0.150000" }],
      responses: [{ body: imageBody }, { body: textBody }],
    });
    const stored: string[] = [];
    const image = await redoImagePiece({
      brief: brief(),
      workspaceId,
      userId,
      variant: 1,
      pictureTier: "best",
      generateImpl: (request) => generate(request, { supabase: capped.supabase, fetchImpl: capped.fetchImpl, apiKey: KEY }),
      onImage: async () => {
        stored.push("image");
      },
    });
    expect(image).toEqual({ error: POST_CAP_MESSAGE, complete: false });
    const caption = await redoCaptionPiece({
      brief: brief(),
      workspaceId,
      userId,
      variant: 1,
      handleId,
      generateImpl: (request) => generate(request, { supabase: capped.supabase, fetchImpl: capped.fetchImpl, apiKey: KEY }),
      onCaption: async () => {
        stored.push("caption");
      },
    });
    expect(caption).toEqual({ error: POST_CAP_MESSAGE, complete: false });
    expect(stored).toEqual([]);
    expect(capped.requests).toHaveLength(0);
    expect(capped.inserted).toHaveLength(0);
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});

test("a picture redo still uses the moderation fallback and does not ask for a caption", async () => {
  const spies = ["log", "info", "warn", "error", "debug"].map((method) =>
    vi.spyOn(console, method as "error").mockImplementation(() => undefined),
  );
  try {
    const moderated = ledger({
      spend: [{ monthly_spend_cap_usd: "5.000000", spend_usd: "0" }],
      responses: [
        {
          status: 403,
          body: { error: { code: 403, message: "Content policy violation" } },
        },
        { body: imageBody },
      ],
    });
    const stored: string[] = [];
    const image = await redoImagePiece({
      brief: brief(),
      workspaceId,
      userId,
      variant: 1,
      pictureTier: "best",
      generateImpl: (request) =>
        generate(request, { supabase: moderated.supabase, fetchImpl: moderated.fetchImpl, apiKey: KEY }),
      onImage: async () => {
        stored.push("image");
      },
    });
    expect(image.complete).toBe(true);
    expect(stored).toEqual(["image"]);
    expect(moderated.requests.map((request) => new URL(request.url).pathname)).toEqual(["/api/v1/images", "/api/v1/images"]);
    const first = moderated.requests[0]?.body as { model?: string; prompt?: string; aspect_ratio?: string };
    const second = moderated.requests[1]?.body as { model?: string; prompt?: string; aspect_ratio?: string };
    expect(first).toMatchObject({ model: "openai/gpt-image-2.6-sunburst", aspect_ratio: "4:5", quality: "high" });
    expect(first.prompt).toContain("Aspect ratio: 4:5");
    expect(second).toMatchObject({ model: "microsoft/mai-image-2.7", aspect_ratio: "3:4" });
    expect(second.prompt).toContain("Aspect ratio: 3:4");
    expect(second.prompt).not.toContain("4:5");
    expect(moderated.inserted).toHaveLength(1);
    expect(moderated.inserted[0]).toMatchObject({
      model_id: "microsoft/mai-image-2.7",
      fallback_from_model_id: "openai/gpt-image-2.6-sunburst",
      image_count: 1,
    });
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});

const photoId = "55555555-5555-4555-8555-555555555555";
const otherPhotoId = "66666666-6666-4666-8666-666666666666";
const inputId = "77777777-7777-4777-8777-777777777777";
const tinyPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function reference(patch: Partial<ReferenceImage> & { id?: string; fileName?: string } = {}): ReferenceImage {
  const fileName = patch.fileName ?? "headshot.png";
  return {
    id: patch.id ?? photoId,
    path: `${workspaceId}/${inputId}/${fileName}`,
    fileName,
    contentType: "image/png",
    use: patch.use ?? "inspiration",
    consent: patch.consent === true,
    base64: tinyPng,
  };
}

function withPhotos(items: ReferenceImage[]): CreativeBrief {
  const next = brief();
  next.inspiration = {
    note: "",
    items: items.map((item) => ({
      kind: "image" as const,
      label: item.fileName,
      id: item.id,
      path: item.path,
      contentType: item.contentType,
      use: item.use,
      consent: item.consent,
    })),
  };
  return next;
}

test("inspiration sends the photo without the likeness line, and keep likeness sends the line", async () => {
  const sent: GenerateRequest[] = [];
  await makePost({
    brief: withPhotos([reference({ use: "likeness", consent: true })]),
    workspaceId,
    userId,
    referenceImages: [reference({ use: "likeness", consent: true })],
    generateImpl: async (request) => {
      sent.push(request);
      if (request.assetType === "image") return reply("Image ready.", [PNG]);
      return reply(captionJson);
    },
    onCaption: async () => undefined,
    onImage: async (image) => {
      expect(image.referencePhotos).toEqual([
        expect.objectContaining({ fileName: "headshot.png", use: "likeness", consent: true }),
      ]);
      expect(JSON.stringify(image.referencePhotos)).not.toContain(tinyPng);
    },
  });
  const picture = sent.find((request) => request.assetType === "image");
  expect(picture?.imageInput).toBe("reference");
  expect(picture?.images).toEqual([{ mediaType: "image/png", base64: tinyPng }]);
  expect(picture?.prompt).toContain(LIKENESS_LINE);

  const looseSent: GenerateRequest[] = [];
  await makePost({
    brief: withPhotos([reference()]),
    workspaceId,
    userId,
    referenceImages: [reference()],
    generateImpl: async (request) => {
      looseSent.push(request);
      if (request.assetType === "image") return reply("Image ready.", [PNG]);
      return reply(captionJson);
    },
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  const loose = looseSent.find((request) => request.assetType === "image");
  expect(loose?.images).toHaveLength(1);
  expect(loose?.prompt).not.toContain(LIKENESS_LINE);
});

test("as-is never reaches the picture model, a second person is blocked, and likeness needs the OK", async () => {
  const sent: GenerateRequest[] = [];
  await makePost({
    brief: withPhotos([reference({ use: "exact" })]),
    workspaceId,
    userId,
    referenceImages: [reference({ use: "exact" })],
    generateImpl: async (request) => {
      sent.push(request);
      if (request.assetType === "image") return reply("Image ready.", [PNG]);
      return reply(captionJson);
    },
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  const picture = sent.find((request) => request.assetType === "image");
  expect(picture?.images).toBeUndefined();
  expect(picture?.imageInput).toBeUndefined();

  const calls: string[] = [];
  const blocked = async (photos: ReferenceImage[]) =>
    makePost({
      brief: withPhotos(photos),
      workspaceId,
      userId,
      referenceImages: photos,
      generateImpl: async () => {
        calls.push("called");
        return reply(captionJson);
      },
      onCaption: async () => undefined,
      onImage: async () => undefined,
    });
  expect((await blocked([reference({ use: "likeness", consent: false })])).error).toBe(CONSENT_MESSAGE);
  expect(
    (
      await blocked([
        reference({ use: "likeness", consent: true }),
        reference({ id: otherPhotoId, fileName: "friend.png", use: "likeness", consent: true }),
      ])
    ).error,
  ).toBe(SECOND_PERSON_MESSAGE);
  expect(calls).toEqual([]);
});

test("redo reuses the saved photos, and a refusal says so in plain words", async () => {
  const saved = reference({ use: "likeness", consent: true });
  const sent: GenerateRequest[] = [];
  const image = await redoImagePiece({
    brief: brief(),
    workspaceId,
    userId,
    variant: 1,
    referenceImages: [saved],
    generateImpl: async (request) => {
      sent.push(request);
      if (request.assetType === "image") return reply("Image ready.", [PNG]);
      throw new Error("rewrite failed");
    },
    onImage: async (made) => {
      expect(made.referencePhotos?.[0]).toMatchObject({ id: photoId, use: "likeness", consent: true });
    },
  });
  expect(image.complete).toBe(true);
  const picture = sent.find((request) => request.assetType === "image");
  expect(picture?.images).toEqual([{ mediaType: "image/png", base64: tinyPng }]);
  expect(picture?.prompt).toContain(LIKENESS_LINE);
  expect(picture?.imageInput).toBe("reference");

  const refused = await redoImagePiece({
    brief: brief(),
    workspaceId,
    userId,
    variant: 1,
    referenceImages: [saved],
    generateImpl: async (request) => {
      if (request.assetType === "image") throw new GatewayError("the model declined this prompt. No image was made.", 422);
      throw new Error("rewrite failed");
    },
    onImage: async () => undefined,
  });
  expect(refused.error).toBe(PHOTO_REFUSED_MESSAGE);
  expect(modelProblem(new CostCeilingError(PHOTO_OVER_CEILING_MESSAGE), "image", true)).toBe(PHOTO_OVER_CEILING_MESSAGE);
});

test("a photo post sends the shrunk JPEG to the vision model and does not call a picture model", async () => {
  const photoBrief = parseCreativeBrief({ ...brief(), pictureSource: "user_photo" });
  if (!photoBrief) throw new Error("fixture brief");
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
  const encoded = Buffer.from(jpeg).toString("base64");
  const sent: GenerateRequest[] = [];
  let pictureCalls = 0;
  let savedCaption = false;
  let savedImage = false;
  const made = await makePost({
    brief: photoBrief,
    workspaceId,
    userId,
    userPhoto: {
      bytes: jpeg,
      contentType: "image/jpeg",
      extension: "jpg",
      originalBucket: "post-photo-originals",
      originalPath: `${workspaceId}/${userId}/original.jpg`,
    },
    generateImpl: async (request) => {
      sent.push(request);
      if (request.assetType === "image") pictureCalls += 1;
      return reply(captionJson);
    },
    onCaption: async (caption) => {
      savedCaption = true;
      expect(caption.caption).toContain("gloves");
      expect(caption.altText).toContain("jar");
      expect(caption.calls.length).toBeGreaterThan(0);
    },
    onImage: async (image) => {
      savedImage = true;
      expect(image.source).toBe("user_photo");
      expect(image.bytes).toBe(jpeg);
      expect(image.calls).toEqual([]);
      expect(image.originalBucket).toBe("post-photo-originals");
    },
  });
  expect(made.complete).toBe(true);
  expect(savedCaption).toBe(true);
  expect(savedImage).toBe(true);
  expect(pictureCalls).toBe(0);
  const vision = sent.filter((request) => request.qualityTier === "standard");
  const alt = sent.filter((request) => request.prompt.startsWith("Look at the attached picture."));
  expect(vision).toHaveLength(1);
  expect(vision[0]?.assetType).toBe("text");
  expect(vision[0]?.images).toEqual([{ mediaType: "image/jpeg", base64: encoded }]);
  expect(vision[0]?.prompt).toContain("Look at the attached photo");
  expect(vision[0]?.prompt).not.toContain(encoded);
  expect(alt).toHaveLength(1);
  expect(alt[0]?.images?.[0]?.base64).toBe(encoded);
  expect(sent.some((request) => request.assetType === "image")).toBe(false);

  const missing = await makePost({
    brief: photoBrief,
    workspaceId,
    userId,
    generateImpl: async () => {
      throw new Error("a picture call was reserved");
    },
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  expect(missing.error).toBe(CHOOSE_PHOTO_MESSAGE);
  expect(missing.complete).toBe(false);

  const calls: string[] = [];
  const unreadable = await makePost({
    brief: photoBrief,
    workspaceId,
    userId,
    userPhoto: {
      bytes: Uint8Array.from([1, 2, 3, 4]),
      contentType: "image/jpeg",
      extension: "jpg",
      originalBucket: "post-photo-originals",
      originalPath: `${workspaceId}/${userId}/original.jpg`,
    },
    generateImpl: async () => {
      calls.push("called");
      return reply(captionJson);
    },
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  expect(unreadable.error).toBe(PHOTO_READ_MESSAGE);
  expect(calls).toEqual([]);
});

test("a failed photo caption is not saved, and an over-cap caption shows the monthly cap message", async () => {
  const photoBrief = parseCreativeBrief({ ...brief(), pictureSource: "user_photo" });
  if (!photoBrief) throw new Error("fixture brief");
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
  const userPhoto = {
    bytes: jpeg,
    contentType: "image/jpeg" as const,
    extension: "jpg" as const,
    originalBucket: "post-photo-originals" as const,
    originalPath: `${workspaceId}/${userId}/original.jpg`,
  };
  let saved = false;
  const failed = await makePost({
    brief: photoBrief,
    workspaceId,
    userId,
    userPhoto,
    generateImpl: async (request) => {
      expect(request.images?.[0]?.mediaType).toBe("image/jpeg");
      throw new GatewayError("The provider returned an error.", 502);
    },
    onCaption: async () => {
      saved = true;
    },
    onImage: async () => {
      saved = true;
    },
  });
  expect(failed.complete).toBe(false);
  expect(failed.error).toBe("The caption didn't come back. Try again in a moment.");
  expect(saved).toBe(false);

  const capped = await makePost({
    brief: photoBrief,
    workspaceId,
    userId,
    userPhoto,
    generateImpl: async () => {
      throw new SpendCapError("This call could cost up to $0.05 and $0.00 is left this month.");
    },
    onCaption: async () => {
      saved = true;
    },
    onImage: async () => {
      saved = true;
    },
  });
  expect(capped.error).toBe(POST_CAP_MESSAGE);
  expect(capped.complete).toBe(false);
  expect(saved).toBe(false);
});

test("redo caption and redo both on a photo post look at the photo and keep it", async () => {
  const photoBrief = parseCreativeBrief({ ...brief(), pictureSource: "user_photo" });
  if (!photoBrief) throw new Error("fixture brief");
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
  const encoded = Buffer.from(jpeg).toString("base64");
  const photo = { mediaType: "image/jpeg" as const, base64: encoded };
  const sent: GenerateRequest[] = [];
  const caption = await redoCaptionPiece({
    brief: photoBrief,
    workspaceId,
    userId,
    variant: 1,
    handleId,
    photo,
    generateImpl: async (request) => {
      sent.push(request);
      return reply(captionJson);
    },
    onCaption: async (made) => {
      expect(made.caption).toContain("gloves");
    },
  });
  expect(caption.complete).toBe(true);
  expect(sent.some((request) => request.assetType === "image")).toBe(false);
  expect(sent.find((request) => request.qualityTier === "standard")?.images).toEqual([photo]);

  const images: string[] = [];
  const both = await redoCaptionAndImage({
    brief: photoBrief,
    workspaceId,
    userId,
    variant: 1,
    handleId,
    priorMatch: null,
    photo,
    generateImpl: async (request) => {
      if (request.assetType === "image") images.push("image");
      return reply(captionJson);
    },
    onCaption: async () => undefined,
    onImage: async () => {
      images.push("saved-image");
    },
  });
  expect(both.captionSaved).toBe(true);
  expect(both.imageSaved).toBe(false);
  expect(images).toEqual([]);
});
