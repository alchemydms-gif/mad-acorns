import type { Metadata } from "next";
import { ogImage } from "@/lib/brand-logo";

export const siteName = "MadAcorns";
export const siteDescription = "Private family workspaces for AI social posts.";

/** Used when NEXT_PUBLIC_SITE_URL is empty. Link previews need a public origin. */
export const defaultSiteUrl = "https://www.madacorns.com";

export function metadataBaseUrl(configured: string | null | undefined): URL {
  const raw = configured?.trim() ?? "";
  if (!raw) return new URL(defaultSiteUrl);
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("NEXT_PUBLIC_SITE_URL must be an http(s) address");
  }
  return new URL(url.origin);
}

export function siteMetadata(configured: string | null | undefined): Metadata {
  return {
    metadataBase: metadataBaseUrl(configured),
    title: siteName,
    description: siteDescription,
    openGraph: {
      title: siteName,
      description: siteDescription,
      siteName,
      type: "website",
      url: "/",
      images: [
        {
          url: ogImage.path,
          width: ogImage.width,
          height: ogImage.height,
          alt: ogImage.alt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: siteName,
      description: siteDescription,
      images: [ogImage.path],
    },
    icons: {
      icon: [
        { url: "/brand/icon-32.png", sizes: "32x32", type: "image/png" },
        { url: "/brand/icon-48.png", sizes: "48x48", type: "image/png" },
      ],
      apple: [{ url: "/brand/apple-icon.png", sizes: "180x180", type: "image/png" }],
    },
  };
}
