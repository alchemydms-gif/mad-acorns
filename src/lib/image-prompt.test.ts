import { expect, test } from "vitest";
import { GatewayError, SpendCapError, type GenerateRequest } from "@/lib/ai/gateway";
import { BriefSchemaError, parseCreativeBrief, type CreativeBrief } from "@/lib/brief-schema";
import {
  buildImagePromptRequest,
  imagePromptForSavedEdit,
  imagePromptNeedsRewrite,
  rewriteImagePrompt,
} from "@/lib/image-prompt";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function brief(patch: Partial<CreativeBrief> = {}): CreativeBrief {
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
    handles: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "Short and jokey.",
        wordsToAvoid: ["#blessed"],
      },
    ],
    tones: ["Funny"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "",
    mustInclude: "Habaneros from the garden.",
    callToAction: "Ask a question",
    timing: "",
    angle: "A homemade gift feels personal.",
    keyMessage: "Homemade hot sauce beats a store gift.",
    visualConcept: "A jar of red sauce on a wooden table.",
    imagePrompt: "A glass jar of red sauce on a wooden table. Aspect ratio: Instagram 4:5",
    variations: 1,
  });
  if (!parsed) throw new Error("fixture brief");
  return { ...parsed, ...patch };
}

function reply(body: unknown) {
  return {
    generationId: "test",
    modelId: "fixture/image-prompt",
    reply: typeof body === "string" ? body : JSON.stringify(body),
    inputTokens: 1,
    outputTokens: 1,
    imageCount: null,
    costUsd: 0,
  };
}

test("only the picture fields ask for a rewrite", () => {
  const current = brief();
  expect(imagePromptNeedsRewrite(current, brief({ visualConcept: "A labeled jar in a sunny kitchen." }))).toBe(true);
  expect(imagePromptNeedsRewrite(current, brief({ look: "Illustration" }))).toBe(true);
  expect(imagePromptNeedsRewrite(current, brief({ postType: "Carousel" }))).toBe(true);
  expect(imagePromptNeedsRewrite(current, brief({ keyMessage: "Bring a jar to the neighbor." }))).toBe(true);
  expect(imagePromptNeedsRewrite(current, brief({ pictureDirection: "close-up, warm evening light" }))).toBe(true);
  expect(imagePromptNeedsRewrite(current, brief({ pictureDirection: "" }))).toBe(false);
  expect(imagePromptNeedsRewrite(current, brief({ angle: "Neighbors like a taste." }))).toBe(false);
  expect(imagePromptNeedsRewrite(current, brief({ idea: { ...current.idea, hook: "Wear gloves." } }))).toBe(false);
  expect(imagePromptNeedsRewrite(current, brief({ tones: ["Calm"] }))).toBe(false);
  expect(imagePromptNeedsRewrite(current, brief({ goal: "Just for fun" }))).toBe(false);
  expect(imagePromptNeedsRewrite(current, brief({ takeaway: "Wear gloves." }))).toBe(false);
  expect(imagePromptNeedsRewrite(current, brief({ mustInclude: "The peppers are homegrown." }))).toBe(false);
  expect(imagePromptNeedsRewrite(current, brief({ callToAction: "Save this" }))).toBe(false);
  expect(imagePromptNeedsRewrite(current, brief({ handles: [{ ...current.handles[0], platform: "Pinterest" }] }))).toBe(false);
  expect(imagePromptNeedsRewrite(current, current)).toBe(false);
});

test("the rewrite uses the cheap text tier and does not name a model", () => {
  const request = buildImagePromptRequest({ brief: brief(), workspaceId, userId, retry: false });
  expect(request.assetType).toBe("text");
  expect(request.qualityTier).toBe("draft");
  expect(request.prompt).toContain("A jar of red sauce on a wooden table.");
  expect(request.prompt).toContain("Phone-camera style");
  expect(request.prompt).toContain("Single image");
  expect(request.prompt).toContain("Homemade hot sauce beats a store gift.");
  expect(request.prompt.toLowerCase()).not.toContain("claude");
  expect(request.prompt.toLowerCase()).not.toContain("haiku");
  expect(request.prompt.toLowerCase()).not.toContain("anthropic");
  expect(request.prompt.length).toBeLessThanOrEqual(4000);
  const retry = buildImagePromptRequest({ brief: brief(), workspaceId, userId, retry: true });
  expect(retry.prompt.startsWith("Your previous reply was not valid JSON")).toBe(true);
  expect(retry.qualityTier).toBe("draft");
});

test("a picture edit rewrites once, and other edits only refresh the aspect ratio", async () => {
  let calls = 0;
  const generateImpl = async () => {
    calls += 1;
    return reply({ imagePrompt: "A labeled jar on a sunny table, soft side light, no words on the image." });
  };
  const current = brief();
  const rewritten = await imagePromptForSavedEdit({
    before: current,
    after: brief({ visualConcept: "A labeled jar in a sunny kitchen." }),
    workspaceId,
    userId,
    generateImpl,
  });
  expect(calls).toBe(1);
  expect(rewritten).toContain("labeled jar");
  expect(rewritten).toContain("Aspect ratio: 4:5");
  expect(rewritten).not.toContain("Instagram");
  expect(rewritten).not.toContain("glass jar");

  calls = 0;
  const moved = await imagePromptForSavedEdit({
    before: current,
    after: brief({ handles: [{ ...current.handles[0], platform: "Pinterest" }] }),
    workspaceId,
    userId,
    generateImpl,
  });
  expect(calls).toBe(0);
  expect(moved).toBe("A glass jar of red sauce on a wooden table. Aspect ratio: 2:3");

  calls = 0;
  const angled = await imagePromptForSavedEdit({
    before: current,
    after: brief({ angle: "Neighbors like a taste." }),
    workspaceId,
    userId,
    generateImpl,
  });
  expect(calls).toBe(0);
  expect(angled).toBe("A glass jar of red sauce on a wooden table. Aspect ratio: 4:5");

  calls = 0;
  const shaped = await imagePromptForSavedEdit({
    before: current,
    after: brief({ imageAspectRatio: "16:9" }),
    workspaceId,
    userId,
    generateImpl,
  });
  expect(calls).toBe(0);
  expect(shaped).toBe("A glass jar of red sauce on a wooden table. Aspect ratio: 16:9");
  expect(imagePromptNeedsRewrite(current, brief({ imageAspectRatio: "16:9" }))).toBe(false);
});

test("editing the picture direction rewrites once on the cheap row, and a cap stops it", async () => {
  const direction = "close-up, warm evening light, no people, leave the top third empty";
  const current = brief();
  let calls = 0;
  let seen: GenerateRequest | undefined;
  const rewritten = await imagePromptForSavedEdit({
    before: current,
    after: brief({ pictureDirection: direction }),
    workspaceId,
    userId,
    generateImpl: async (request) => {
      calls += 1;
      seen = request;
      return reply({
        imagePrompt: `A close-up of a jar in warm evening light, no people, the top third empty, no words on the image. ${direction}`,
      });
    },
  });
  expect(calls).toBe(1);
  expect(seen?.assetType).toBe("text");
  expect(seen?.qualityTier).toBe("draft");
  expect(seen?.prompt).toContain(`Picture direction: ${direction}`);
  expect(seen?.prompt).toContain("wins over the look, the visual concept, the key message");
  expect(seen?.prompt).toContain("Do not mention aspect ratio. The app adds it.");
  expect(seen?.prompt.length).toBeLessThanOrEqual(4000);
  expect(rewritten).toContain(direction);
  expect(rewritten.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(rewritten.endsWith("Aspect ratio: 4:5")).toBe(true);
  expect(imagePromptNeedsRewrite(brief({ pictureDirection: direction }), brief({ pictureDirection: direction, angle: "Neighbors like a taste." }))).toBe(
    false,
  );

  calls = 0;
  await expect(
    imagePromptForSavedEdit({
      before: current,
      after: brief({ pictureDirection: direction }),
      workspaceId,
      userId,
      generateImpl: async () => {
        calls += 1;
        throw new SpendCapError("This call could cost up to $0.15 and $0.00 is left this month.");
      },
    }),
  ).rejects.toBeInstanceOf(SpendCapError);
  expect(calls).toBe(1);
});

test("a bad picture prompt is tried once, and a cap is not tried again", async () => {
  let calls = 0;
  const text = await rewriteImagePrompt({
    brief: brief(),
    workspaceId,
    userId,
    generateImpl: async () => {
      calls += 1;
      return reply(calls === 1 ? "nope" : { imagePrompt: "A jar on a table, noon light, no words on the image." });
    },
  });
  expect(calls).toBe(2);
  expect(text).toContain("jar on a table");

  calls = 0;
  await expect(
    rewriteImagePrompt({
      brief: brief(),
      workspaceId,
      userId,
      generateImpl: async () => {
        calls += 1;
        return reply("still nope");
      },
    }),
  ).rejects.toBeInstanceOf(BriefSchemaError);
  expect(calls).toBe(2);

  calls = 0;
  await expect(
    imagePromptForSavedEdit({
      before: brief(),
      after: brief({ look: "Illustration" }),
      workspaceId,
      userId,
      generateImpl: async () => {
        calls += 1;
        throw new SpendCapError("This call could cost up to $0.15 and $0.00 is left this month.");
      },
    }),
  ).rejects.toBeInstanceOf(SpendCapError);
  expect(calls).toBe(1);

  calls = 0;
  await expect(
    rewriteImagePrompt({
      brief: brief(),
      workspaceId,
      userId,
      generateImpl: async () => {
        calls += 1;
        throw new GatewayError("The model declined this prompt.", 422);
      },
    }),
  ).rejects.toBeInstanceOf(GatewayError);
  expect(calls).toBe(1);
});
