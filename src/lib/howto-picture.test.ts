import sharp from "sharp";
import { expect, test } from "vitest";
import { howtoPictureDataUrl, howtoPictureEnabled } from "./howto-picture";

test("the practice picture stays off unless the How-to screenshot flag is set", () => {
  expect(howtoPictureEnabled({ NODE_ENV: "development" })).toBe(false);
  expect(howtoPictureEnabled({ NODE_ENV: "production", MAD_ACORNS_HOWTO_PICTURE: "1" })).toBe(false);
  expect(howtoPictureDataUrl({ NODE_ENV: "test" })).toBeNull();
});

test("the How-to flag returns the picnic jpeg", async () => {
  const url = howtoPictureDataUrl({ NODE_ENV: "development", MAD_ACORNS_HOWTO_PICTURE: "1" });
  expect(url?.startsWith("data:image/jpeg;base64,")).toBe(true);
  const bytes = Buffer.from(url?.split(",")[1] ?? "", "base64");
  const meta = await sharp(bytes).metadata();
  expect(meta.format).toBe("jpeg");
  expect(meta.width).toBe(1080);
  expect(bytes[0]).toBe(0xff);
  expect(bytes[1]).toBe(0xd8);
});
