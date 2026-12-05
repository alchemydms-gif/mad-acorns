import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  POST_TYPES,
  briefHandleFromProfile,
  emptyAnswers,
  mergeBrief,
  parseCreativeBrief,
  type CreativeBrief,
} from "@/lib/brief-schema";
import { PLATFORMS } from "@/lib/handles";
import { SUMMARY_MAX } from "@/lib/style-source";
import {
  FALLBACK_ASPECT_RATIO,
  PLATFORM_ASPECT_RATIOS,
  PLATFORM_CAPTION_NORMS,
  aspectRatio,
  composeImagePrompt,
} from "@/lib/platform-norms";
import { compileCaptionPrompt, keptPostExamples } from "@/lib/prompt-compiler";

const RATIOS = ["1:1", "4:5", "9:16", "16:9", "2:3"];

function brief(patch: { platform?: string; angle?: string; keyMessage?: string; mustInclude?: string } = {}): CreativeBrief {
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
    handles: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "@dave.grows",
        platform: patch.platform ?? "Instagram",
        learnedStyle: "Short and jokey.",
        wordsToAvoid: ["#blessed"],
      },
    ],
    tones: ["Funny", "Warm"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "Wear gloves.",
    mustInclude: patch.mustInclude ?? "Habaneros from the garden.",
    callToAction: "Ask a question",
    timing: "",
    angle: patch.angle ?? "A homemade gift feels personal.",
    keyMessage: patch.keyMessage ?? "Homemade hot sauce beats a store gift.",
    visualConcept: "A jar of red sauce on a wooden table.",
    imagePrompt: "A glass jar of red sauce on a wooden table.",
    variations: 1,
  });
  if (!parsed) throw new Error("fixture brief");
  return parsed;
}

test("every platform has a caption norm and an aspect ratio for every post type", () => {
  expect(Object.keys(PLATFORM_CAPTION_NORMS).sort()).toEqual([...PLATFORMS].sort());
  expect(Object.keys(PLATFORM_ASPECT_RATIOS).sort()).toEqual([...PLATFORMS].sort());
  for (const platform of PLATFORMS) {
    expect(PLATFORM_CAPTION_NORMS[platform].captionCharacters).toBeGreaterThan(0);
    for (const postType of POST_TYPES) {
      expect(RATIOS).toContain(aspectRatio(platform, postType));
      expect(PLATFORM_ASPECT_RATIOS[platform][postType]).toBe(aspectRatio(platform, postType));
    }
  }
  expect(aspectRatio("Instagram", "Single image")).toBe("4:5");
  expect(aspectRatio("Instagram", "Carousel")).toBe("4:5");
  expect(aspectRatio("Instagram", "Story")).toBe("9:16");
  expect(aspectRatio("TikTok", "Carousel")).toBe("9:16");
  expect(aspectRatio("YouTube Shorts", "Single image")).toBe("9:16");
  expect(aspectRatio("X", "Single image")).toBe("16:9");
  expect(aspectRatio("X", "Carousel")).toBe("1:1");
  expect(aspectRatio("Threads", "Text post")).toBe("1:1");
  expect(aspectRatio("Facebook", "Story")).toBe("9:16");
  expect(aspectRatio("Pinterest", "Pin")).toBe("2:3");
  expect(aspectRatio("Bluesky", "Meme")).toBe("1:1");
  expect(aspectRatio("LinkedIn", "Carousel")).toBe("4:5");
  expect(aspectRatio("LinkedIn", "Single image")).toBe("1:1");
  expect(aspectRatio("MySpace", "Single image")).toBe(FALLBACK_ASPECT_RATIO);
  expect(PLATFORM_CAPTION_NORMS.Instagram.captionCharacters).toBe(2200);
  expect(PLATFORM_CAPTION_NORMS.X.captionCharacters).toBe(280);
  expect(PLATFORM_CAPTION_NORMS.Threads.captionCharacters).toBe(500);
  expect(PLATFORM_CAPTION_NORMS.Bluesky.captionCharacters).toBe(300);
  expect(PLATFORM_CAPTION_NORMS.LinkedIn.captionCharacters).toBe(3000);
  expect(PLATFORM_CAPTION_NORMS["YouTube Shorts"].captionCharacters).toBe(100);
  expect(PLATFORM_CAPTION_NORMS.Pinterest.captionCharacters).toBe(500);
  expect(PLATFORM_CAPTION_NORMS.Pinterest.extra).toContain("100");
  expect(PLATFORM_CAPTION_NORMS.TikTok.captionCharacters).toBe(2200);
  expect(PLATFORM_CAPTION_NORMS.Facebook.captionCharacters).toBe(500);
});

test("the caption prompt follows the platform and stays the same for the same brief", () => {
  const instagram = compileCaptionPrompt(brief(), brief().handles[0], []);
  expect(instagram).toBe(compileCaptionPrompt(brief(), brief().handles[0], []));
  expect(instagram).toContain("Length: at most 2200 characters.");
  expect(instagram).toContain("Use at most 5 hashtags");
  expect(instagram).toContain("Structure: hook, then body, then payoff, then call to action.");
  expect(instagram).toContain("Tone: Funny, Warm.");
  expect(instagram).toContain("Learned style: Short and jokey.");
  expect(instagram).toContain("Words to avoid: #blessed.");
  expect(instagram).toContain("Must include: Habaneros from the garden.");
  expect(instagram).toContain("Angle: A homemade gift feels personal.");
  expect(instagram).toContain("Key message: Homemade hot sauce beats a store gift.");
  expect(instagram).toContain("Opening hook: This year everyone's getting hot sauce.");
  expect(instagram).not.toContain("Examples of kept posts");
  expect(instagram).not.toContain("Short video");

  const x = brief({ platform: "X" });
  expect(compileCaptionPrompt(x, x.handles[0], [])).toContain("Length: at most 280 characters.");
  const shorts = brief({ platform: "YouTube Shorts" });
  const shortsPrompt = compileCaptionPrompt(shorts, shorts.handles[0], []);
  expect(shortsPrompt).toContain("Length: at most 100 characters.");
  expect(shortsPrompt).toContain("Do not use hashtags.");
  const pin = brief({ platform: "Pinterest" });
  expect(compileCaptionPrompt(pin, pin.handles[0], [])).toContain("title of at most 100 characters");
  const unknown = brief({ platform: "MySpace" });
  expect(compileCaptionPrompt(unknown, unknown.handles[0], [])).toContain("Length: at most 280 characters.");
});

test("words to avoid, must-includes, and kept posts are included only when present", () => {
  const bare = brief({ mustInclude: "", angle: "", keyMessage: "" });
  bare.handles[0] = { ...bare.handles[0], wordsToAvoid: [], learnedStyle: "" };
  const prompt = compileCaptionPrompt(bare, bare.handles[0], []);
  expect(prompt).toContain("Words to avoid: none.");
  expect(prompt).toContain("Must include: nothing extra.");
  expect(prompt).toContain("Angle: none.");
  expect(prompt).toContain("Key message: none.");
  expect(prompt).toContain("Learned style: plain and friendly.");

  const examples = [" First kept caption. ", "", "Second kept caption.", "Third is ignored."];
  expect(keptPostExamples(examples)).toEqual(["First kept caption.", "Second kept caption."]);
  const withExamples = compileCaptionPrompt(brief(), brief().handles[0], examples);
  expect(withExamples).toContain("Examples of kept posts:\n1. First kept caption.\n2. Second kept caption.");
  expect(withExamples).not.toContain("Third is ignored.");
  const long = compileCaptionPrompt(brief(), brief().handles[0], ["a".repeat(600)]);
  expect(long).toContain(`1. ${"a".repeat(500)}`);
  expect(long).not.toContain("a".repeat(501));
});

test("a saved learned summary is the caption prompt's learned style", () => {
  const saved =
    "Voice: Short and jokey. Length: a few sentences. Emoji and hashtags: one or two emojis. Structure: a joke, then a question. Often says: trust me. Avoid: long lectures.";
  const handle = briefHandleFromProfile({
    id: "22222222-2222-4222-8222-222222222222",
    name: "@dave.grows",
    platform: "Instagram",
    learnedSummary: saved,
    wordsToAvoid: ["#blessed"],
  });
  expect(handle.learnedStyle).toBe(saved);
  const source = brief();
  const merged = mergeBrief({
    idea: source.idea,
    inspiration: source.inspiration,
    handles: [handle],
    answers: emptyAnswers(),
    model: {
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
      imagePrompt: "A glass jar of red sauce on a wooden table.",
    },
  });
  expect(merged.handles[0]?.learnedStyle).toBe(saved);
  const prompt = compileCaptionPrompt(merged, merged.handles[0], []);
  expect(prompt).toContain(`Learned style: ${saved}`);
});

test("a long learned summary is copied onto the brief without ending mid-word", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261205203000_post_briefs.sql"),
    "utf8",
  );
  expect(sql).toMatch(/char_length\(body::text\) <= 20000/);
  const prices = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261204170000_named_model_prices.sql"),
    "utf8",
  );
  expect(prices).toMatch(/One call may use 16000 characters/);

  const medium = Array.from({ length: 120 }, () => "alpha").join(" ");
  expect(Array.from(medium).length).toBeGreaterThan(500);
  expect(Array.from(medium).length).toBeLessThanOrEqual(SUMMARY_MAX);
  expect(medium[499]).toMatch(/[a-z]/);
  expect(medium[500]).toMatch(/[a-z]/);

  const source = brief();
  const model = {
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
    imagePrompt: "A glass jar of red sauce on a wooden table.",
  };
  const copied = (learnedStyle: string) =>
    mergeBrief({
      idea: source.idea,
      inspiration: source.inspiration,
      handles: [
        briefHandleFromProfile({
          id: "22222222-2222-4222-8222-222222222222",
          name: "@dave.grows",
          platform: "Instagram",
          learnedSummary: learnedStyle,
          wordsToAvoid: ["#blessed"],
        }),
      ],
      answers: emptyAnswers(),
      model,
    });

  const kept = copied(medium);
  expect(kept.handles[0]?.learnedStyle).toBe(medium);
  const keptPrompt = compileCaptionPrompt(kept, kept.handles[0], []);
  expect(keptPrompt).toContain(`Learned style: ${medium}.`);
  expect(keptPrompt.length).toBeLessThanOrEqual(16000);
  expect(JSON.stringify(kept).length).toBeLessThanOrEqual(20000);
  expect(parseCreativeBrief(JSON.parse(JSON.stringify(kept)))?.handles[0]?.learnedStyle).toBe(medium);

  const long = Array.from({ length: 250 }, () => "alpha").join(" ");
  expect(Array.from(long).length).toBeGreaterThan(SUMMARY_MAX);
  const trimmed = copied(long).handles[0]?.learnedStyle ?? "";
  expect(Array.from(trimmed).length).toBeLessThanOrEqual(SUMMARY_MAX);
  expect(trimmed.endsWith("…")).toBe(true);
  expect(long.startsWith(trimmed.slice(0, -1))).toBe(true);
  expect(long.slice(trimmed.length - 1).startsWith(" ")).toBe(true);
  for (const token of trimmed.replaceAll("…", "").split(/[^A-Za-z]+/)) {
    if (token) expect(token).toBe("alpha");
  }
  const longBrief = copied(long);
  const longPrompt = compileCaptionPrompt(longBrief, longBrief.handles[0], []);
  expect(longPrompt).toContain(`Learned style: ${trimmed}.`);
  expect(longPrompt.length).toBeLessThanOrEqual(16000);
  expect(JSON.stringify(longBrief).length).toBeLessThanOrEqual(20000);
  expect(parseCreativeBrief(JSON.parse(JSON.stringify(longBrief)))?.handles[0]?.learnedStyle).toBe(trimmed);
});

test("the picture prompt gains an aspect ratio and keeps the same wording", () => {
  const once = composeImagePrompt(
    "A jar on a table.",
    [{ platform: "Instagram" }, { platform: "Instagram" }, { platform: "Pinterest" }],
    "Single image",
  );
  expect(once).toBe("A jar on a table. Aspect ratio: Instagram 4:5; Pinterest 2:3");
  expect(composeImagePrompt(once, [{ platform: "Instagram" }, { platform: "Pinterest" }], "Single image")).toBe(once);
  expect(composeImagePrompt(once, [{ platform: "TikTok" }], "Story")).toBe("A jar on a table. Aspect ratio: TikTok 9:16");
  expect(composeImagePrompt("", [{ platform: "Instagram" }], "Single image")).toBe("");
  expect(composeImagePrompt("A jar.", [], "Single image")).toBe("A jar.");
});
