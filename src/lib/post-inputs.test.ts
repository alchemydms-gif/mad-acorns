import { expect, test } from "vitest";
import {
  BAD_LINK_MESSAGE,
  EMPTY_LINK_MESSAGE,
  EMPTY_PHOTO_MESSAGE,
  isPrivateInspirationUrl,
  isUnreadableSocialHost,
  LINK_ADDED_MESSAGE,
  LINK_MAX,
  LONG_LINK_MESSAGE,
  LONG_NOTE_MESSAGE,
  NOTE_MAX,
  parseLink,
  parseNote,
  parsePhotoByteLength,
  parsePhotoContentType,
  parsePhotoFileName,
  PHOTO_MAX_BYTES,
  PHOTO_SIZE_MESSAGE,
  PHOTO_TYPE_MESSAGE,
  UNREADABLE_LINK_MESSAGE,
} from "./post-inputs";

test("a note is optional, trimmed, and capped at 2000 characters", () => {
  expect(parseNote("  ")).toBe("");
  expect(parseNote("  hello \n there  ")).toBe("hello \n there");
  expect(parseNote("a".repeat(NOTE_MAX))).toHaveLength(NOTE_MAX);
  expect(() => parseNote(` ${"a".repeat(NOTE_MAX + 1)} `)).toThrow(LONG_NOTE_MESSAGE);
  expect(NOTE_MAX).toBe(2000);
});

test("links keep a web address and flag the social sites that cannot be read", () => {
  expect(() => parseLink("  ")).toThrow(EMPTY_LINK_MESSAGE);
  expect(() => parseLink("hello")).toThrow(BAD_LINK_MESSAGE);
  expect(() => parseLink("javascript:alert(1)")).toThrow(BAD_LINK_MESSAGE);
  expect(() => parseLink("https://user:pass@instagram.com/x")).toThrow(BAD_LINK_MESSAGE);
  expect(() => parseLink("a".repeat(LINK_MAX + 1))).toThrow(LONG_LINK_MESSAGE);

  const article = parseLink("seriouseats.com/hot-sauce-guide");
  expect(article).toEqual({
    url: "https://seriouseats.com/hot-sauce-guide",
    label: "seriouseats.com/hot-sauce-guide",
    readable: null,
  });
  expect(LINK_ADDED_MESSAGE).toContain("will be read");

  const social = parseLink("HTTPS://www.instagram.com/p/abc");
  expect(social.readable).toBe(false);
  expect(social.label).toBe("www.instagram.com/p/abc");
  expect(UNREADABLE_LINK_MESSAGE).toContain("screenshot");

  for (const host of [
    "vm.tiktok.com",
    "m.facebook.com",
    "fb.com",
    "fb.me",
    "x.com",
    "twitter.com",
    "t.co",
    "www.threads.net",
  ]) {
    expect(isUnreadableSocialHost(host)).toBe(true);
  }
  expect(isUnreadableSocialHost("box.com")).toBe(false);
  expect(isUnreadableSocialHost("notinstagram.com")).toBe(false);
  expect(isUnreadableSocialHost("instagram.com.evil.com")).toBe(false);
  expect(parseLink("https://box.com/s/abc").readable).toBeNull();
});

test("photos are png, jpeg, or webp and at most 4 MB", () => {
  expect(PHOTO_MAX_BYTES).toBe(4 * 1024 * 1024);
  expect(parsePhotoContentType("image/jpg")).toBe("image/jpeg");
  expect(parsePhotoByteLength(PHOTO_MAX_BYTES)).toBe(PHOTO_MAX_BYTES);
  expect(() => parsePhotoContentType("image/gif")).toThrow(PHOTO_TYPE_MESSAGE);
  expect(() => parsePhotoByteLength(0)).toThrow(EMPTY_PHOTO_MESSAGE);
  expect(() => parsePhotoByteLength(PHOTO_MAX_BYTES + 1)).toThrow(PHOTO_SIZE_MESSAGE);
  expect(parsePhotoFileName("C:\\fakepath\\kitchen-peppers.jpg")).toBe("kitchen-peppers.jpg");
  expect(parsePhotoFileName("../../etc/passwd")).toBe("passwd");
  expect(parsePhotoFileName("  ")).toBe("photo");
  expect(parsePhotoFileName(`${"n".repeat(200)}.png`).length).toBeLessThanOrEqual(120);
});

test("a photo link must be a signed private url", () => {
  const signed =
    "https://files.example/storage/v1/object/sign/post-inspiration-images/a/b/c.png?token=short";
  expect(isPrivateInspirationUrl(signed)).toBe(true);
  expect(
    isPrivateInspirationUrl(
      "https://files.example/storage/v1/object/public/post-inspiration-images/a/b/c.png?token=short",
    ),
  ).toBe(false);
  expect(isPrivateInspirationUrl("https://files.example/storage/v1/object/sign/post-inspiration-images/a/b/c.png")).toBe(
    false,
  );
  expect(isPrivateInspirationUrl("not a url")).toBe(false);
});
