import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { LEARNED_SUMMARY_MAX } from "./handles";
import {
  BAD_REPLY_MESSAGE,
  EXAMPLE_CHARS,
  EXAMPLE_LIMIT,
  EXAMPLES_CHANGED,
  FIELD_CHAR_MAX,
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
  trimAtBoundary,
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
  expect(request.prompt).toContain("Each field is one sentence of about 150 characters");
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

const ELLIPSIS = "…";

function words(count: number): string {
  return Array.from({ length: count }, (_, index) => `w${String(index).padStart(3, "0")}`).join(" ");
}

function keptOnBoundary(saved: string, source: string, max: number) {
  expect(Array.from(saved).length).toBeLessThanOrEqual(max);
  if (Array.from(source).length <= max) {
    expect(saved).toBe(source);
    return;
  }
  expect(saved.endsWith(ELLIPSIS)).toBe(true);
  const body = saved.slice(0, -ELLIPSIS.length);
  if (!body) {
    expect(source.search(/\s/)).toBe(-1);
    expect(Array.from(source).length).toBeGreaterThan(max - ELLIPSIS.length);
    return;
  }
  expect(source.startsWith(body)).toBe(true);
  expect(source.slice(body.length).startsWith(" ")).toBe(true);
  expect(body.endsWith(" ")).toBe(false);
}

test("trim keeps a short reply and cuts a long one on a sentence or a word", () => {
  expect(trimAtBoundary("Short and jokey", FIELD_CHAR_MAX)).toBe("Short and jokey");
  expect(trimAtBoundary("alpha bravo", 11)).toBe("alpha bravo");
  expect(trimAtBoundary("", FIELD_CHAR_MAX)).toBe("");

  expect(trimAtBoundary("v".repeat(50), 10)).toBe(ELLIPSIS);
  expect(Array.from(trimAtBoundary("v".repeat(50), 10)).length).toBeLessThanOrEqual(10);

  expect(trimAtBoundary("One. Two. Three is a long trailing sentence that goes on and on.", 24)).toBe("One. Two.…");
  expect(trimAtBoundary("Really? Then a much longer thought that does not fit here.", 24)).toBe("Really?…");
  expect(trimAtBoundary("Hi. Hello world and more text", 20)).toBe("Hi.…");

  expect(trimAtBoundary("alpha bravo charlie delta", 16)).toBe("alpha bravo…");
  expect(trimAtBoundary("alpha bravo extra", 11)).toBe("alpha…");
  expect(Array.from(trimAtBoundary("alpha bravo extra", 11)).length).toBeLessThanOrEqual(11);

  const amount = "Use 1.5 cups and then keep talking about the garden forever.";
  expect(trimAtBoundary(amount, 20)).toBe("Use 1.5 cups and…");
  keptOnBoundary(trimAtBoundary(amount, 20), amount, 20);
});

test("a long reply saves no field or summary cut mid-word", () => {
  const field = words(38);
  expect(Array.from(field).length).toBeLessThanOrEqual(FIELD_CHAR_MAX);
  const reply = {
    voice: field,
    typicalLength: field,
    emojiAndHashtags: field,
    structure: field,
    recurringPhrases: field,
    avoid: field,
  };
  const full = [
    `Voice: ${field}`,
    `Length: ${field}`,
    `Emoji and hashtags: ${field}`,
    `Structure: ${field}`,
    `Often says: ${field}`,
    `Avoid: ${field}`,
  ].join(". ") + ".";
  expect(Array.from(full).length).toBeGreaterThan(SUMMARY_MAX);

  const summary = parseStyleSummary(JSON.stringify(reply));
  expect(summary.endsWith(`.${ELLIPSIS}`)).toBe(true);
  keptOnBoundary(summary, full, SUMMARY_MAX);
  const allowed = new Set([
    "Voice",
    "Length",
    "Emoji",
    "and",
    "hashtags",
    "Structure",
    "Often",
    "says",
    "Avoid",
    ...Array.from({ length: 38 }, (_, index) => `w${String(index).padStart(3, "0")}`),
  ]);
  for (const token of summary.replaceAll(ELLIPSIS, "").split(/[^A-Za-z0-9]+/)) {
    if (token) expect(allowed.has(token), token).toBe(true);
  }

  const first = "The posts sound casual and joking with a neighbor";
  const voiced = parseStyleSummary(
    JSON.stringify({ voice: `${first}. ${words(40)} and more` }),
  );
  expect(voiced).toBe(`Voice: ${first}.${ELLIPSIS}.`);
  expect(voiced).not.toMatch(/w\d/);

  const packed = words(80);
  expect(Array.from(packed).length).toBeGreaterThan(FIELD_CHAR_MAX);
  const cut = parseStyleSummary(JSON.stringify({ voice: packed }));
  expect(cut.startsWith("Voice: ")).toBe(true);
  expect(cut.endsWith(`${ELLIPSIS}.`)).toBe(true);
  const savedField = cut.slice("Voice: ".length, -1);
  keptOnBoundary(savedField, packed, FIELD_CHAR_MAX);

  expect(parseStyleSummary(JSON.stringify({ voice: "v".repeat(FIELD_CHAR_MAX) }))).toBe(
    `Voice: ${"v".repeat(FIELD_CHAR_MAX)}.`,
  );
  expect(parseStyleSummary(JSON.stringify({ voice: "v".repeat(FIELD_CHAR_MAX + 50) }))).toBe(`Voice: ${ELLIPSIS}.`);
});

test("the longer style reply still fits the Sonnet row ceiling", () => {
  const handles = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261205020000_handles.sql"),
    "utf8",
  );
  const prices = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261204170000_named_model_prices.sql"),
    "utf8",
  );
  expect(handles).toMatch(/char_length\(learned_summary\) <= 2000/);
  expect(LEARNED_SUMMARY_MAX).toBe(2000);
  expect(SUMMARY_MAX).toBe(1200);
  expect(SUMMARY_MAX).toBeLessThanOrEqual(LEARNED_SUMMARY_MAX);
  expect(FIELD_CHAR_MAX).toBe(200);
  expect(prices).toMatch(
    /'text',\s+'standard',\s+'anthropic\/claude-sonnet-5\.5',\s+0\.045600,\s+2048,\s+2\.500000,\s+12\.500000,/,
  );

  const worstReply = JSON.stringify({
    voice: "a".repeat(FIELD_CHAR_MAX),
    typicalLength: "b".repeat(FIELD_CHAR_MAX),
    emojiAndHashtags: "c".repeat(FIELD_CHAR_MAX),
    structure: "d".repeat(FIELD_CHAR_MAX),
    recurringPhrases: "e".repeat(FIELD_CHAR_MAX),
    avoid: "f".repeat(FIELD_CHAR_MAX),
  });
  const maxOutputTokens = 2048;
  expect(worstReply.length).toBeLessThanOrEqual(maxOutputTokens);

  const micro = 1_000_000;
  const promptMicros = Math.ceil((Math.round(2.5 * micro) * STYLE_PROMPT_BUDGET) / micro);
  const fullOutputMicros = Math.ceil((Math.round(12.5 * micro) * maxOutputTokens) / micro);
  const ceilingMicros = Math.round(0.0456 * micro);
  expect(promptMicros + fullOutputMicros).toBe(ceilingMicros);
  const replyMicros = Math.ceil((Math.round(12.5 * micro) * worstReply.length) / micro);
  expect(promptMicros + replyMicros).toBeLessThan(ceilingMicros);
});
