// Separate copy text, X and Threads links, and the one-line how to post.
// Hashtags are stored on the handle. This also splits a trailing run off the
// caption when they are not, so Copy caption stays plain text.
// No platform API and no model call.

import { PLATFORMS, type Platform } from "@/lib/handles";

const HASHTAG = /^#[\p{L}\p{N}_]+$/u;
const TRAILING_TAGS = /(?:\s+#[\p{L}\p{N}_]+)+\s*$/u;

export const X_POST_URL = "https://x.com/intent/post";
export const THREADS_POST_URL = "https://www.threads.net/intent/post";
export const X_POST_LIMIT = 280;
export const X_LENGTH_NOTE = "X allows 280 characters; trim it there.";
export const ATTACH_PICTURE_HINT = "Attach the picture yourself (use Share or Download first).";

export type PostingPieces = {
  caption: string;
  hashtags: string;
  altText: string;
};

// Code points, the same count the caption counter uses.
export function postingLength(text: string): number {
  return Array.from(text).length;
}

export function splitTrailingHashtags(caption: string): { caption: string; hashtags: string[] } {
  const normalized = caption.replace(/\r\n/g, "\n").trim();
  if (!normalized) return { caption: "", hashtags: [] };
  const lines = normalized.split("\n");
  const tags: string[] = [];
  while (lines.length > 0) {
    const trimmed = (lines[lines.length - 1] ?? "").trim();
    if (!trimmed) {
      lines.pop();
      continue;
    }
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.every((word) => HASHTAG.test(word))) {
      tags.unshift(...words);
      lines.pop();
      continue;
    }
    break;
  }
  if (lines.length > 0) {
    const index = lines.length - 1;
    const line = lines[index] ?? "";
    const match = TRAILING_TAGS.exec(line);
    if (match) {
      const peeled = match[0].trim().split(/\s+/).filter((word) => HASHTAG.test(word));
      if (peeled.length > 0) {
        lines[index] = line.slice(0, match.index).trimEnd();
        tags.unshift(...peeled);
      }
    }
  }
  return { caption: lines.join("\n").trim(), hashtags: tags };
}

function uniqueTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tag of tags) {
    const trimmed = tag.trim();
    if (!HASHTAG.test(trimmed)) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

// Caption text only, hashtags space-separated, and alt text.
// Stored hashtags win. A trailing run is still removed from the caption,
// and any extra tags in that run are kept after the stored ones.
export function postingCopy(input: { caption: string; hashtags?: readonly string[]; altText?: string }): PostingPieces {
  const split = splitTrailingHashtags(input.caption);
  const stored = uniqueTags(input.hashtags ?? []);
  const tags = stored.length > 0 ? uniqueTags([...stored, ...split.hashtags]) : split.hashtags;
  return {
    caption: split.caption,
    hashtags: tags.join(" "),
    altText: (input.altText ?? "").trim(),
  };
}

export function intentPostHref(platform: "X" | "Threads", text: string): string {
  const base = platform === "X" ? X_POST_URL : THREADS_POST_URL;
  return `${base}?text=${encodeURIComponent(text)}`;
}

export function xTrimNote(text: string): string {
  return postingLength(text) > X_POST_LIMIT ? X_LENGTH_NOTE : "";
}

// Checked against public help in December 2026. Instagram's phone apps still
// say Advanced settings; some versions say More options or Accessibility.
// TikTok's help says More options, then Add alternative text, for photo posts.
// X's apps use +ALT. Threads help says More on the picture, which is the ••• menu.
// Facebook, LinkedIn, Pinterest, and Bluesky follow their help or current guides.
// YouTube Shorts has no alt text field on the picture.
export const HOW_TO_POST: Record<Platform, string> = {
  Instagram: "Instagram: Share the picture, paste the caption, add alt text under Advanced settings.",
  TikTok: "TikTok: Share the picture, paste the caption, add alt text under More options.",
  X: "X: Tap Post on X, attach the picture, add alt text with +Alt.",
  Threads: "Threads: Tap Post on Threads, attach the picture, add alt text from the picture's ••• menu.",
  Facebook: "Facebook: Share the picture, paste the caption, edit alt text from the photo's options.",
  LinkedIn: "LinkedIn: Share the picture, paste the caption, add alt text with ALT.",
  "YouTube Shorts": "YouTube Shorts: Share the picture, paste the title. Shorts has no alt text field.",
  Pinterest: "Pinterest: Share the picture, paste the description, add alt text under More options.",
  Bluesky: "Bluesky: Share the picture, paste the caption, add alt text with ALT.",
};

export const HOW_TO_POST_FALLBACK = "Share the picture, paste the caption, and add alt text if that app has a place for it.";

export function howToPost(platform: string): string {
  if ((PLATFORMS as readonly string[]).includes(platform)) return HOW_TO_POST[platform as Platform];
  const name = platform.trim();
  return name ? `${name}: ${HOW_TO_POST_FALLBACK}` : HOW_TO_POST_FALLBACK;
}
