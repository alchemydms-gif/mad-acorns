import { readFileSync, statSync } from "node:fs";
import sharp from "sharp";
import { expect, test } from "vitest";
import { fullLogo, headerLogo, ogImage } from "./brand-logo";

test("the shipped logo is cut out, and the header file stays small", async () => {
  expect(statSync(`public${headerLogo.src}`).size).toBeLessThan(50_000);

  const header = await sharp(`public${headerLogo.src}`).metadata();
  expect(header.width).toBe(headerLogo.width);
  expect(header.height).toBe(headerLogo.height);
  expect(header.hasAlpha).toBe(true);

  const { data, info } = await sharp(`public${fullLogo.src}`)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(info.width).toBe(fullLogo.width);
  expect(info.height).toBe(fullLogo.height);
  expect(data[3]).toBe(0);

  let opaqueWhite = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 240 && data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245) opaqueWhite += 1;
  }
  expect(opaqueWhite).toBeGreaterThan(40);

  const og = await sharp(`public${ogImage.path}`).metadata();
  expect(og.width).toBe(ogImage.width);
  expect(og.height).toBe(ogImage.height);

  const ico = readFileSync("src/app/favicon.ico");
  expect(ico.readUInt16LE(0)).toBe(0);
  expect(ico.readUInt16LE(2)).toBe(1);
  expect(ico.readUInt16LE(4)).toBe(3);
  expect(ico[6]).toBe(16);
  expect(ico[6 + 16]).toBe(32);
  expect(ico[6 + 32]).toBe(48);
});
