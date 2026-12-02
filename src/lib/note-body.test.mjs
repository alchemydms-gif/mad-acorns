import { expect, test } from "vitest";
import { validateNoteBody } from "./note-body.mjs";

test("accepts a trimmed note", () => {
  expect(validateNoteBody("  hello acorn  ")).toEqual({
    ok: true,
    body: "hello acorn",
  });
});

test("rejects an empty note", () => {
  expect(validateNoteBody("   ")).toEqual({
    ok: false,
    error: "Write a note before saving.",
  });
});

test("rejects a note longer than 500 characters", () => {
  expect(validateNoteBody("a".repeat(501)).ok).toBe(false);
});

test("rejects a non-string note", () => {
  expect(validateNoteBody(null).ok).toBe(false);
});
