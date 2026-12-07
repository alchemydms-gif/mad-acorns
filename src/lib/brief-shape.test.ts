import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import { CostCeilingError, GatewayError, SpendCapError } from "@/lib/ai/gateway";
import { BriefSchemaError, emptyAnswers, parseCreativeBrief, type CreativeBrief, type ShapeAnswers } from "@/lib/brief-schema";
import {
  BAD_REPLY_MESSAGE,
  CAP_MESSAGE,
  IMAGE_BAD_REPLY_MESSAGE,
  IMAGE_CAP_OFF_MESSAGE,
  IMAGE_MODERATION_MESSAGE,
  IMAGE_PROVIDER_MESSAGE,
  IMAGE_TOO_BIG_MESSAGE,
  MODERATION_MESSAGE,
  PROVIDER_MESSAGE,
  SAVE_MESSAGE,
} from "@/lib/brief-view";
import {
  BriefFlowError,
  briefErrorMessage,
  buildBriefRequest,
  fillBrief,
  imageRewriteError,
  loadTypicalPerVersion,
  persistEditedBrief,
  type BriefFacts,
} from "@/lib/brief-shape";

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
  angle: "A homemade gift feels personal.",
  keyMessage: "Homemade hot sauce beats a store gift.",
  visualConcept: "A jar of red sauce on a wooden table.",
  imagePrompt: "A glass jar of red sauce on a wooden table, window light, no words on the picture.",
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
  expect(request.prompt).toContain("visualConcept");
  expect(request.prompt).toContain("imagePrompt");
  expect(request.prompt).not.toContain("Picture direction already chosen");
  expect(request.prompt).toContain("kitchen.png");
  expect(request.prompt.length).toBeLessThanOrEqual(6000);
  expect(request.prompt).not.toContain("iVBORw0KGgo");
  const retry = buildBriefRequest(facts, emptyAnswers(), true);
  expect(retry.prompt.startsWith("Your previous reply was not valid JSON")).toBe(true);
  expect(retry.qualityTier).toBe("best");
});

test("a carried picture direction is sent with the brief call and kept on the brief", async () => {
  const direction = "close-up, warm evening light, no people, leave the top third empty";
  const request = buildBriefRequest(facts, emptyAnswers(), false, `  ${direction}  `);
  expect(request.assetType).toBe("text");
  expect(request.qualityTier).toBe("best");
  expect(request.prompt).toContain(`Picture direction already chosen: ${direction}`);
  expect(request.prompt).toContain("wins over your own choices");
  expect(request.prompt).toContain("Do not mention aspect ratio.");
  expect(request.prompt.length).toBeLessThanOrEqual(6000);

  const brief = await fillBrief({
    facts,
    answers: emptyAnswers(),
    pictureDirection: `  ${direction}  `,
    generateImpl: async (sent) => {
      expect(sent.prompt).toContain(direction);
      expect(sent.qualityTier).toBe("best");
      return reply({
        ...valid,
        imagePrompt: `A close-up jar in warm evening light, no people, the top third empty. ${direction}`,
      });
    },
  });
  expect(brief.pictureDirection).toBe(direction);
  expect(brief.imagePrompt).toContain(direction);
  expect(brief.imagePrompt.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(brief.imagePrompt.endsWith("Aspect ratio: 4:5")).toBe(true);
  expect(brief.angle).toBe(valid.angle);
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
  expect(brief.angle).toBe(valid.angle);
  expect(brief.imagePrompt).toContain("glass jar of red sauce");
  expect(brief.imagePrompt).toContain("Aspect ratio: 4:5");
  expect(brief.imagePrompt).not.toContain("Instagram 4:5");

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
  expect(imageRewriteError(new BriefSchemaError("imagePrompt"))).toMatchObject({ message: IMAGE_BAD_REPLY_MESSAGE });
  expect(imageRewriteError(new SpendCapError("This workspace's monthly cap is $0."))).toMatchObject({
    message: IMAGE_CAP_OFF_MESSAGE,
  });
  expect(imageRewriteError(new SpendCapError("This call could cost up to $0.15 and $0.00 is left this month."))).toBeInstanceOf(
    SpendCapError,
  );
  expect(imageRewriteError(new GatewayError("The model declined this prompt.", 422))).toMatchObject({
    message: IMAGE_MODERATION_MESSAGE,
  });
  expect(imageRewriteError(new GatewayError("provider down", 502))).toMatchObject({ message: IMAGE_PROVIDER_MESSAGE });
  expect(imageRewriteError(new CostCeilingError("too big"))).toMatchObject({ message: IMAGE_TOO_BIG_MESSAGE });
  expect(imageRewriteError(new GatewayError("The model declined this prompt.", 422)).message).not.toContain("declined this prompt");
});

test("an edit is inserted as the next version and the old row is not updated", async () => {
  const current = fixtureBrief();
  const next: CreativeBrief = { ...current, idea: { ...current.idea, hook: "Wear gloves. Trust me." }, tones: ["Calm"] };
  const state = { version: 1, hooks: [] as string[], inserted: [] as { version?: number; body?: CreativeBrief }[], updates: [] as { version?: number }[], versionWrites: 0, failInsert: false };
  await persistEditedBrief(memory(state), {
    working: {
      id: "44444444-4444-4444-8444-444444444444",
      workspaceId,
      postInputId: "55555555-5555-4555-8555-555555555555",
      postIdeaId: current.idea.id,
      step: "saved",
      version: 1,
      answers: emptyAnswers(),
      updatedAt: "2026-12-05T00:00:00.000Z",
    },
    previousHook: current.idea.hook,
    next,
  });
  expect(state.versionWrites).toBe(0);
  expect(state.hooks).toEqual(["Wear gloves. Trust me."]);
  expect(state.inserted).toHaveLength(1);
  expect(state.inserted[0]?.version).toBe(2);
  expect(state.inserted[0]?.body?.idea.hook).toBe("Wear gloves. Trust me.");
  expect(state.updates[0]?.version).toBe(2);
  expect(state.version).toBe(2);

  state.failInsert = true;
  state.hooks = [];
  await expect(
    persistEditedBrief(memory(state), {
      working: {
        id: "44444444-4444-4444-8444-444444444444",
        workspaceId,
        postInputId: "55555555-5555-4555-8555-555555555555",
        postIdeaId: current.idea.id,
        step: "saved",
        version: state.version,
        answers: emptyAnswers(),
        updatedAt: "2026-12-05T00:00:00.000Z",
      },
      previousHook: "Wear gloves. Trust me.",
      next: { ...next, idea: { ...next.idea, hook: "A newer hook." } },
    }),
  ).rejects.toThrow(SAVE_MESSAGE);
  expect(state.hooks).toEqual(["A newer hook.", "Wear gloves. Trust me."]);
  expect(state.inserted).toHaveLength(1);
});

function fixtureBrief(): CreativeBrief {
  const brief = parseCreativeBrief({
    idea: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Homemade gift",
      hook: "This year everyone's getting hot sauce.",
      why: "Timely.",
      source: "From the season",
      remix: "",
    },
    inspiration: { note: "", items: [] },
    handles: [],
    tones: ["Funny"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "",
    mustInclude: "",
    callToAction: "",
    timing: "",
    ownPhoto: null,
    variations: 1,
  });
  if (!brief) throw new Error("fixture brief");
  return brief;
}

function memory(state: {
  version: number;
  hooks: string[];
  inserted: { version?: number; body?: CreativeBrief }[];
  updates: { version?: number }[];
  versionWrites: number;
  failInsert: boolean;
}): SupabaseClient {
  return {
    from(table: string) {
      let op = "select";
      let payload: unknown;
      const builder = {
        select() {
          return builder;
        },
        insert(value: unknown) {
          op = "insert";
          payload = value;
          return builder;
        },
        update(value: unknown) {
          op = "update";
          payload = value;
          return builder;
        },
        eq() {
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        maybeSingle() {
          return Promise.resolve({ data: { version: state.version }, error: null });
        },
        single() {
          if (table === "post_brief_versions" && op === "insert") {
            if (state.failInsert) return Promise.resolve({ data: null, error: { message: "insert failed" } });
            const row = payload as { version: number; body: CreativeBrief };
            state.version = row.version;
            state.inserted.push(row);
            return Promise.resolve({ data: { id: "version" }, error: null });
          }
          return Promise.resolve({ data: null, error: { message: "unexpected" } });
        },
        then(onFulfilled: (value: { data: unknown; error: { message: string } | null }) => unknown) {
          return Promise.resolve().then(() => onFulfilled(finish()));
        },
      };
      function finish(): { data: unknown; error: { message: string } | null } {
        if (table === "post_brief_versions" && op === "update") {
          state.versionWrites += 1;
          return { data: null, error: { message: "A saved brief version cannot be changed" } };
        }
        if (table === "post_ideas" && op === "update") {
          state.hooks.push((payload as { hook: string }).hook);
          return { data: [{ id: "idea" }], error: null };
        }
        if (table === "post_briefs" && op === "update") {
          state.updates.push(payload as { version?: number });
          return { data: [{ id: "brief" }], error: null };
        }
        return { data: null, error: null };
      }
      return builder;
    },
  } as unknown as SupabaseClient;
}

test("the typical price reads this workspace's log and hides until both kinds have three calls", async () => {
  const seen: string[] = [];
  const rows = [
    { cost_usd: "0.010000", image_count: null, refused: false },
    { cost_usd: "0.020000", image_count: null, refused: false },
    { cost_usd: "0.030000", image_count: null, refused: false },
    { cost_usd: "0.040000", image_count: 1, refused: false },
    { cost_usd: "0.050000", image_count: 1, refused: false },
    { cost_usd: "0.060000", image_count: 1, refused: false },
  ];
  const client = {
    from(table: string) {
      seen.push(table);
      const builder = {
        select() {
          return builder;
        },
        eq(column: string, value: string) {
          seen.push(`${column}=${value}`);
          return builder;
        },
        gte(column: string) {
          seen.push(column);
          return builder;
        },
        order() {
          return builder;
        },
        limit(count: number) {
          seen.push(`limit:${count}`);
          return Promise.resolve({ data: rows, error: null });
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;
  await expect(loadTypicalPerVersion(client, workspaceId, 1, new Date("2026-12-05T00:00:00.000Z"))).resolves.toBe(0.07);
  await expect(loadTypicalPerVersion(client, workspaceId, 2, new Date("2026-12-05T00:00:00.000Z"))).resolves.toBe(0.09);
  expect(seen).toContain("generations");
  expect(seen).toContain(`workspace_id=${workspaceId}`);
  expect(seen).toContain("limit:200");

  const short = {
    from() {
      const builder = {
        select() {
          return builder;
        },
        eq() {
          return builder;
        },
        gte() {
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return Promise.resolve({ data: rows.slice(0, 4), error: null });
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;
  await expect(loadTypicalPerVersion(short, workspaceId, 1)).resolves.toBeNull();

  const failed = {
    from() {
      const builder = {
        select() {
          return builder;
        },
        eq() {
          return builder;
        },
        gte() {
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return Promise.resolve({ data: null, error: { message: "no" } });
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;
  await expect(loadTypicalPerVersion(failed, workspaceId, 1)).resolves.toBeNull();
});
