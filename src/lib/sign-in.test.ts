import { expect, test } from "vitest";
import {
  callbackUrl,
  isSignInStatus,
  magicLinkOptions,
  normalizeEmail,
  originFromHost,
  signInCopy,
} from "./sign-in";

test("normalizes an invited email", () => {
  expect(normalizeEmail("  Sister@Example.com ")).toBe("sister@example.com");
});

test("rejects a blank or malformed email", () => {
  expect(normalizeEmail("   ")).toBeNull();
  expect(normalizeEmail("not-an-email")).toBeNull();
});

test("keeps the browser on the local host it used", () => {
  expect(originFromHost("127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
  expect(originFromHost("localhost:3000")).toBe("http://localhost:3000");
  expect(callbackUrl("127.0.0.1:3000")).toBe("http://127.0.0.1:3000/auth/callback");
  expect(callbackUrl("localhost:3000")).toBe("http://localhost:3000/auth/callback");
  expect(callbackUrl("evil.example")).toBeNull();
  expect(originFromHost(null)).toBeNull();
});

test("magic links never create a user", () => {
  const options = magicLinkOptions("http://127.0.0.1:3000/auth/callback");
  expect(options.shouldCreateUser).toBe(false);
});

test("refused copy is the message a stranger sees", () => {
  expect(isSignInStatus("refused")).toBe(true);
  expect(signInCopy.refused).toMatch(/invite list/i);
  expect(isSignInStatus("nope")).toBe(false);
});
