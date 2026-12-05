import { expect, test } from "vitest";
import { GatewayError, SpendCapError } from "@/lib/ai/gateway";
import { emptyAnswers, type ShapeAnswers } from "@/lib/brief-schema";
import {
  BAD_REPLY_MESSAGE,
  CAP_MESSAGE,
  MODERATION_MESSAGE,
  PROVIDER_MESSAGE,
} from "@/lib/brief-view";
import { BriefFlowError, briefErrorMessage, buildBriefRequest, fillBrief, type BriefFacts } from "@/lib/brief-shape";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const facts: BriefFacts = {
  workspaceId,
  userId,
  idea: {
    id: "11111111-1111-4111-8111-111111111111",
    title: "The first taste test",
    hook: "12 peppers, 1 blender, 0 regrets.",
    why: "A reaction moment.",
    source: "From your note",
    remix: "make it about my dad",
  },
  inspiration: { note: "Made hot sauce.", items: [{ kind: "image", label: "kitchen.png" }] },
  handles: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      name: "@dave.grows",
      platform: "Instagram",
      learnedStyle: "Short and jokey, a little self-deprecating.",
      wordsToAvoid: ["#blessed"],
      audience: "friends and gardeners",
    },
  ],
};

const valid = {
  tones: ["Calm"],
  postType: "Carousel",
  look: "Illustration",
  goal: "Share know-how",
  takeaway: "From the model",
  mustInclude: "Habaneros from the garden.",
  callToAction: "Ask a question",
  timing: "this weekend",
};

function reply(body: unknown) {
  return {
    generationId: "test",
    modelId: "fixture/brief",
    reply: typeof body === "string" ? body : JSON.stringify(body),
    inputTokens: 1,
    outputTokens: 1,
    imageCount: null,
    costUsd: 0,
  };
}

test("the brief uses the top text tier and the handle's learned style", () => {
  const chosen: ShapeAnswers = { ...emptyAnswers(), postType: "Single image", tonesTouched: true, tones: ["Funny"] };
  const request = buildBriefRequest(facts, chosen, false);
  expect(request.assetType).toBe("text");
  expect(request.qualityTier).toBe("best");
  expect(request.images).toBeUndefined();
  expect(request.prompt).toContain("Short and jokey");
  expect(request.prompt).toContain("Words to avoid: #blessed");
  expect(request.prompt).toContain("Who it's for: friends and gardeners");
  expect(request.prompt).toContain("12 peppers, 1 blender, 0 regrets.");
  expect(request.prompt).toContain("Post type already chosen: Single image");
  expect(request.prompt).toContain("kitchen.png");
  expect(request.prompt.length).toBeLessThanOrEqual(6000);
  expect(request.prompt).not.toContain("iVBORw0KGgo");
  const retry = buildBriefRequest(facts, emptyAnswers(), true);
  expect(retry.prompt.startsWith("Your previous reply was not valid JSON")).toBe(true);
  expect(retry.qualityTier).toBe("best");
});

test("a bad brief is tried once, then a friendly error, and a cap is not tried again", async () => {
  let calls = 0;
  const brief = await fillBrief({
    facts,
    answers: { ...emptyAnswers(), tonesTouched: true, tones: ["Funny"] },
    generateImpl: async () => {
      calls += 1;
      return reply(calls === 1 ? "nope" : valid);
    },
  });
  expect(calls).toBe(2);
  expect(brief.tones).toEqual(["Funny"]);
  expect(brief.timing).toBe("this weekend");
  expect(brief.postType).toBe(valid.postType);

  calls = 0;
  await expect(
    fillBrief({
      facts,
      answers: emptyAnswers(),
      generateImpl: async () => {
        calls += 1;
        return reply("still nope");
      },
    }),
  ).rejects.toThrow(BAD_REPLY_MESSAGE);
  expect(calls).toBe(2);

  calls = 0;
  let caught: unknown;
  try {
    await fillBrief({
      facts,
      answers: emptyAnswers(),
      generateImpl: async () => {
        calls += 1;
        throw new SpendCapError("This call could cost up to $0.15 and $0.00 is left this month.");
      },
    });
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(SpendCapError);
  expect(calls).toBe(1);
  expect(briefErrorMessage(caught)).toBe(CAP_MESSAGE);
  expect(briefErrorMessage(new GatewayError("claude declined this prompt.", 422))).toBe(MODERATION_MESSAGE);
  expect(briefErrorMessage(new GatewayError("claude declined this prompt.", 422))).not.toContain("claude");
  expect(briefErrorMessage(new GatewayError("provider down", 502))).toBe(PROVIDER_MESSAGE);
  expect(briefErrorMessage(new BriefFlowError(BAD_REPLY_MESSAGE))).toBe(BAD_REPLY_MESSAGE);
});
