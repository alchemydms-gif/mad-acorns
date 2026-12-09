import { expect, test } from "vitest";
import { PLATFORMS } from "@/lib/handles";
import { postedCaptionText } from "@/lib/post-view";
import { shareClipboardText } from "@/lib/share-post";
import {
  HOW_TO_POST,
  HOW_TO_POST_FALLBACK,
  X_LENGTH_NOTE,
  X_POST_LIMIT,
  howToPost,
  intentPostHref,
  postingCopy,
  postingLength,
  splitTrailingHashtags,
  xTrimNote,
} from "@/lib/posting-copy";

test("hashtags split cleanly from the end of a caption", () => {
  expect(splitTrailingHashtags("Wear gloves.\n\n#hotsauce #canning")).toEqual({
    caption: "Wear gloves.",
    hashtags: ["#hotsauce", "#canning"],
  });
  expect(splitTrailingHashtags("Wear gloves. #hotsauce #canning")).toEqual({
    caption: "Wear gloves.",
    hashtags: ["#hotsauce", "#canning"],
  });
  expect(splitTrailingHashtags("Hello\n#hotsauce\n\n#canning")).toEqual({
    caption: "Hello",
    hashtags: ["#hotsauce", "#canning"],
  });
  expect(splitTrailingHashtags("#hotsauce #canning")).toEqual({
    caption: "",
    hashtags: ["#hotsauce", "#canning"],
  });
  expect(splitTrailingHashtags("Love this #hotsauce day")).toEqual({
    caption: "Love this #hotsauce day",
    hashtags: [],
  });
  expect(splitTrailingHashtags("See https://example.com/a?b=1&c=2#top")).toEqual({
    caption: "See https://example.com/a?b=1&c=2#top",
    hashtags: [],
  });
  expect(splitTrailingHashtags("Hot 🌶️ & fun\r\n#sale")).toEqual({
    caption: "Hot 🌶️ & fun",
    hashtags: ["#sale"],
  });
  expect(splitTrailingHashtags("Hello not-a-tag")).toEqual({
    caption: "Hello not-a-tag",
    hashtags: [],
  });
  expect(splitTrailingHashtags("   ")).toEqual({ caption: "", hashtags: [] });
});

test("the three copy texts keep the caption, hashtags, and alt text apart", () => {
  const stored = postingCopy({
    caption: "Gloves on 🌶️\nCost is $5 & up.\n\n#hotsauce #canning",
    hashtags: ["#hotsauce", "not-a-tag", "#canning", "#hotsauce"],
    altText: "  A red jar.  ",
  });
  expect(stored).toEqual({
    caption: "Gloves on 🌶️\nCost is $5 & up.",
    hashtags: "#hotsauce #canning",
    altText: "A red jar.",
  });

  const splitOnly = postingCopy({
    caption: "Gloves on 🌶️\n\n#hotsauce #canning",
    hashtags: [],
    altText: "",
  });
  expect(splitOnly.caption).toBe("Gloves on 🌶️");
  expect(splitOnly.hashtags).toBe("#hotsauce #canning");
  expect(splitOnly.altText).toBe("");

  const extra = postingCopy({
    caption: "Hello #fresh",
    hashtags: ["#hotsauce"],
    altText: "A jar.",
  });
  expect(extra.caption).toBe("Hello");
  expect(extra.hashtags).toBe("#hotsauce #fresh");
  expect(extra.altText).toBe("A jar.");
});

test("X and Threads links encode the posted text, including a post over 280 characters", () => {
  const caption = "Hot sauce 🌶️\nCost is $5 & up";
  const hashtags = ["#hotsauce"];
  const posted = shareClipboardText({ platform: "X", caption, hashtags });
  expect(posted).toBe(postedCaptionText("X", caption, hashtags));
  expect(posted).toBe(`${caption}\n\n#hotsauce`);
  expect(posted).toContain("\n");
  expect(posted).toContain("#");
  expect(posted).toContain("&");
  expect(posted).toContain("🌶️");

  const xHref = intentPostHref("X", posted);
  const threadsHref = intentPostHref("Threads", postedCaptionText("Threads", caption, hashtags));
  expect(xHref).toBe(`https://x.com/intent/post?text=${encodeURIComponent(posted)}`);
  expect(threadsHref).toBe(`https://www.threads.net/intent/post?text=${encodeURIComponent(posted)}`);
  expect(xHref).not.toContain("🌶️");
  expect(xHref).not.toContain("\n");
  expect(xHref.split("?text=")[1]).not.toContain("&");
  expect(xHref.split("?text=")[1]).not.toContain("#");
  expect(new URL(xHref).searchParams.get("text")).toBe(posted);
  expect(new URL(threadsHref).searchParams.get("text")).toBe(posted);
  expect(xTrimNote(posted)).toBe("");

  const urlText = "See https://example.com/a?b=1&c=2#top";
  const urlHref = intentPostHref("Threads", urlText);
  expect(urlHref).toBe(`https://www.threads.net/intent/post?text=${encodeURIComponent(urlText)}`);
  expect(new URL(urlHref).searchParams.get("text")).toBe(urlText);

  const exact = "a".repeat(X_POST_LIMIT);
  const mark = "🔥";
  const over = `${"a".repeat(X_POST_LIMIT - postingLength(mark) + 1)}${mark}`;
  expect(postingLength(exact)).toBe(280);
  expect(postingLength(over)).toBe(281);
  expect(over.endsWith(mark)).toBe(true);
  expect(xTrimNote(exact)).toBe("");
  expect(xTrimNote(over)).toBe(X_LENGTH_NOTE);
  const longHref = intentPostHref("X", over);
  expect(new URL(longHref).searchParams.get("text")).toBe(over);
  expect(longHref.startsWith("https://x.com/intent/post?text=")).toBe(true);
});

test("how to post is one line per platform, with a plain fallback", () => {
  expect(howToPost("Instagram")).toBe(HOW_TO_POST.Instagram);
  expect(howToPost("TikTok")).toBe("TikTok: Share the picture, paste the caption, add alt text under More options.");
  expect(howToPost("X")).toBe("X: Tap Post on X, attach the picture, add alt text with +Alt.");
  expect(howToPost("Threads")).toBe(
    "Threads: Tap Post on Threads, attach the picture, add alt text from the picture's ••• menu.",
  );
  expect(howToPost("Facebook")).toBe(
    "Facebook: Share the picture, paste the caption, edit alt text from the photo's options.",
  );
  expect(howToPost("LinkedIn")).toContain("ALT");
  expect(howToPost("YouTube Shorts")).toContain("title");
  expect(howToPost("Pinterest")).toContain("More options");
  expect(howToPost("Bluesky")).toContain("ALT");
  for (const platform of PLATFORMS) {
    const line = howToPost(platform);
    expect(line.startsWith(`${platform}:`)).toBe(true);
    expect(line).toBe(HOW_TO_POST[platform]);
    expect(line.includes("\n")).toBe(false);
  }
  expect(howToPost("MySpace")).toBe(`MySpace: ${HOW_TO_POST_FALLBACK}`);
  expect(howToPost("  ")).toBe(HOW_TO_POST_FALLBACK);
});
