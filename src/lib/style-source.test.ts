import { expect, test } from "vitest";
import {
  BAD_REPLY_MESSAGE,
  EXAMPLE_CHARS,
  EXAMPLE_LIMIT,
  EXAMPLES_CHANGED,
  SCREENSHOT_LIMIT,
  STYLE_IMAGE_TOKENS,
  STYLE_PROMPT_BUDGET,
  SUMMARY_MAX,
  StyleLearnError,
  buildStyleRequest,
  examplesChangedSinceLearn,
  learnSuccessMessage,
  parseStyleSummary,
  pickStyleSources,
  styleRequestSize,
  styleSourceKey,
} from "./style-source";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const reply = {
  voice: "Short and jokey, a little self-deprecating",
  typicalLength: "a few sentences",
  emojiAndHashtags: "one or two emojis and a few hashtags",
  structure: "a joke, then the story, then a question",
  recurringPhrases: "trust me",
  avoid: "long lectures",
};

test("caps posts and keeps the two newest screenshots in time order", () => {
  const lines = ["one", "two", "three", "four", "five", "six", "seven"];
  const picked = pickStyleSources(["", "  one  ", ...lines.slice(1), "   "].join("\n"), [
    { id: "a", createdAt: "2026-12-01T00:00:00.000Z" },
    { id: "b", createdAt: "2026-12-03T00:00:00.000Z" },
    { id: "c", createdAt: "2026-12-02T00:00:00.000Z" },
  ]);
  expect(picked.lines).toEqual(lines.slice(0, EXAMPLE_LIMIT));
  expect(picked.exampleTotal).toBe(7);
  expect(picked.shots.map((shot) => shot.id)).toEqual(["c", "b"]);
  expect(picked.screenshotTotal).toBe(3);
  expect(SCREENSHOT_LIMIT).toBe(2);
  const long = pickStyleSources("z".repeat(EXAMPLE_CHARS + 25), []);
  expect(long.lines[0]).toHaveLength(EXAMPLE_CHARS);
});

test("the request uses the standard text row and stays inside its budget", () => {
  const lines = Array.from({ length: EXAMPLE_LIMIT }, () => "p".repeat(EXAMPLE_CHARS));
  const images = Array.from({ length: SCREENSHOT_LIMIT }, () => ({
    mediaType: "image/png" as const,
    base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ",
  }));
  const request = buildStyleRequest({
    workspaceId,
    userId,
    handleName: `@${"n".repeat(79)}`,
    platform: "YouTube Shorts",
    lines,
    images,
  });
  expect(request.assetType).toBe("text");
  expect(request.qualityTier).toBe("standard");
  expect(request).not.toHaveProperty("modelId");
  expect(request.prompt).toContain("1. " + "p".repeat(EXAMPLE_CHARS));
  expect(request.prompt).toContain(`Screenshots attached: ${SCREENSHOT_LIMIT}.`);
  expect(request.images).toHaveLength(SCREENSHOT_LIMIT);
  expect(request.prompt).not.toContain(images[0].base64);
  expect(request.prompt).not.toContain("/object/");
  expect(request.prompt).not.toContain("data:image");
  expect(styleRequestSize(request)).toBeLessThanOrEqual(STYLE_PROMPT_BUDGET);
  expect(STYLE_IMAGE_TOKENS).toBe(1600);

  const textOnly = buildStyleRequest({
    workspaceId,
    userId,
    handleName: "@dave.grows",
    platform: "Instagram",
    lines: ["Wear gloves. Trust me.", "https://instagram.com/p/abc"],
    images: [],
  });
  expect(textOnly.images).toBeUndefined();
  expect(textOnly.prompt).toContain("https://instagram.com/p/abc");
  expect(textOnly.prompt).not.toContain("seven");
  const dropped = pickStyleSources(
    Array.from({ length: EXAMPLE_LIMIT + 1 }, (_, index) => `line ${index + 1}`).join("\n"),
    [],
  );
  const capped = buildStyleRequest({
    workspaceId,
    userId,
    handleName: "@dave.grows",
    platform: "Instagram",
    lines: dropped.lines,
    images: [],
  });
  expect(capped.prompt).toContain(`6. line ${EXAMPLE_LIMIT}`);
  expect(capped.prompt).not.toContain(`line ${EXAMPLE_LIMIT + 1}`);
});

test("parses a style summary and rejects a reply that is not one", () => {
  const summary = parseStyleSummary("```json\n" + JSON.stringify(reply) + "\n```");
  expect(summary).toBe(
    "Voice: Short and jokey, a little self-deprecating. Length: a few sentences. Emoji and hashtags: one or two emojis and a few hashtags. Structure: a joke, then the story, then a question. Often says: trust me. Avoid: long lectures.",
  );
  expect(Array.from(summary).length).toBeLessThanOrEqual(SUMMARY_MAX);
  const fenced = parseStyleSummary('Sure. {"voice":"Warm and plain"} Thanks.');
  expect(fenced).toBe("Voice: Warm and plain.");
  expect(parseStyleSummary(JSON.stringify({ voice: "v".repeat(200), avoid: "" }))).toMatch(/^Voice: v{90}\.$/);
  for (const bad of ["nope", "", "[]", "{}", '{"voice":""}', '{"voice":12}']) {
    expect(() => parseStyleSummary(bad)).toThrow(StyleLearnError);
    expect(() => parseStyleSummary(bad)).toThrow(BAD_REPLY_MESSAGE);
  }
});

test("notices when the examples or screenshots changed after a learn", () => {
  const ids = ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "cccccccc-cccc-4ccc-8ccc-cccccccccccc"];
  const key = styleSourceKey("Wear gloves.", ids);
  expect(styleSourceKey("Wear gloves.\r\n", [ids[1], ids[0].toUpperCase()])).toBe(key);
  expect(
    examplesChangedSinceLearn({
      lastLearnedAt: null,
      learnedFrom: "",
      examples: "Wear gloves.",
      screenshotIds: ids,
    }),
  ).toBe(false);
  expect(
    examplesChangedSinceLearn({
      lastLearnedAt: "2026-12-05T12:00:00.000Z",
      learnedFrom: key,
      examples: "Wear gloves.",
      screenshotIds: ids,
    }),
  ).toBe(false);
  expect(
    examplesChangedSinceLearn({
      lastLearnedAt: "2026-12-05T12:00:00.000Z",
      learnedFrom: key,
      examples: "SECOND batch",
      screenshotIds: ids,
    }),
  ).toBe(true);
  expect(EXAMPLES_CHANGED).toContain("Learn again");
  expect(
    learnSuccessMessage({ lines: ["a", "b", "c", "d", "e", "f"], shots: [{}, {}], exampleTotal: 8, screenshotTotal: 4 }),
  ).toBe(
    "Learned from your examples. Check the summary and fix anything off. This pass read the first 6 of 8 posts and the 2 newest of 4 screenshots.",
  );
});
