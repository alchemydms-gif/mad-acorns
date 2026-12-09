import { Buffer } from "node:buffer";
import { expect, test } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { GenerateRequest, GenerateResult } from "@/lib/ai/gateway";
import { parseCreativeBrief } from "@/lib/brief-schema";
import { makePost, redoCaptionPiece } from "@/lib/make-post";
import { PHOTO_NOTE_PLACEHOLDER, buildPhotoStartBrief } from "@/lib/photo-start";
import { compilePhotoStartCaption } from "@/lib/photo-caption";
import { loadUserPhotoBytes, loadVersionOnePhoto } from "@/lib/user-photo-store";
import { DRAFT_PHOTO_MISSING, shrunkPathForOriginal } from "@/lib/user-photo";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const postInputId = "33333333-3333-4333-8333-333333333333";
const ideaId = "11111111-1111-4111-8111-111111111111";
const handleId = "22222222-2222-4222-8222-222222222222";
const watchId = "44444444-4444-4444-8444-444444444444";
const bridgeId = "55555555-5555-4555-8555-555555555555";

const watchOriginal = `${workspaceId}/${postInputId}/${watchId}.jpg`;
const bridgeOriginal = `${workspaceId}/${postInputId}/${bridgeId}.jpg`;
const watchShrunk = shrunkPathForOriginal(watchOriginal) ?? "";
const bridgeShrunk = shrunkPathForOriginal(bridgeOriginal) ?? "";
const watchDraft = `${workspaceId}/66666666-6666-4666-8666-666666666666/picture.jpg`;
const bridgeDraft = `${workspaceId}/77777777-7777-4777-8777-777777777777/picture.jpg`;

const watchJpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0x11, 0xd9]);
const bridgeJpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0x22, 0xd9]);

function encoded(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function briefFor(note: string, originalPath: string, shrunkPath: string, fileName: string) {
  const parsed = parseCreativeBrief(
    buildPhotoStartBrief({
      ideaId,
      note,
      handles: [
        {
          id: handleId,
          name: "fantastic_nature-now",
          platform: "Instagram",
          learnedStyle: "Short and warm.",
          wordsToAvoid: [],
        },
      ],
      photo: {
        kind: "upload",
        fileName,
        shrunkPath,
        originalPath,
        originalBucket: "post-photo-originals",
        inspirationId: null,
      },
      tones: ["Warm"],
    }),
  );
  if (!parsed) throw new Error("photo brief did not parse");
  return parsed;
}

function reply(text: string): GenerateResult {
  return {
    generationId: "88888888-8888-4888-8888-888888888888",
    modelId: "anthropic/claude-sonnet-5.5",
    reply: text,
    inputTokens: 4,
    outputTokens: 8,
    imageCount: null,
    costUsd: 0.02,
  };
}

function storageClient(files: Map<string, Uint8Array>, originals: Map<string, { workspace_id: string; path: string }>): SupabaseClient {
  return {
    from(table: string) {
      return {
        select() {
          return {
            eq(_column: string, value: string) {
              return {
                maybeSingle: async () => {
                  if (table !== "post_photo_originals") return { data: null, error: null };
                  const row = originals.get(value);
                  return { data: row ?? null, error: null };
                },
              };
            },
          };
        },
      };
    },
    storage: {
      from(bucket: string) {
        return {
          download: async (path: string) => {
            const bytes = files.get(`${bucket}:${path}`);
            if (!bytes) return { data: null, error: { message: "missing" } };
            const copy = new ArrayBuffer(bytes.byteLength);
            new Uint8Array(copy).set(bytes);
            return { data: new Blob([copy]), error: null };
          },
        };
      },
    },
  } as unknown as SupabaseClient;
}

test("a photo-first caption keeps an earlier idea's words out of the prompt", () => {
  const brief = briefFor("Cute little puppy I saw this morning.", watchOriginal, watchShrunk, "watch.jpg");
  const leaked = {
    ...brief,
    idea: { ...brief.idea, title: "Tailgating with my daughter", hook: "Tailgating with my daughter" },
    angle: "There is a very large bridge, a lot of blue water, and a boat.",
    keyMessage: "Giants tailgate with my daughter",
    mustInclude: "parking lot",
    callToAction: "Show up before kickoff.",
    imagePrompt: "A stone-towered suspension bridge.",
    visualConcept: "A bridge over the water.",
  };
  const prompt = compilePhotoStartCaption(leaked, leaked.handles[0]!);
  expect(prompt).toContain("Cute little puppy I saw this morning.");
  expect(prompt).toContain("fantastic_nature-now");
  expect(prompt).toContain("Short and warm.");
  expect(prompt).not.toContain("Tailgating");
  expect(prompt).not.toContain("tailgate");
  expect(prompt).not.toContain("bridge");
  expect(prompt).not.toContain("boat");
  expect(prompt).not.toContain("parking lot");
  expect(prompt).not.toContain("kickoff");
  expect(prompt).not.toContain("Idea:");
  expect(prompt).not.toContain("Angle:");
  expect(prompt).not.toContain("Key message:");
});

test("an uploaded photo is read from its own shrunk file, not a client path that names another photo", async () => {
  const files = new Map<string, Uint8Array>([
    [`post-inspiration-images:${watchShrunk}`, watchJpeg],
    [`post-inspiration-images:${bridgeShrunk}`, bridgeJpeg],
    [`post-photo-originals:${watchOriginal}`, watchJpeg],
    [`post-photo-originals:${bridgeOriginal}`, bridgeJpeg],
    [`post-draft-images:${watchDraft}`, watchJpeg],
    [`post-draft-images:${bridgeDraft}`, bridgeJpeg],
  ]);
  const originals = new Map([
    [watchOriginal, { workspace_id: workspaceId, path: watchOriginal }],
    [bridgeOriginal, { workspace_id: workspaceId, path: bridgeOriginal }],
  ]);
  const supabase = storageClient(files, originals);

  const watch = await loadUserPhotoBytes(supabase, workspaceId, "user_photo", {
    kind: "upload",
    fileName: "watch.jpg",
    shrunkPath: bridgeShrunk,
    originalPath: watchOriginal,
    originalBucket: "post-photo-originals",
    inspirationId: null,
  });
  const bridge = await loadUserPhotoBytes(supabase, workspaceId, "user_photo", {
    kind: "upload",
    fileName: "bridge.jpg",
    shrunkPath: watchShrunk,
    originalPath: bridgeOriginal,
    originalBucket: "post-photo-originals",
    inspirationId: null,
  });
  if (!watch || "error" in watch || !bridge || "error" in bridge) throw new Error("photo load failed");
  expect(Buffer.from(watch.photo.bytes).equals(Buffer.from(watchJpeg))).toBe(true);
  expect(Buffer.from(bridge.photo.bytes).equals(Buffer.from(bridgeJpeg))).toBe(true);

  const firstDraft = await loadVersionOnePhoto(supabase, workspaceId, "user_photo", watchDraft);
  const secondDraft = await loadVersionOnePhoto(supabase, workspaceId, "user_photo", bridgeDraft);
  if (!firstDraft || "error" in firstDraft || !secondDraft || "error" in secondDraft) throw new Error("draft load failed");
  expect(firstDraft.image.base64).toBe(encoded(watchJpeg));
  expect(secondDraft.image.base64).toBe(encoded(bridgeJpeg));
  expect(firstDraft.image.base64).not.toBe(secondDraft.image.base64);
});

test("two photo posts in a row send each draft's picture and note to the caption and the alt text", async () => {
  const posts = [
    {
      note: "Cute little puppy I saw this morning.",
      fileName: "watch.jpg",
      bytes: watchJpeg,
      path: watchDraft,
      other: bridgeJpeg,
    },
    {
      note: "A stone bridge over the river.",
      fileName: "bridge.jpg",
      bytes: bridgeJpeg,
      path: bridgeDraft,
      other: watchJpeg,
    },
  ];
  for (const post of posts) {
    const sent: GenerateRequest[] = [];
    const made = await makePost({
      brief: briefFor(post.note, watchOriginal, bridgeShrunk, post.fileName),
      workspaceId,
      userId,
      userPhoto: {
        bytes: post.other,
        contentType: "image/jpeg",
        extension: "jpg",
        originalBucket: "post-photo-originals",
        originalPath: watchOriginal,
        fileName: "other.jpg",
        storedPath: "client/sent/the-wrong-photo.jpg",
      },
      readStagedPhoto: async () => ({
        image: { mediaType: "image/jpeg", base64: encoded(post.bytes) },
        path: post.path,
        fileName: post.fileName,
      }),
      generateImpl: async (request) => {
        sent.push(request);
        if (request.prompt.startsWith("Look at the attached picture.")) {
          return reply("A short sentence about the attached picture.");
        }
        return reply(
          JSON.stringify({
            caption: "CAPTION_WORD_ONLY from the model.",
            hashtags: ["#desk"],
            altText: "ALT_FROM_CAPTION_ONLY should not be copied.",
            onImageText: "",
            subject: "the picture",
          }),
        );
      },
      onCaption: async () => undefined,
      onImage: async (image) => {
        expect(Buffer.from(image.bytes).equals(Buffer.from(post.bytes))).toBe(true);
      },
    });
    expect(made.error).toBeNull();
    expect(made.complete).toBe(true);
    const caption = sent.find((request) => request.prompt.includes("Look at the attached photo"));
    const alt = sent.find((request) => request.prompt.startsWith("Look at the attached picture."));
    expect(caption?.images?.[0]?.base64).toBe(encoded(post.bytes));
    expect(alt?.images?.[0]?.base64).toBe(encoded(post.bytes));
    expect(caption?.images?.[0]?.base64).not.toBe(encoded(post.other));
    expect(caption?.prompt).toContain(`Note: ${post.note}`);
    expect(caption?.prompt).toContain(`Photo file: ${post.fileName}`);
    expect(caption?.prompt).toContain(`Photo path: ${post.path}`);
    expect(caption?.prompt).not.toContain(PHOTO_NOTE_PLACEHOLDER);
    expect(caption?.prompt).not.toContain("client/sent/the-wrong-photo.jpg");
    expect(alt?.prompt).toContain(`Photo file: ${post.fileName}`);
    expect(alt?.prompt).toContain(`Photo path: ${post.path}`);
    expect(alt?.prompt).toContain(post.note);
    expect(alt?.prompt).not.toContain("CAPTION_WORD_ONLY");
    expect(alt?.prompt).not.toContain("ALT_FROM_CAPTION_ONLY");
    expect(alt?.prompt).not.toContain(PHOTO_NOTE_PLACEHOLDER);
  }
});

test("an empty note is not the placeholder, and a missing draft photo is not sent", async () => {
  const sent: GenerateRequest[] = [];
  const empty = await makePost({
    brief: briefFor("", watchOriginal, watchShrunk, "watch.jpg"),
    workspaceId,
    userId,
    userPhoto: {
      bytes: watchJpeg,
      contentType: "image/jpeg",
      extension: "jpg",
      originalBucket: "post-photo-originals",
      originalPath: watchOriginal,
      fileName: "watch.jpg",
      storedPath: watchDraft,
    },
    generateImpl: async (request) => {
      sent.push(request);
      if (request.prompt.startsWith("Look at the attached picture.")) return reply("A wristwatch on a wooden desk.");
      return reply(JSON.stringify({ caption: "Morning light on the desk.", hashtags: [], altText: "A watch.", onImageText: "", subject: "a watch" }));
    },
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  expect(empty.complete).toBe(true);
  const caption = sent.find((request) => request.prompt.includes("Look at the attached photo"));
  expect(caption?.prompt).toContain("Note: none");
  expect(caption?.prompt).not.toContain(PHOTO_NOTE_PLACEHOLDER);

  let called = false;
  const missing = await makePost({
    brief: briefFor("Cute little puppy I saw this morning.", watchOriginal, watchShrunk, "watch.jpg"),
    workspaceId,
    userId,
    userPhoto: {
      bytes: watchJpeg,
      contentType: "image/jpeg",
      extension: "jpg",
      originalBucket: "post-photo-originals",
      originalPath: watchOriginal,
    },
    readStagedPhoto: async () => ({ error: DRAFT_PHOTO_MISSING }),
    generateImpl: async () => {
      called = true;
      return reply("{}");
    },
    onCaption: async () => undefined,
    onImage: async () => undefined,
  });
  expect(missing).toEqual({ error: DRAFT_PHOTO_MISSING, complete: false });
  expect(called).toBe(false);
});

test("redo caption and write-from-photo each use that draft's picture and note", async () => {
  const posts = [
    { note: "Cute little puppy I saw this morning.", bytes: watchJpeg, path: watchDraft, fileName: "watch.jpg" },
    { note: "A stone bridge over the river.", bytes: bridgeJpeg, path: bridgeDraft, fileName: "bridge.jpg" },
  ];
  for (const post of posts) {
    const sent: GenerateRequest[] = [];
    const result = await redoCaptionPiece({
      brief: briefFor(post.note, watchOriginal, watchShrunk, post.fileName),
      workspaceId,
      userId,
      variant: 1,
      handleId,
      photo: { mediaType: "image/jpeg", base64: encoded(post.bytes) },
      photoFileName: post.fileName,
      photoPath: post.path,
      generateImpl: async (request) => {
        sent.push(request);
        if (request.prompt.startsWith("Look at the attached picture.")) return reply("A short sentence about this picture.");
        return reply(JSON.stringify({ caption: "A caption.", hashtags: ["#one"], altText: "Alt.", onImageText: "", subject: "subject" }));
      },
      onCaption: async () => undefined,
    });
    expect(result.complete).toBe(true);
    const caption = sent.find((request) => request.prompt.includes("Look at the attached photo"));
    const alt = sent.find((request) => request.prompt.startsWith("Look at the attached picture."));
    expect(caption?.images?.[0]?.base64).toBe(encoded(post.bytes));
    expect(alt?.images?.[0]?.base64).toBe(encoded(post.bytes));
    expect(caption?.prompt).toContain(`Note: ${post.note}`);
    expect(caption?.prompt).toContain(`Photo path: ${post.path}`);
    expect(alt?.prompt).toContain(`Photo path: ${post.path}`);
    expect(alt?.prompt).not.toContain(PHOTO_NOTE_PLACEHOLDER);
  }

  const refused = await redoCaptionPiece({
    brief: briefFor("Cute little puppy I saw this morning.", watchOriginal, watchShrunk, "watch.jpg"),
    workspaceId,
    userId,
    variant: 1,
    handleId,
    photo: null,
    generateImpl: async () => {
      throw new Error("the model was called");
    },
    onCaption: async () => undefined,
  });
  expect(refused).toEqual({ error: DRAFT_PHOTO_MISSING, complete: false });
});
