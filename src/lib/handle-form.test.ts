import { expect, test } from "vitest";
import { AVOID_WORD_MAX, AVOID_WORDS_MAX, DUPLICATE_HANDLE_MESSAGE, HandleDataError } from "@/lib/handles";
import { SCREENSHOT_MAX_BYTES } from "@/lib/handle-screenshots";
import {
  avoidWordProblem,
  EMPTY_AVOID_WORD,
  EMPTY_HANDLE_NAME,
  EMPTY_LEARNED_STYLE,
  firstProfileProblem,
  handleActionMessage,
  labelSaveField,
  learnedStyleNote,
  nameProblem,
  screenshotFileProblem,
} from "./handle-form";

const profile = {
  examples: "",
  audience: "",
  defaultTones: [] as string[],
  wordsToAvoid: [] as string[],
};

test("names the empty handle and the length limit", () => {
  expect(nameProblem("  ")).toBe(EMPTY_HANDLE_NAME);
  expect(nameProblem(" @dave.grows ")).toBeNull();
  expect(nameProblem("a".repeat(81))).toBe("Handle name must be 1 to 80 characters on one line.");
  expect(nameProblem("two\nlines")).toBe("Handle name must be 1 to 80 characters on one line.");
});

test("checks each avoided word, the list length, and repeats", () => {
  expect(avoidWordProblem("  ", [])).toBe(EMPTY_AVOID_WORD);
  expect(avoidWordProblem(" mild ", [])).toBeNull();
  expect(avoidWordProblem("a".repeat(AVOID_WORD_MAX + 1), [])).toBe(
    `Each word to avoid must be 1 to ${AVOID_WORD_MAX} characters on one line.`,
  );
  expect(avoidWordProblem("mild", ["mild"])).toBe("That word is already on the list.");
  const full = Array.from({ length: AVOID_WORDS_MAX }, (_, index) => `word${index}`);
  expect(avoidWordProblem("extra", full)).toBe(`At most ${AVOID_WORDS_MAX} words to avoid.`);
});

test("points a duplicate handle at the form and keeps other save errors", () => {
  expect(labelSaveField(new HandleDataError(DUPLICATE_HANDLE_MESSAGE))).toBe("form");
  expect(labelSaveField(new HandleDataError("Unknown platform."))).toBe("platform");
  expect(labelSaveField(new HandleDataError("Handle name must be 1 to 80 characters on one line."))).toBe(
    "name",
  );
  expect(handleActionMessage(new HandleDataError(DUPLICATE_HANDLE_MESSAGE))).toBe(DUPLICATE_HANDLE_MESSAGE);
  expect(handleActionMessage(new Error("nope"))).toBe("Couldn't save that. Try again.");
});

test("reports the first profile field that is too long", () => {
  expect(firstProfileProblem(profile)).toBeNull();
  expect(
    firstProfileProblem({
      ...profile,
      learnedSummary: "x".repeat(2001),
      examples: "y".repeat(10001),
    }),
  ).toEqual({ field: "learnedSummary", error: "Learned style must be 2000 characters or fewer." });
  expect(firstProfileProblem({ ...profile, audience: "z".repeat(201) })).toEqual({
    field: "audience",
    error: "Audience must be 200 characters or fewer, on one line.",
  });
  expect(firstProfileProblem({ ...profile, defaultTones: ["Funny", "Funny"] })).toEqual({
    field: "defaultTones",
    error: "Default tones cannot repeat.",
  });
  expect(firstProfileProblem({ ...profile, learnedSummary: undefined, examples: "ok" })).toBeNull();
});

test("describes a learned style from kept posts and examples", () => {
  expect(EMPTY_LEARNED_STYLE).toContain("Nothing yet");
  expect(learnedStyleNote(1, false)).toBe(
    "From 1 post you kept. It updates as you keep more. Fix anything that's off.",
  );
  expect(learnedStyleNote(9, true)).toBe(
    "From 9 posts you kept and your examples. It updates as you keep more. Fix anything that's off.",
  );
});

test("rejects a screenshot that is empty, too big, or the wrong type", () => {
  expect(screenshotFileProblem("image/png", 12)).toBeNull();
  expect(screenshotFileProblem(" image/JPEG ", 12)).toBeNull();
  expect(screenshotFileProblem("image/gif", 12)).toBe("Use a PNG, JPEG, or WebP image.");
  expect(screenshotFileProblem("image/png", 0)).toBe("Choose an image first.");
  expect(screenshotFileProblem("image/png", SCREENSHOT_MAX_BYTES)).toBeNull();
  expect(screenshotFileProblem("image/webp", SCREENSHOT_MAX_BYTES + 1)).toBe(
    "Each screenshot must be 4 MB or smaller.",
  );
});
