import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  BriefSchemaError,
  FALLBACK_TONE,
  PLAIN_STYLE,
  SUGGESTED_LOOK,
  SUGGESTED_POST_TYPE,
  addCustomTone,
  emptyAnswers,
  mergeBrief,
  parseCreativeBrief,
  parseImagePrompt,
  parseModelBrief,
  parseStoredAnswers,
  planMove,
  suggestAnswers,
  withToneDefaults,
  type BriefIdea,
  type ShapeAnswers,
} from "@/lib/brief-schema";

const idea: BriefIdea = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "The first taste test",
  hook: "12 peppers, 1 blender, 0 regrets.",
  why: "A reaction moment.",
  source: "From your note",
  remix: "",
};

const model = {
  tones: ["Calm"],
  postType: "Carousel",
  look: "Illustration",
  goal: "Share know-how",
  takeaway: "Model takeaway",
  mustInclude: "Habaneros from the garden.",
  callToAction: "Ask a question",
  timing: "this weekend",
  angle: "A homemade gift feels personal.",
  keyMessage: "Homemade hot sauce beats a store gift.",
  visualConcept: "A jar of red sauce on a wooden table.",
  imagePrompt: "A glass jar of red sauce on a wooden table, window light, no words on the picture.",
};

function answers(patch: Partial<ShapeAnswers> = {}): ShapeAnswers {
  return { ...emptyAnswers(), ...patch };
}

test("a fenced model reply parses, and a bad shape does not", () => {
  const parsed = parseModelBrief("Sure.\n```json\n" + JSON.stringify(model) + "\n```");
  expect(parsed.timing).toBe("this weekend");
  expect(parsed.postType).toBe("Carousel");
  expect(() => parseModelBrief("nope")).toThrow(BriefSchemaError);
  expect(() => parseModelBrief(JSON.stringify({ ...model, postType: "Short video" }))).toThrow(BriefSchemaError);
  expect(() => parseModelBrief(JSON.stringify({ ...model, goal: "Go viral" }))).toThrow(BriefSchemaError);
  expect(() => parseModelBrief(JSON.stringify({ ...model, tones: ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"] }))).toThrow(
    BriefSchemaError,
  );
  expect(() => parseModelBrief(JSON.stringify({ brief: model }))).not.toThrow();
  expect(() => parseModelBrief(JSON.stringify({ ...model, angle: "" }))).toThrow(BriefSchemaError);
  expect(() => parseModelBrief(JSON.stringify({ ...model, angle: "a".repeat(401) }))).toThrow(BriefSchemaError);
  expect(() => parseModelBrief(JSON.stringify({ ...model, imagePrompt: "a".repeat(1201) }))).toThrow(BriefSchemaError);
  expect(parseImagePrompt(JSON.stringify({ imagePrompt: "A jar on a table." }))).toBe("A jar on a table.");
  expect(() => parseImagePrompt("nope")).toThrow(BriefSchemaError);
  expect(() => parseImagePrompt(JSON.stringify({ imagePrompt: "" }))).toThrow(BriefSchemaError);
});

test("the person's choices win and blanks are filled", () => {
  const brief = mergeBrief({
    idea,
    inspiration: { note: "Made hot sauce.", items: [{ kind: "link", label: "seriouseats.com/hot-sauce" }] },
    handles: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "",
        wordsToAvoid: ["#blessed"],
      },
    ],
    answers: answers({
      tones: ["Funny"],
      tonesTouched: true,
      postType: "Single image",
      look: "Phone-camera style",
      goal: "Just for fun",
      takeaway: "Wear gloves.",
      variations: 2,
    }),
    model,
  });
  expect(brief.idea.hook).toBe(idea.hook);
  expect(brief.tones).toEqual(["Funny"]);
  expect(brief.postType).toBe("Single image");
  expect(brief.look).toBe("Phone-camera style");
  expect(brief.goal).toBe("Just for fun");
  expect(brief.takeaway).toBe("Wear gloves.");
  expect(brief.mustInclude).toBe("Habaneros from the garden.");
  expect(brief.callToAction).toBe("Ask a question");
  expect(brief.timing).toBe("this weekend");
  expect(brief.handles[0]?.learnedStyle).toBe(PLAIN_STYLE);
  expect(brief.variations).toBe(2);
  expect(brief.angle).toBe("A homemade gift feels personal.");
  expect(brief.pictureDirection).toBe("");
  expect(brief.imagePrompt).toBe(model.imagePrompt);
  expect(parseCreativeBrief(JSON.parse(JSON.stringify(brief)))).toMatchObject({ timing: "this weekend", postType: "Single image" });
});

test("an older brief without the direction fields still loads", () => {
  const brief = parseCreativeBrief({
    idea,
    inspiration: { note: "", items: [] },
    handles: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "Short and jokey.",
      },
    ],
    tones: ["Funny"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "",
    mustInclude: "",
    callToAction: "",
    timing: "",
    variations: 1,
  });
  expect(brief?.angle).toBe("");
  expect(brief?.keyMessage).toBe("");
  expect(brief?.visualConcept).toBe("");
  expect(brief?.pictureDirection).toBe("");
  expect(brief?.imagePrompt).toBe("");
  expect(brief?.imageAspectRatio).toBe("");
  expect(brief?.idea.hook).toBe(idea.hook);
  expect(brief?.handles[0]?.learnedStyle).toBe("Short and jokey.");
  expect(brief?.handles[0]?.wordsToAvoid).toEqual([]);
});

test("a picture direction is kept up to 500 characters and collapsed to one line", () => {
  const base = {
    idea,
    inspiration: { note: "", items: [] },
    handles: [],
    variations: 1,
  };
  const kept = "c".repeat(500);
  expect(parseCreativeBrief({ ...base, pictureDirection: kept })?.pictureDirection).toBe(kept);
  expect(parseCreativeBrief({ ...base, pictureDirection: ` ${kept} ` })?.pictureDirection).toBe(kept);
  expect(parseCreativeBrief({ ...base, pictureDirection: "c".repeat(501) })?.pictureDirection).toBe(kept);
  expect(parseCreativeBrief({ ...base, pictureDirection: "close-up,\n warm   evening light" })?.pictureDirection).toBe(
    "close-up, warm evening light",
  );
  const carried = mergeBrief({
    idea,
    inspiration: { note: "", items: [] },
    handles: [],
    answers: answers(),
    model,
    pictureDirection: "  no people, leave the top third empty  ",
  });
  expect(carried.pictureDirection).toBe("no people, leave the top third empty");
});

test("an untouched tone list can come from the model", () => {
  const brief = mergeBrief({
    idea,
    inspiration: { note: "", items: [] },
    handles: [],
    answers: answers(),
    model,
  });
  expect(brief.tones).toEqual(["Calm"]);
  expect(brief.postType).toBe("Carousel");
});

test("suggest for me follows the handle defaults, then the fixed suggestions", () => {
  const handles = [
    { id: "h1", defaultTones: ["Funny"] },
    { id: "h2", defaultTones: ["Irreverent"] },
    { id: "h3", defaultTones: [] },
  ];
  const picked = suggestAnswers("handles", emptyAnswers(), handles);
  expect(picked.handleIds).toEqual(["h1", "h2"]);
  const toned = suggestAnswers("tone", picked, handles);
  expect(toned.tones).toEqual(["Funny", "Irreverent"]);
  expect(suggestAnswers("tone", emptyAnswers(), []).tones).toEqual([FALLBACK_TONE]);
  expect(suggestAnswers("type", emptyAnswers(), handles).postType).toBe(SUGGESTED_POST_TYPE);
  expect(suggestAnswers("look", emptyAnswers(), handles).look).toBe(SUGGESTED_LOOK);
  expect(suggestAnswers("details", emptyAnswers(), handles).goal).toBe("");
});

test("moving on preselects a handle's default tone, and the last step compiles", () => {
  const handles = [{ id: "h1", defaultTones: ["Heartfelt"] }];
  const next = planMove("handles", answers({ handleIds: ["h1"] }), "next", handles);
  expect(next.step).toBe("tone");
  expect(next.answers.tones).toEqual(["Heartfelt"]);
  expect(next.notice).toBe("");
  const skipped = withToneDefaults(answers({ handleIds: ["h1"], tonesTouched: true, tones: [] }), handles);
  expect(skipped.tones).toEqual([]);
  expect(planMove("details", emptyAnswers(), "next", handles).destination).toBe("compile");
  expect(planMove("handles", emptyAnswers(), "back", handles).destination).toBe("ideas");
  expect(planMove("tone", emptyAnswers(), "suggest", handles).notice).toContain("Suggested");
  expect(addCustomTone(emptyAnswers(), "dry").answers.tones).toEqual(["dry"]);
  expect(addCustomTone(emptyAnswers(), "x".repeat(41)).error).toContain("40");
});

test("stored answers ignore a photo path from another post", () => {
  const scope = {
    workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    postInputId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  };
  const kept = parseStoredAnswers(
    {
      variations: 9,
      postType: "Short video",
      ownPhoto: {
        path: `${scope.workspaceId}/${scope.postInputId}/own-photo.png`,
        fileName: "kitchen.png",
        contentType: "image/png",
      },
    },
    scope,
  );
  expect(kept.variations).toBe(1);
  expect(kept.postType).toBe("");
  expect(kept.ownPhoto?.fileName).toBe("kitchen.png");
  const foreign = parseStoredAnswers(
    {
      ownPhoto: {
        path: "cccccccc-cccc-4ccc-8ccc-cccccccccccc/dddddddd-dddd-4ddd-8ddd-dddddddddddd/own-photo.png",
        fileName: "other.png",
        contentType: "image/png",
      },
    },
    scope,
  );
  expect(foreign.ownPhoto).toBeNull();
});

test("the brief migration is idempotent and keeps workspaces apart", () => {
  const sql = readFileSync(join(import.meta.dirname, "../../supabase/migrations/20261205203000_post_briefs.sql"), "utf8");
  expect(sql).toContain("create table if not exists public.post_briefs");
  expect(sql).toContain("create table if not exists public.post_brief_versions");
  expect(sql).toContain("private.is_workspace_member(workspace_id)");
  expect(sql).toContain("drop policy if exists");
  expect(sql).not.toMatch(/delete\s+from/i);
  const actions = readFileSync(join(import.meta.dirname, "../app/shape/actions.ts"), "utf8");
  expect(actions).toContain('MAD_ACORNS_SHAPE_FIXTURE !== "1"');
  expect(actions).toContain('NODE_ENV === "production"');
});
