import { expect, test } from "vitest";
import {
  callbackUrl,
  checkYourEmailMessage,
  isSignInStatus,
  localSiteOrigin,
  magicLinkOptions,
  normalizeEmail,
  originFromHost,
  redirectOrigin,
  shouldSendMagicLink,
  signInCopy,
  signInDelayMs,
  visibleSignInStatus,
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

test("every address gets the same check-your-email screen", () => {
  const stranger = "stranger@example.com";
  const invited = "sister@example.com";
  expect(checkYourEmailMessage(stranger).replace(stranger, "EMAIL")).toBe(
    checkYourEmailMessage(invited).replace(invited, "EMAIL"),
  );
  expect(checkYourEmailMessage(stranger)).toBe(
    "If stranger@example.com is on the invite list, a sign-in link is on its way. It works once and expires in an hour.",
  );
  expect(checkYourEmailMessage(stranger)).not.toMatch(/isn't on the invite list/i);

  const strangerScreen = visibleSignInStatus({
    email: stranger,
    siteConfigured: true,
    lookupFailed: false,
  });
  const invitedScreen = visibleSignInStatus({
    email: invited,
    siteConfigured: true,
    lookupFailed: false,
  });
  expect(strangerScreen).toBe("sent");
  expect(invitedScreen).toBe("sent");
  expect(shouldSendMagicLink({ status: strangerScreen, invited: false })).toBe(false);
  expect(shouldSendMagicLink({ status: invitedScreen, invited: true })).toBe(true);
  // A failed delivery still uses the shared screen, so the error text cannot name who is invited.
  expect(
    visibleSignInStatus({ email: invited, siteConfigured: true, lookupFailed: false }),
  ).toBe("sent");
  expect(shouldSendMagicLink({ status: "sent", invited: true })).toBe(true);
});

test("a broken site address fails before any invite check, for every email", () => {
  expect(
    visibleSignInStatus({ email: "stranger@example.com", siteConfigured: false, lookupFailed: false }),
  ).toBe("failed");
  expect(
    visibleSignInStatus({ email: "sister@example.com", siteConfigured: false, lookupFailed: false }),
  ).toBe("failed");
  expect(
    visibleSignInStatus({ email: "sister@example.com", siteConfigured: true, lookupFailed: true }),
  ).toBe("failed");
  expect(visibleSignInStatus({ email: null, siteConfigured: true, lookupFailed: false })).toBe("invalid");
  expect(shouldSendMagicLink({ status: "failed", invited: true })).toBe(false);
  expect(shouldSendMagicLink({ status: "invalid", invited: true })).toBe(false);
});

test("the old refusal status is not a screen", () => {
  expect(isSignInStatus("refused")).toBe(false);
  expect(isSignInStatus("sent")).toBe(true);
  expect(signInCopy.sent).toMatch(/invite list/i);
  expect(signInCopy.sent).not.toMatch(/isn't on the invite list/i);
  expect(isSignInStatus("nope")).toBe(false);
});

test("pads a fast sign-in reply up to the shared floor", () => {
  expect(signInDelayMs(1_000, 1_100)).toBe(700);
  expect(signInDelayMs(1_000, 1_000)).toBe(800);
  expect(signInDelayMs(1_000, 2_000)).toBe(0);
});
