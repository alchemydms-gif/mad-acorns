import { expect, test } from "vitest";
import {
  callbackUrl,
  isSignInStatus,
  localSiteOrigin,
  magicLinkOptions,
  normalizeEmail,
  originFromHost,
  redirectOrigin,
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
  expect(originFromHost("evil.example")).toBeNull();
  expect(originFromHost(null)).toBeNull();
  expect(
    redirectOrigin({
      host: "localhost:3000",
      requestOrigin: "http://127.0.0.1:3000",
      configured: "",
      nodeEnv: "development",
    }),
  ).toBe("http://localhost:3000");
});

test("builds the magic-link return address from the site URL", () => {
  expect(callbackUrl("https://madacorns.example", "production")).toBe(
    "https://madacorns.example/auth/callback",
  );
  expect(callbackUrl("https://madacorns.example/", "production")).toBe(
    "https://madacorns.example/auth/callback",
  );
  expect(callbackUrl(" http://127.0.0.1:3000 ", "development")).toBe(
    "http://127.0.0.1:3000/auth/callback",
  );
  expect(callbackUrl("http://[::1]:3000", "development")).toBe("http://[::1]:3000/auth/callback");
  expect(callbackUrl("http://localhost:3000", "development")).toBe(
    "http://localhost:3000/auth/callback",
  );
  expect(callbackUrl(undefined, "development", "localhost:3000")).toBe(
    "http://localhost:3000/auth/callback",
  );
  expect(callbackUrl("", "development", "127.0.0.1:3000")).toBe(
    "http://127.0.0.1:3000/auth/callback",
  );
  expect(callbackUrl(undefined, "development", "evil.example")).toBe(
    `${localSiteOrigin}/auth/callback`,
  );
  expect(callbackUrl(undefined, "development")).toBe(`${localSiteOrigin}/auth/callback`);
  expect(callbackUrl("", "test")).toBe(`${localSiteOrigin}/auth/callback`);
  expect(callbackUrl("https://madacorns.example", "production", "localhost:3000")).toBe(
    "https://madacorns.example/auth/callback",
  );
  expect(
    redirectOrigin({
      host: "madacorns.example",
      requestOrigin: "http://localhost:3000",
      configured: "https://madacorns.example",
      nodeEnv: "production",
    }),
  ).toBe("https://madacorns.example");
});

test("refuses a missing or non-https site URL in production", () => {
  expect(callbackUrl(undefined, "production")).toBeNull();
  expect(callbackUrl("  ", "production", "localhost:3000")).toBeNull();
  expect(callbackUrl("http://madacorns.example", "production")).toBeNull();
  expect(callbackUrl("http://127.0.0.1:3000", "production")).toBeNull();
  expect(callbackUrl("https://localhost:3000", "production")).toBeNull();
  expect(callbackUrl("https://madacorns.example/auth/callback", "production")).toBeNull();
  expect(callbackUrl("https://madacorns.example?next=/", "production")).toBeNull();
  expect(callbackUrl("https://a:b@madacorns.example", "production")).toBeNull();
  expect(callbackUrl("not a url", "development")).toBeNull();
  expect(
    redirectOrigin({
      host: "madacorns.example",
      requestOrigin: "https://internal.example",
      configured: "",
      nodeEnv: "production",
    }),
  ).toBe("https://internal.example");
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
