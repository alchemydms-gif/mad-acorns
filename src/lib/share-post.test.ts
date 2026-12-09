import { expect, test } from "vitest";
import { SHARE_FAILED, postedCaptionText } from "@/lib/post-view";
import {
  beginShare,
  isJpeg,
  jpegBlob,
  prepareShareBlob,
  shareClipboardText,
  shareFile,
  shareFileName,
  shareFilesSupported,
  shareSheetOutcome,
  shareTapResult,
} from "@/lib/share-post";

const signed = "https://files.example/storage/v1/object/sign/post-draft-images/a/b/picture.jpg?token=short";

function jpegFile(name = "dave-grows-2026-12-09.jpg") {
  return new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], name, { type: "image/jpeg" });
}

test("file sharing is offered only when the browser can share a file", () => {
  expect(
    shareFilesSupported({
      share: async () => undefined,
      canShare: (data) => Array.isArray(data?.files) && data.files.length === 1 && data.files[0]?.type === "image/jpeg",
    }),
  ).toBe(true);
  expect(shareFilesSupported({ share: async () => undefined, canShare: () => false })).toBe(false);
  expect(shareFilesSupported({})).toBe(false);
  expect(
    shareFilesSupported({
      share: async () => undefined,
      canShare: () => {
        throw new Error("unsupported");
      },
    }),
  ).toBe(false);
});

test("each handle's clipboard text is the caption that handle would post", () => {
  const caption = "Wear gloves when you bottle the hot sauce.";
  const instagram = shareClipboardText({ platform: "Instagram", caption, hashtags: ["#hotsauce", "#canning"] });
  const threads = shareClipboardText({ platform: "Threads", caption, hashtags: ["#hotsauce"] });
  const shorts = shareClipboardText({ platform: "YouTube Shorts", caption, hashtags: ["#hotsauce", "#canning"] });
  const plain = shareClipboardText({ platform: "X", caption, hashtags: ["not-a-tag", "#hotsauce"] });

  expect(instagram).toBe(`${caption}\n\n#hotsauce #canning`);
  expect(threads).toBe(`${caption}\n\n#hotsauce`);
  expect(shorts).toBe(caption);
  expect(shorts).not.toContain("#");
  expect(plain).toBe(`${caption}\n\n#hotsauce`);
  expect(instagram).not.toBe(shorts);
  expect(instagram).toBe(postedCaptionText("Instagram", caption, ["#hotsauce", "#canning"]));
  expect(shorts).toBe(postedCaptionText("YouTube Shorts", caption, ["#hotsauce", "#canning"]));
  expect(shareClipboardText({ platform: "Instagram", caption: "", hashtags: ["#hotsauce"] })).toBe("#hotsauce");
});

test("the shared file is a jpeg named for the handle and the day", () => {
  const file = shareFile(new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/png" }), "@Dave.Grows", new Date(2026, 11, 9, 23, 30));
  expect(file.name).toBe("dave-grows-2026-12-09.jpg");
  expect(file.type).toBe("image/jpeg");
  expect(shareFileName("   ", new Date(2026, 0, 2))).toBe("post-2026-01-02.jpg");
  expect(shareFileName("../@dave", new Date(2026, 0, 2))).toBe("dave-2026-01-02.jpg");
});

test("a cancelled share sheet stays quiet and any other error asks for the fallback", async () => {
  const file = jpegFile();
  const cancelled = beginShare({
    file,
    text: "Hi\n\n#hotsauce",
    writeClipboard: async () => undefined,
    share: async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    },
  });
  expect(await shareTapResult(cancelled)).toEqual({ kind: "cancelled", toast: "copied" });

  const failed = beginShare({
    file,
    text: "Hi",
    writeClipboard: async () => {
      throw new Error("denied");
    },
    share: () => {
      throw new DOMException("not allowed", "NotAllowedError");
    },
  });
  expect(await shareTapResult(failed)).toEqual({
    kind: "failed",
    toast: "clipboard-failed",
    message: SHARE_FAILED,
  });
  expect(shareSheetOutcome(new DOMException("abort", "AbortError"))).toBe("cancelled");
  expect(shareSheetOutcome({ name: "AbortError" })).toBe("cancelled");
  expect(shareSheetOutcome(new Error("boom"))).toBe("failed");
});

test("clipboard and share both start in the tap, and a clipboard failure still shares", async () => {
  const order: string[] = [];
  let releaseClipboard: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    releaseClipboard = resolve;
  });
  const file = jpegFile();
  const pending = beginShare({
    file,
    text: "Wear gloves when you bottle the hot sauce.\n\n#hotsauce",
    writeClipboard: (text) => {
      order.push(`clip:${text}`);
      return gate;
    },
    share: (data) => {
      order.push("share");
      expect(data.files).toHaveLength(1);
      expect(data.files[0]).toBe(file);
      expect(data.files[0]?.type).toBe("image/jpeg");
      return Promise.resolve();
    },
  });
  expect(order).toEqual(["clip:Wear gloves when you bottle the hot sauce.\n\n#hotsauce", "share"]);
  releaseClipboard?.();
  expect(await shareTapResult(pending)).toEqual({ kind: "shared", toast: "copied" });

  const denied = beginShare({
    file,
    text: "Still the caption.",
    writeClipboard: () => Promise.reject(new Error("denied")),
    share: async (data) => {
      expect(data.files).toHaveLength(1);
    },
  });
  expect(await shareTapResult(denied)).toEqual({ kind: "shared", toast: "clipboard-failed" });
});

test("a finished jpeg is reused and a public picture URL is not fetched", async () => {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  expect(isJpeg(bytes)).toBe(true);
  const blob = await jpegBlob(new Blob([bytes], { type: "image/png" }));
  expect(blob.type).toBe("image/jpeg");
  expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);

  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(bytes, { status: 200 });
  }) as typeof fetch;
  try {
    const prepared = await prepareShareBlob(signed);
    expect(prepared.type).toBe("image/jpeg");
    expect(calls).toEqual([signed]);
    await expect(
      prepareShareBlob("https://files.example/storage/v1/object/public/post-draft-images/a/b/picture.jpg"),
    ).rejects.toThrow("picture");
    expect(calls).toEqual([signed]);
  } finally {
    globalThis.fetch = original;
  }
});
