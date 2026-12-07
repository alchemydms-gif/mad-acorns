import sharp from "sharp";
import { expect, test } from "vitest";
import {
  LOGO_MAX_BYTES,
  LOGO_READ_MESSAGE,
  LOGO_SIZE_MESSAGE,
  LOGO_SVG_MESSAGE,
  LOGO_TYPE_MESSAGE,
  logoDeleteWarning,
} from "@/lib/logo-copy";
import { isPngMagic, prepareLogoPng } from "@/lib/logo-file";

const sentinel = "MADACORNS_SCRIPT_SENTINEL";

const scriptSvg = Buffer.from(
  `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="64" height="32" viewBox="0 0 64 32">
  <rect width="32" height="32" fill="#123456"/>
  <script><![CDATA[${sentinel}]]></script>
  <image xlink:href="https://example.com/evil.png" href="https://example.com/evil.png" width="8" height="8"/>
</svg>`,
);

const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("an SVG becomes a transparent PNG and a script does not survive", async () => {
  const prepared = await prepareLogoPng(new Uint8Array(scriptSvg));
  expect(isPngMagic(prepared.bytes)).toBe(true);
  expect(prepared.width).toBe(1024);
  expect(prepared.height).toBe(512);
  const png = Buffer.from(prepared.bytes);
  expect(png.includes(sentinel)).toBe(false);
  expect(png.includes("<script")).toBe(false);
  expect(png.includes("https://example.com")).toBe(false);
  expect(png.includes("<svg")).toBe(false);
  const raw = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  expect(raw.info.channels).toBe(4);
  expect(raw.data[3]).toBeGreaterThan(200);
  expect(raw.data[(raw.info.width - 1) * 4 + 3]).toBe(0);
});

test("a PNG is checked from its bytes and is not enlarged", async () => {
  const prepared = await prepareLogoPng(new Uint8Array(tinyPng));
  expect(prepared.width).toBe(1);
  expect(prepared.height).toBe(1);
  expect(isPngMagic(prepared.bytes)).toBe(true);
  expect(prepared.bytes.byteLength).toBeLessThanOrEqual(LOGO_MAX_BYTES);
});

test("a wide PNG is shrunk to the long-side cap", async () => {
  const wide = await sharp({
    create: { width: 3000, height: 10, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.5 } },
  })
    .png()
    .toBuffer();
  const prepared = await prepareLogoPng(new Uint8Array(wide));
  expect(prepared.width).toBe(2048);
  expect(prepared.height).toBeLessThan(10);
  expect(Math.max(prepared.width, prepared.height)).toBeLessThanOrEqual(2048);
});

test("rejects files that are not a PNG or an SVG", async () => {
  await expect(prepareLogoPng(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).rejects.toThrow(LOGO_TYPE_MESSAGE);
  await expect(prepareLogoPng(Buffer.from("GIF89a"))).rejects.toThrow(LOGO_TYPE_MESSAGE);
  await expect(prepareLogoPng(Buffer.from("<html><script>alert(1)</script></html>"))).rejects.toThrow(LOGO_TYPE_MESSAGE);
  await expect(prepareLogoPng(Buffer.from("not a picture"))).rejects.toThrow(LOGO_TYPE_MESSAGE);
  await expect(prepareLogoPng(new Uint8Array())).rejects.toThrow("Choose a logo file first.");
  const huge = new Uint8Array(LOGO_MAX_BYTES + 1);
  huge.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  await expect(prepareLogoPng(huge)).rejects.toThrow(LOGO_SIZE_MESSAGE);
});

test("rejects an SVG that declares outside entities, and a broken PNG", async () => {
  const entity = Buffer.from(
    `<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&xxe;</svg>`,
  );
  await expect(prepareLogoPng(entity)).rejects.toThrow(LOGO_SVG_MESSAGE);
  const broken = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  await expect(prepareLogoPng(broken)).rejects.toThrow(LOGO_READ_MESSAGE);
});

test("the remove warning names the handles that use the logo", () => {
  expect(logoDeleteWarning("Garden mark", [])).toBe("This removes Garden mark. The file is deleted.");
  expect(logoDeleteWarning("Garden mark", ["@dave.grows"])).toContain("usual logo for @dave.grows");
  expect(logoDeleteWarning("Garden mark", ["@dave.grows"])).toContain("clears that choice");
  expect(logoDeleteWarning("Garden mark", ["@dave.grows", "@backyardheat"])).toContain(
    "@dave.grows and @backyardheat",
  );
  expect(logoDeleteWarning("Garden mark", ["@a", "@b", "@c"])).toContain("those choices");
});
