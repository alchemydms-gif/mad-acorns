// Caption length, hashtag norms, and picture aspect ratio, per platform.
// Lengths and ratios that docs/requirements.md states are taken from that table.
// Where it gives no number, the value is a conservative mainstream default.
// The caption compiler and the picture prompt both read this file. It does not call a model.

import { PICTURE_ASPECT_RATIOS, POST_TYPES } from "@/lib/brief-schema";
import { PLATFORMS, type Platform } from "@/lib/handles";

type PostType = (typeof POST_TYPES)[number];

export type CaptionNorm = {
  captionCharacters: number;
  hashtags: string;
  extra: string;
};

// Instagram 2,200 and about 30 hashtags, X 280, Threads 500, Bluesky 300,
// LinkedIn 3,000, YouTube Shorts title about 100, and Pinterest title 100 /
// description 500 are from the requirements table. Hashtag counts below the
// platform maximum, and the lengths the table does not number, are defaults.
export const PLATFORM_CAPTION_NORMS: Record<Platform, CaptionNorm> = {
  Instagram: {
    captionCharacters: 2200,
    hashtags: "Use at most 5 hashtags, at the end. The platform allows about 30.",
    extra: "",
  },
  Threads: {
    captionCharacters: 500,
    hashtags: "Use at most 1 hashtag.",
    extra: "",
  },
  Facebook: {
    captionCharacters: 500,
    hashtags: "Use at most 2 hashtags.",
    extra: "",
  },
  TikTok: {
    captionCharacters: 2200,
    hashtags: "Use at most 4 hashtags in the caption.",
    extra: "The first line is the hook.",
  },
  X: {
    captionCharacters: 280,
    hashtags: "Use at most 2 hashtags, and keep them inside the character limit.",
    extra: "",
  },
  Pinterest: {
    captionCharacters: 500,
    hashtags: "Use at most 3 hashtags in the description.",
    extra: "Also write a title of at most 100 characters.",
  },
  Bluesky: {
    captionCharacters: 300,
    hashtags: "Use at most 1 hashtag, inside the character limit.",
    extra: "",
  },
  "YouTube Shorts": {
    captionCharacters: 100,
    hashtags: "Do not use hashtags. This text is the title.",
    extra: "",
  },
  LinkedIn: {
    captionCharacters: 3000,
    hashtags: "Use at most 3 hashtags, at the end.",
    extra: "",
  },
};

export const FALLBACK_CAPTION_NORM: CaptionNorm = {
  captionCharacters: 280,
  hashtags: "Use at most 2 hashtags, inside the character limit.",
  extra: "",
};

// Ratios named in the requirements table: Instagram and Facebook 9:16, 4:5, 1:1;
// TikTok and YouTube Shorts 9:16; X 16:9 and 1:1; Threads 4:5 and 1:1;
// Pinterest 2:3; LinkedIn 1:1 and 4:5. Bluesky is described as flexible, so 1:1.
// Story uses 9:16 only where that ratio is listed for the platform.
// A pin on Pinterest is 2:3. A pin elsewhere uses that platform's feed ratio.
const feed = (single: string, story: string, pin: string): Record<PostType, string> => ({
  "Single image": single,
  Carousel: single,
  "Text post": "1:1",
  "Quote or stat card": "1:1",
  Story: story,
  Meme: "1:1",
  Pin: pin,
});

const square = (ratio: string): Record<PostType, string> => feed(ratio, ratio, ratio);

export const PLATFORM_ASPECT_RATIOS: Record<Platform, Record<PostType, string>> = {
  Instagram: feed("4:5", "9:16", "4:5"),
  Threads: feed("4:5", "4:5", "4:5"),
  Facebook: feed("4:5", "9:16", "4:5"),
  TikTok: square("9:16"),
  X: {
    "Single image": "16:9",
    Carousel: "1:1",
    "Text post": "16:9",
    "Quote or stat card": "1:1",
    Story: "1:1",
    Meme: "1:1",
    Pin: "16:9",
  },
  Pinterest: square("2:3"),
  Bluesky: square("1:1"),
  "YouTube Shorts": square("9:16"),
  LinkedIn: {
    "Single image": "1:1",
    Carousel: "4:5",
    "Text post": "1:1",
    "Quote or stat card": "1:1",
    Story: "4:5",
    Meme: "1:1",
    Pin: "4:5",
  },
};

export const FALLBACK_ASPECT_RATIO = "1:1";

// Trailing marker on a stored picture prompt. The model is told not to write it.
export const ASPECT_RATIO_MARK = "Aspect ratio: ";

export function captionNorm(platform: string): CaptionNorm {
  if ((PLATFORMS as readonly string[]).includes(platform)) {
    return PLATFORM_CAPTION_NORMS[platform as Platform];
  }
  return FALLBACK_CAPTION_NORM;
}

export function aspectRatio(platform: string, postType: string): string {
  if (!(PLATFORMS as readonly string[]).includes(platform)) return FALLBACK_ASPECT_RATIO;
  const row = PLATFORM_ASPECT_RATIOS[platform as Platform];
  if (!(POST_TYPES as readonly string[]).includes(postType)) return FALLBACK_ASPECT_RATIO;
  return row[postType as PostType] || FALLBACK_ASPECT_RATIO;
}

// One picture per post. A saved choice wins. Otherwise the first selected
// handle's ratio for this post type. No handle, or an unknown one, is 1:1.
export function pictureAspectRatio(input: {
  imageAspectRatio?: string | null;
  handles?: readonly { platform: string }[];
  postType?: string;
}): string {
  const chosen = (input.imageAspectRatio ?? "").trim();
  if ((PICTURE_ASPECT_RATIOS as readonly string[]).includes(chosen)) return chosen;
  const platform = input.handles?.[0]?.platform ?? "";
  return aspectRatio(platform, input.postType ?? "");
}

export function composeImagePrompt(stored: string, ratio: string): string {
  const text = stored.replace(/\s+/g, " ").trim();
  const at = text.lastIndexOf(ASPECT_RATIO_MARK);
  const tail = at >= 0 ? text.slice(at + ASPECT_RATIO_MARK.length) : "";
  const body = at >= 0 && tail.length <= 200 ? text.slice(0, at).trim() : text;
  if (!body) return "";
  const shape = pictureAspectRatio({ imageAspectRatio: ratio });
  return `${body} ${ASPECT_RATIO_MARK}${shape}`;
}
