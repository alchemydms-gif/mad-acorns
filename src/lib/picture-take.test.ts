import { expect, test } from "vitest";
import { SpendCapError, type GenerateRequest } from "@/lib/ai/gateway";
import {
  DIFFERENT_COMPOSITION,
  buildPictureTakeRequest,
  cleanPictureBody,
  parsePictureTake,
  pictureTakePrompts,
  rewritePictureTake,
  withDifferentComposition,
  withPictureDirection,
} from "@/lib/picture-take";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const direction = "close-up, warm evening light, no people, leave the top third empty";
const current = `A jar on a wooden table, ${direction}. Text on the picture: render exactly this and no other words: FOCUS. Main subject: the picture's main subject must be a glass jar of hot sauce. Aspect ratio: 4:5`;

function reply(text: string) {
  return {
    generationId: "99999999-9999-4999-8999-999999999999",
    modelId: "fixture/take",
    reply: text,
    inputTokens: 1,
    outputTokens: 1,
    imageCount: null,
    costUsd: 0,
  };
}

test("the rewrite request uses the cheap text row and the prompts already sent", () => {
  const request = buildPictureTakeRequest({
    workspaceId,
    userId,
    currentPrompt: current,
    priorPrompts: ["An older wide shot of the jar.", "A second overhead take."],
    pictureDirection: direction,
    onImageText: "FOCUS",
    subject: "a glass jar of hot sauce",
  });
  expect(request).toMatchObject({ assetType: "text", qualityTier: "draft" });
  expect(request.prompt).toContain(current);
  expect(request.prompt).toContain("An older wide shot of the jar.");
  expect(request.prompt).toContain("A second overhead take.");
  expect(request.prompt).toContain(direction);
  expect(request.prompt).toContain("FOCUS");
  expect(request.prompt).toContain("a glass jar of hot sauce");
  expect(request.prompt).toContain("clearly different take");
  expect(request.prompt.toLowerCase()).not.toContain("claude");
  expect(request.prompt.toLowerCase()).not.toContain("haiku");
  expect(request.prompt.length).toBeLessThanOrEqual(4000);
});

test("a picture take parses fenced JSON, other keys, and plain text, and drops the aspect line", () => {
  const next = "A low side view of the same jar on a stone ledge, cool morning light, no words on the picture.";
  expect(parsePictureTake(JSON.stringify({ imagePrompt: `${next} Aspect ratio: 4:5` }))).toBe(next);
  expect(parsePictureTake("```json\n" + JSON.stringify({ image_prompt: next }) + "\n```")).toBe(next);
  expect(parsePictureTake(JSON.stringify({ prompt: next }))).toBe(next);
  expect(parsePictureTake(next)).toBe(next);
  expect(parsePictureTake("nope")).toBeNull();
  expect(parsePictureTake("{")).toBeNull();
  expect(parsePictureTake(JSON.stringify({ caption: "Wear gloves." }))).toBeNull();
  expect(cleanPictureBody(`Text on the picture: render exactly this and no other words: FOCUS. ${next}`)).toBe(next);
});

test("the fallback line sits before the one aspect line and does not repeat", () => {
  const aligned = "A jar on a wooden table, close-up. Aspect ratio: 4:5";
  const once = withDifferentComposition(aligned);
  expect(once).toBe(`A jar on a wooden table, close-up. ${DIFFERENT_COMPOSITION}. Aspect ratio: 4:5`);
  expect(once.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(withDifferentComposition(once, once)).toContain("Another take.");
  expect(withDifferentComposition(once, once).match(/Aspect ratio:/g)).toHaveLength(1);
  expect(withPictureDirection("A low side view of the same jar on a stone ledge.", direction)).toContain(direction);
  expect(withPictureDirection(`A low side view, ${direction}.`, direction).match(/close-up/g)).toHaveLength(1);
});

test("a refused or repeated rewrite falls back, and a new composition is kept", async () => {
  const sent: GenerateRequest[] = [];
  const refused = await rewritePictureTake({
    workspaceId,
    userId,
    currentPrompt: current,
    priorPrompts: [],
    pictureDirection: direction,
    onImageText: "FOCUS",
    subject: "a glass jar",
    generateImpl: async (request) => {
      sent.push(request);
      throw new SpendCapError("This call could cost up to $0.01 and $0.00 is left this month.");
    },
  });
  expect(refused).toBeNull();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.qualityTier).toBe("draft");

  const same = await rewritePictureTake({
    workspaceId,
    userId,
    currentPrompt: current,
    priorPrompts: [],
    pictureDirection: direction,
    onImageText: "",
    subject: "",
    generateImpl: async () => reply(JSON.stringify({ imagePrompt: current })),
  });
  expect(same).toBeNull();

  const next = "A low side view of the same jar on a stone ledge, cool morning light, no words on the picture.";
  const rewritten = await rewritePictureTake({
    workspaceId,
    userId,
    currentPrompt: current,
    priorPrompts: [],
    pictureDirection: direction,
    onImageText: "FOCUS",
    subject: "a glass jar",
    generateImpl: async () => reply(JSON.stringify({ imagePrompt: next })),
  });
  expect(rewritten).toContain("stone ledge");
  expect(rewritten).toContain(direction);
  expect(rewritten).not.toContain("Aspect ratio:");
});

test("prior takes are the earlier picture prompts for this piece, newest last", () => {
  const takes = pictureTakePrompts(
    [{ prompt: "First sent prompt." }],
    [
      { id: "b", createdAt: "2026-12-07T02:00:00.000Z", calls: [{ prompt: "Second sent prompt." }] },
      { id: "a", createdAt: "2026-12-07T01:00:00.000Z", calls: [{ prompt: "Middle sent prompt." }] },
    ],
  );
  expect(takes.lastPrompt).toBe("Second sent prompt.");
  expect(takes.priorPrompts).toEqual(["First sent prompt.", "Middle sent prompt."]);
});
