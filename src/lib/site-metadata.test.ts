import { expect, test } from "vitest";
import { defaultSiteUrl, metadataBaseUrl, siteMetadata } from "./site-metadata";

test("link previews use the public site when no site URL is set", () => {
  expect(metadataBaseUrl(undefined).origin).toBe(defaultSiteUrl);
  expect(metadataBaseUrl("  ").origin).toBe(defaultSiteUrl);
  expect(metadataBaseUrl("https://www.madacorns.com/ignored").origin).toBe(defaultSiteUrl);
  expect(metadataBaseUrl("http://127.0.0.1:3000").origin).toBe("http://127.0.0.1:3000");
  expect(() => metadataBaseUrl("not a url")).toThrow();
  expect(() => metadataBaseUrl("ftp://www.madacorns.com")).toThrow();
});

test("the share card points at the MadAcorns preview image", () => {
  const metadata = siteMetadata("");
  const base = metadata.metadataBase;
  expect(base instanceof URL ? base.href : base).toBe("https://www.madacorns.com/");
  expect(metadata.openGraph).toMatchObject({
    title: "MadAcorns",
    url: "/",
    images: [{ url: "/brand/og.png", width: 1200, height: 630, alt: "MadAcorns" }],
  });
  expect(metadata.twitter).toMatchObject({
    card: "summary_large_image",
    images: ["/brand/og.png"],
  });
  expect(metadata.icons).toMatchObject({
    apple: [{ url: "/brand/apple-icon.png", sizes: "180x180" }],
  });
});
