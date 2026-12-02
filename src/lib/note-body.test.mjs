import assert from "node:assert/strict";
import test from "node:test";
import { validateNoteBody } from "./note-body.mjs";

test("accepts a trimmed note", () => {
  assert.deepEqual(validateNoteBody("  hello acorn  "), {
    ok: true,
    body: "hello acorn",
  });
});

test("rejects an empty note", () => {
  assert.deepEqual(validateNoteBody("   "), {
    ok: false,
    error: "Write a note before saving.",
  });
});

test("rejects a note longer than 500 characters", () => {
  const result = validateNoteBody("a".repeat(501));
  assert.equal(result.ok, false);
});

test("rejects a non-string note", () => {
  assert.equal(validateNoteBody(null).ok, false);
});
