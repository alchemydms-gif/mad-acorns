import { expect, test } from "vitest";
import {
  answersFromBrief,
  ceilingHeading,
  costSentence,
  editBrief,
  estimatePostCost,
  overMonthlyBudget,
  readBriefEdit,
  sameBrief,
  typicalLine,
  typicalPerVersionUsd,
  type BriefEdit,
  type BriefHandleChoice,
  type LoggedCall,
} from "@/lib/brief-edit";
import {
  ANGLE_LONG_MESSAGE,
  CTA_LONG_MESSAGE,
  GOAL_MESSAGE,
  HANDLE_MESSAGE,
  HOOK_LONG_MESSAGE,
  HOOK_REQUIRED_MESSAGE,
  KEY_MESSAGE_LONG_MESSAGE,
  LATER_TYPE_MESSAGE,
  PICTURE_DIRECTION_LONG_MESSAGE,
  PICTURE_SHAPE_MESSAGE,
  POST_TYPE_MESSAGE,
  TEXT_LONG_MESSAGE,
  TONE_LONG_MESSAGE,
  TONES_LONG_MESSAGE,
  VISUAL_LONG_MESSAGE,
} from "@/lib/brief-view";
import { PLAIN_STYLE, emptyAnswers, parseCreativeBrief, type CreativeBrief } from "@/lib/brief-schema";
import { SECOND_PERSON_MESSAGE } from "@/lib/reference-photos";

const handleId = "22222222-2222-4222-8222-222222222222";
const otherId = "33333333-3333-4333-8333-333333333333";

const handles: BriefHandleChoice[] = [
  {
    id: handleId,
    name: "@dave.grows",
    platform: "Instagram",
    learnedStyle: "Short and jokey.",
    wordsToAvoid: ["#blessed"],
  },
  {
    id: otherId,
    name: "@dave.grows",
    platform: "Threads",
    learnedStyle: "",
    wordsToAvoid: [],
  },
];

function saved(): CreativeBrief {
  const brief = parseCreativeBrief({
    idea: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Homemade gift",
      hook: "This year everyone's getting hot sauce.",
      why: "Homemade gifts are timely.",
      source: "From the season",
      remix: "",
    },
    inspiration: { note: "Made hot sauce.", items: [{ kind: "image", label: "kitchen.png" }] },
    handles: [
      {
        id: handleId,
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "Short and jokey.",
        wordsToAvoid: ["#blessed"],
      },
    ],
    tones: ["Funny"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "Just for fun",
    takeaway: "Wear gloves.",
    mustInclude: "Habaneros from the garden.",
    callToAction: "Ask a question",
    timing: "this weekend",
    angle: "A homemade gift feels personal.",
    keyMessage: "Homemade hot sauce beats a store gift.",
    visualConcept: "A jar of red sauce on a wooden table.",
    imagePrompt: "A glass jar of red sauce. Aspect ratio: Instagram 4:5",
    ownPhoto: {
      fileName: "kitchen.png",
      path: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/own-photo.png",
    },
    variations: 2,
  });
  if (!brief) throw new Error("fixture brief");
  return brief;
}

function edit(patch: Partial<BriefEdit> = {}): BriefEdit {
  const brief = saved();
  return {
    hook: brief.idea.hook,
    tones: brief.tones,
    goal: brief.goal,
    takeaway: brief.takeaway,
    handleIds: brief.handles.map((handle) => handle.id),
    postType: brief.postType,
    look: brief.look,
    mustInclude: brief.mustInclude,
    callToAction: brief.callToAction,
    angle: brief.angle,
    keyMessage: brief.keyMessage,
    visualConcept: brief.visualConcept,
    pictureDirection: brief.pictureDirection,
    ...patch,
  };
}

test("the estimate is one caption per handle plus one image, times the versions", () => {
  const one = estimatePostCost({ captionUsd: 0.1824, imageUsd: 0.15 }, 1, 1);
  const twoVersions = estimatePostCost({ captionUsd: 0.1824, imageUsd: 0.15 }, 2, 1);
  const twoHandles = estimatePostCost({ captionUsd: 0.1824, imageUsd: 0.15 }, 1, 2);
  expect(one).toEqual({ perVersionUsd: 0.3324, totalUsd: 0.3324 });
  expect(twoVersions).toEqual({ perVersionUsd: 0.3324, totalUsd: 0.6648 });
  expect(twoHandles).toEqual({ perVersionUsd: 0.5148, totalUsd: 0.5148 });
  expect(costSentence(2, 1)).toBe("2 versions × (1 handle × caption + 1 image).");
  expect(costSentence(1, 2)).toBe("1 version × (2 handles × caption + 1 image).");
  expect(estimatePostCost({ captionUsd: Number.NaN, imageUsd: 0.15 }, 1, 1)).toBeNull();
  expect(estimatePostCost({ captionUsd: 0.1824, imageUsd: 0.15 }, 1, 1.5)).toBeNull();
  expect(ceilingHeading({ perVersionUsd: 0.3324, totalUsd: 0.3324 })).toBe("Up to $0.33 per version");
  expect(ceilingHeading({ perVersionUsd: 0.5148, totalUsd: 0.5148 })).toBe("Up to $0.51 per version");
  expect(ceilingHeading({ perVersionUsd: 0.3324, totalUsd: 0.6648 })).toBe("Up to $0.66");
  expect(overMonthlyBudget(0.3324, 0, 0)).toBe(true);
  expect(overMonthlyBudget(0.3324, 20, 4.2)).toBe(false);
  expect(overMonthlyBudget(0.66, 0.66, 0)).toBe(false);
});

function calls(text: number[], images: number[], refusedText = 0): LoggedCall[] {
  return [
    ...text.map((costUsd) => ({ costUsd, imageCount: null })),
    ...images.map((costUsd) => ({ costUsd, imageCount: 1 })),
    ...Array.from({ length: refusedText }, () => ({ costUsd: 9, imageCount: null, refused: true })),
  ];
}

test("a typical version is the average text cost times the handles, plus the average image cost", () => {
  const sample = calls([0.01, 0.02, 0.03], [0.04, 0.05, 0.06]);
  expect(typicalPerVersionUsd(sample, 1)).toBe(0.07);
  expect(typicalPerVersionUsd(sample, 2)).toBe(0.09);
  expect(typicalPerVersionUsd(calls([0.01, 0.02, 0.03], [0.04, 0.05, 0.06], 1), 1)).toBe(0.07);
  expect(
    typicalPerVersionUsd(
      [
        ...[0.02, 0.02, 0.02].map((costUsd) => ({ costUsd, imageCount: null })),
        ...[0.05, 0.05, 0.05].map((costUsd) => ({ costUsd, imageCount: 0 })),
      ],
      1,
    ),
  ).toBe(0.07);
  expect(typicalLine(0.07)).toBe("Typically about $0.07 per version");
  expect(typicalPerVersionUsd(calls([0.01, 0.02], [0.04, 0.05, 0.06]), 1)).toBeNull();
  expect(typicalPerVersionUsd(calls([0.01, 0.02, 0.03], [0.04, 0.05]), 2)).toBeNull();
  expect(typicalPerVersionUsd(calls([0.01, 0.02], [0.04], 1), 1)).toBeNull();
  expect(typicalPerVersionUsd(calls([0, 0, 0], [0.03, 0.03, 0.03]), 1)).toBe(0.03);
  expect(typicalPerVersionUsd([], 1)).toBeNull();
  expect(typicalPerVersionUsd(sample, 21)).toBeNull();
});

test("an edit keeps the fields the screen does not change", () => {
  const current = saved();
  const changed = editBrief(current, edit({ hook: "Wear gloves. Trust me.", tones: ["Calm", "dry"] }), handles);
  expect("brief" in changed).toBe(true);
  if (!("brief" in changed)) return;
  expect(changed.brief.idea.hook).toBe("Wear gloves. Trust me.");
  expect(changed.brief.idea.title).toBe("Homemade gift");
  expect(changed.brief.tones).toEqual(["Calm", "dry"]);
  expect(changed.brief.timing).toBe("this weekend");
  expect(changed.brief.variations).toBe(2);
  expect(changed.brief.ownPhoto?.fileName).toBe("kitchen.png");
  expect(changed.brief.inspiration.items[0]?.label).toBe("kitchen.png");
  expect(changed.brief.handles[0]?.wordsToAvoid).toEqual(["#blessed"]);
  expect(changed.brief.angle).toBe(current.angle);
  expect(changed.brief.imagePrompt).toBe(current.imagePrompt);
  expect(sameBrief(current, changed.brief)).toBe(false);
  const again = editBrief(changed.brief, edit({ hook: "Wear gloves. Trust me.", tones: ["Calm", "dry"] }), handles);
  expect("brief" in again && sameBrief(changed.brief, again.brief)).toBe(true);
});

test("handles, goal, and call to action can change, and learned style comes from the handle", () => {
  const changed = editBrief(
    saved(),
    edit({ handleIds: [otherId], goal: "", callToAction: "Come to the stand", postType: "Text post", look: "Illustration" }),
    handles,
  );
  expect("brief" in changed).toBe(true);
  if (!("brief" in changed)) return;
  expect(changed.brief.handles).toEqual([
    {
      id: otherId,
      name: "@dave.grows",
      platform: "Threads",
      learnedStyle: PLAIN_STYLE,
      wordsToAvoid: [],
    },
  ]);
  expect(changed.brief.goal).toBe("");
  expect(changed.brief.callToAction).toBe("Come to the stand");
  expect(changed.brief.postType).toBe("Text post");
  expect(changed.brief.imagePrompt).toBe(saved().imagePrompt);
  const directed = editBrief(saved(), edit({ angle: "People like a gift they can taste.", visualConcept: "" }), handles);
  expect("brief" in directed && directed.brief.angle).toBe("People like a gift they can taste.");
  expect("brief" in directed && directed.brief.visualConcept).toBe("");
  expect("brief" in directed && directed.brief.keyMessage).toBe(saved().keyMessage);
});

test("a bad edit is rejected and does not change the brief", () => {
  const current = saved();
  expect(editBrief(current, edit({ hook: "   " }), handles)).toEqual({ error: HOOK_REQUIRED_MESSAGE });
  expect(editBrief(current, edit({ hook: "a".repeat(281) }), handles)).toEqual({ error: HOOK_LONG_MESSAGE });
  expect(editBrief(current, edit({ postType: "Short video" }), handles)).toEqual({ error: LATER_TYPE_MESSAGE });
  expect(editBrief(current, edit({ postType: "Poster" }), handles)).toEqual({ error: POST_TYPE_MESSAGE });
  expect(editBrief(current, edit({ goal: "Go viral" }), handles)).toEqual({ error: GOAL_MESSAGE });
  expect(editBrief(current, edit({ takeaway: "a".repeat(281) }), handles)).toEqual({ error: TEXT_LONG_MESSAGE });
  expect(editBrief(current, edit({ callToAction: "a".repeat(81) }), handles)).toEqual({ error: CTA_LONG_MESSAGE });
  expect(editBrief(current, edit({ angle: "a".repeat(401) }), handles)).toEqual({ error: ANGLE_LONG_MESSAGE });
  expect(editBrief(current, edit({ keyMessage: "a".repeat(221) }), handles)).toEqual({ error: KEY_MESSAGE_LONG_MESSAGE });
  expect(editBrief(current, edit({ visualConcept: "a".repeat(281) }), handles)).toEqual({ error: VISUAL_LONG_MESSAGE });
  expect(editBrief(current, edit({ pictureDirection: "a".repeat(501) }), handles)).toEqual({
    error: PICTURE_DIRECTION_LONG_MESSAGE,
  });
  const directed = editBrief(current, edit({ pictureDirection: "close-up, warm evening light, no people" }), handles);
  expect("brief" in directed && directed.brief.pictureDirection).toBe("close-up, warm evening light, no people");
  const exact = editBrief(current, edit({ pictureDirection: "a".repeat(500) }), handles);
  expect("brief" in exact && exact.brief.pictureDirection).toHaveLength(500);
  const omitted = edit({ hook: "Wear gloves. Trust me." });
  delete omitted.pictureDirection;
  const keptDirection = editBrief("brief" in directed ? directed.brief : current, omitted, handles);
  expect("brief" in keptDirection && keptDirection.brief.pictureDirection).toBe("close-up, warm evening light, no people");
  expect(readBriefEdit(omitted)?.pictureDirection).toBeUndefined();
  expect(readBriefEdit({ ...edit(), pictureDirection: 4 })).toBeNull();
  expect(editBrief(current, edit({ tones: ["a".repeat(41)] }), handles)).toEqual({ error: TONE_LONG_MESSAGE });
  expect(editBrief(current, edit({ tones: ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"] }), handles)).toEqual({
    error: TONES_LONG_MESSAGE,
  });
  expect(editBrief(current, edit({ handleIds: ["not-a-handle"] }), handles)).toEqual({ error: HANDLE_MESSAGE });
  expect(editBrief(current, edit({ imageAspectRatio: "21:9" }), handles)).toEqual({ error: PICTURE_SHAPE_MESSAGE });
  const shaped = editBrief(current, edit({ imageAspectRatio: "16:9" }), handles);
  expect("brief" in shaped && shaped.brief.imageAspectRatio).toBe("16:9");
  const kept = editBrief(current, edit({ hook: "Wear gloves. Trust me." }), handles);
  expect("brief" in kept && kept.brief.imageAspectRatio).toBe("");
  const cleared = editBrief(
    "brief" in shaped ? shaped.brief : current,
    edit({ imageAspectRatio: "" }),
    handles,
  );
  expect("brief" in cleared && cleared.brief.imageAspectRatio).toBe("");
  expect(readBriefEdit(null)).toBeNull();
  expect(readBriefEdit({ ...edit(), tones: [1] })).toBeNull();
  expect(readBriefEdit({ ...edit(), angle: undefined })).toBeNull();
});

test("saving copies the edited choices back onto the shaping answers", () => {
  const current = saved();
  const changed = editBrief(current, edit({ takeaway: "Bring a friend.", tones: [] }), handles);
  if (!("brief" in changed)) throw new Error("expected a brief");
  const answers = answersFromBrief(
    { ...emptyAnswers(), variations: 2, timing: "this weekend", tonesTouched: false, ownPhoto: null },
    changed.brief,
  );
  expect(answers.tones).toEqual([]);
  expect(answers.tonesTouched).toBe(true);
  expect(answers.takeaway).toBe("Bring a friend.");
  expect(answers.variations).toBe(2);
  expect(answers.timing).toBe("this weekend");
  expect(answers.postTypeSuggested).toBe(false);
});

test("a second keep-likeness photo is refused and the OK box is stored with the choice", () => {
  const current = saved();
  const first = "55555555-5555-4555-8555-555555555555";
  const second = "66666666-6666-4666-8666-666666666666";
  const path = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/headshot.png";
  current.inspiration.items = [
    { kind: "image", label: "headshot.png", id: first, path, contentType: "image/png", use: "inspiration" },
    { kind: "image", label: "friend.png", id: second, path: path.replace("headshot", "friend"), contentType: "image/png", use: "inspiration" },
  ];
  const blocked = editBrief(
    current,
    edit({
      photoUses: [
        { id: first, use: "likeness", consent: true },
        { id: second, use: "likeness", consent: true },
      ],
    }),
    handles,
  );
  expect(blocked).toEqual({ error: SECOND_PERSON_MESSAGE });
  const savedChoice = editBrief(current, edit({ photoUses: [{ id: first, use: "likeness", consent: true }] }), handles);
  if (!("brief" in savedChoice)) throw new Error("expected a brief");
  expect(savedChoice.brief.inspiration.items[0]).toMatchObject({ use: "likeness", consent: true });
  expect(savedChoice.brief.inspiration.items[1]).toMatchObject({ use: "inspiration" });
});
