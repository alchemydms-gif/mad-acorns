import { beforeEach, expect, test, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("@/lib/ai/gateway", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ai/gateway")>("@/lib/ai/gateway");
  return { ...actual, generate: vi.fn() };
});

import { SpendCapError, generate, type GenerateRequest } from "@/lib/ai/gateway";
import { parseCreativeBrief } from "@/lib/brief-schema";
import { callsWithPictureMatch, makePost } from "@/lib/make-post";
import { photoFitChoiceFromCalls, photoFitNotice, photoFitsFromCalls } from "@/lib/photo-fit";
import { keepPhotoIdea, writeCaptionFromPhoto } from "@/lib/post-drafts";
import { POST_CAP_MESSAGE } from "@/lib/post-view";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const draftId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const briefId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const postInputId = "33333333-3333-4333-8333-333333333333";
const handleId = "22222222-2222-4222-8222-222222222222";
const captionId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
const note = "Giants tailgate with my daughter";

const photo = {
  kind: "upload",
  fileName: "cat.jpg",
  shrunkPath: `${workspaceId}/${postInputId}/photo.jpg`,
  originalPath: `${workspaceId}/${postInputId}/original.jpg`,
  originalBucket: "post-photo-originals",
  inspirationId: null,
};

function ideaBrief() {
  const parsed = parseCreativeBrief({
    idea: {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Football tailgate",
      hook: "Bring the cooler.",
      why: "Game day.",
      source: "From the season",
      remix: "",
    },
    inspiration: { note: "", items: [] },
    handles: [
      {
        id: handleId,
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "Short and warm.",
        wordsToAvoid: [],
      },
    ],
    tones: ["Warm"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "",
    mustInclude: "",
    callToAction: "",
    timing: "",
    angle: "The parking lot is the party.",
    keyMessage: "Show up before kickoff.",
    visualConcept: "A crowded lot.",
    imagePrompt: "A crowded parking lot.",
    variations: 1,
    pictureSource: "user_photo",
    userPhoto: photo,
  });
  if (!parsed) throw new Error("fixture brief");
  return parsed;
}

function result(reply: string) {
  return {
    generationId: "11111111-1111-4111-8111-111111111111",
    modelId: "anthropic/claude-sonnet-5.5",
    reply,
    inputTokens: 4,
    outputTokens: 8,
    imageCount: null,
    costUsd: 0.02,
  };
}

type ReplyMode = "mismatch" | "fit" | "missing" | "malformed" | "plain" | "rewrite" | "fail";

function install(mode: ReplyMode) {
  vi.mocked(generate).mockImplementation(async (request: GenerateRequest) => {
    if (mode === "fail") {
      throw new SpendCapError("This call could cost up to $0.05 and $0.00 is left this month.");
    }
    if (request.prompt.startsWith("Look at the attached picture.")) return result("A cat asleep on a couch.");
    if (mode === "plain") return result("The grill is going and the lot is full of friends.");
    if (mode === "missing") {
      return result(JSON.stringify({ caption: "Coolers open before kickoff.", hashtags: ["#gameday"], altText: "A parking lot." }));
    }
    if (mode === "malformed") {
      return result(
        JSON.stringify({
          caption: "Maybe the same afternoon.",
          hashtags: ["#gameday"],
          altText: "A parking lot.",
          photo_fits_idea: "maybe",
        }),
      );
    }
    if (mode === "fit") {
      return result(
        JSON.stringify({
          caption: "Coolers open before kickoff.",
          hashtags: ["#gameday"],
          altText: "A parking lot before the game.",
          photo_fits_idea: true,
        }),
      );
    }
    if (mode === "rewrite") {
      return result(
        JSON.stringify({
          caption: "Snacks in the parking lot with my daughter.",
          hashtags: ["#giants"],
          altText: "A parking lot.",
          onImageText: "",
          subject: "a tailgate",
        }),
      );
    }
    return result(
      JSON.stringify({
        caption: "The tailgate is packed.",
        hashtags: ["#gameday"],
        altText: "A cat on a couch.",
        photo_fits_idea: false,
      }),
    );
  });
}

function noticeFor(fits: boolean, choice: "open" | "kept" | "photo" = "open") {
  return photoFitNotice({
    pictureSource: "user_photo",
    ideaSource: "From the season",
    choice,
    fits,
    ideaTitle: "Football tailgate",
    costHeading: "Up to $0.05 per version",
  });
}

beforeEach(() => {
  vi.mocked(generate).mockReset();
});

test("a clear mismatch is judged in the vision call and shows the warning", async () => {
  install("mismatch");
  let fits = true;
  const made = await makePost({
    brief: ideaBrief(),
    workspaceId,
    userId,
    userPhoto: {
      bytes: jpeg,
      contentType: "image/jpeg",
      extension: "jpg",
      originalBucket: "post-photo-originals",
      originalPath: photo.originalPath,
    },
    onCaption: async (caption) => {
      fits = caption.photoFits !== false;
      const stored = callsWithPictureMatch(caption.calls, caption.pictureMatch, caption.photoFits);
      expect(photoFitsFromCalls(stored)).toBe(false);
    },
    onImage: async (image) => {
      expect(image.source).toBe("user_photo");
      expect(image.calls).toEqual([]);
    },
  });
  expect(made.complete).toBe(true);
  expect(fits).toBe(false);
  expect(noticeFor(false)?.note).toBe("Football tailgate");
  const requests = vi.mocked(generate).mock.calls.map((call) => call[0]);
  const vision = requests.filter((request) => request.prompt.includes("photo_fits_idea"));
  expect(vision).toHaveLength(1);
  expect(vision[0]?.assetType).toBe("text");
  expect(vision[0]?.qualityTier).toBe("standard");
  expect(vision[0]?.images).toHaveLength(1);
  expect(requests.some((request) => request.assetType === "image")).toBe(false);
  expect(requests).toHaveLength(2);
});

test("a loosely related photo and a missing or messy field show nothing", async () => {
  for (const mode of ["fit", "missing", "malformed", "plain"] as const) {
    vi.mocked(generate).mockClear();
    install(mode);
    let fits = false;
    const made = await makePost({
      brief: ideaBrief(),
      workspaceId,
      userId,
      userPhoto: {
        bytes: jpeg,
        contentType: "image/jpeg",
        extension: "jpg",
        originalBucket: "post-photo-originals",
        originalPath: photo.originalPath,
      },
      onCaption: async (caption) => {
        fits = caption.photoFits !== false;
        expect(photoFitsFromCalls(callsWithPictureMatch(caption.calls, caption.pictureMatch, caption.photoFits))).toBe(true);
      },
      onImage: async () => undefined,
    });
    expect(made.complete).toBe(true);
    expect(fits).toBe(true);
    expect(noticeFor(true)).toBeNull();
    const vision = vi.mocked(generate).mock.calls.map((call) => call[0]).filter((request) => request.prompt.includes("photo_fits_idea"));
    expect(vision).toHaveLength(1);
    expect(vision[0]?.prompt).toContain("loosely related");
  }
});

test("a failed vision call does not store a mismatch", async () => {
  install("fail");
  let saved = false;
  const made = await makePost({
    brief: ideaBrief(),
    workspaceId,
    userId,
    userPhoto: {
      bytes: jpeg,
      contentType: "image/jpeg",
      extension: "jpg",
      originalBucket: "post-photo-originals",
      originalPath: photo.originalPath,
    },
    onCaption: async () => {
      saved = true;
    },
    onImage: async () => undefined,
  });
  expect(saved).toBe(false);
  expect(made.complete).toBe(false);
  expect(made.error).toBe(POST_CAP_MESSAGE);
  expect(noticeFor(true)).toBeNull();
});

type Row = Record<string, unknown>;

function draftClient() {
  const db: Record<string, Row[]> = {
    post_drafts: [
      {
        id: draftId,
        workspace_id: workspaceId,
        post_brief_id: briefId,
        post_input_id: postInputId,
        brief_version: 1,
        variant: 1,
        status: "ready",
        notice: "",
        image_path: `${workspaceId}/${draftId}/picture.jpg`,
        calls: [{ photoFit: { fits: false } }],
        picture_source: "user_photo",
        chosen_picture_kind: null,
        chosen_picture_id: null,
      },
    ],
    post_brief_versions: [
      {
        workspace_id: workspaceId,
        post_brief_id: briefId,
        version: 1,
        body: ideaBrief(),
      },
    ],
    post_draft_captions: [
      {
        id: captionId,
        workspace_id: workspaceId,
        post_draft_id: draftId,
        handle_id: handleId,
        handle_name: "@dave.grows",
        platform: "Instagram",
        caption: "The tailgate is packed.",
        hashtags: ["#gameday"],
        alt_text: "A cat on a couch.",
        calls: [{ photoFit: { fits: false } }],
      },
    ],
    post_draft_caption_takes: [],
  };
  function rows(table: string, filters: { kind: "eq" | "in"; column: string; value: unknown }[]) {
    return (db[table] ?? []).filter((row) =>
      filters.every((filter) =>
        filter.kind === "eq" ? row[filter.column] === filter.value : Array.isArray(filter.value) && filter.value.includes(row[filter.column]),
      ),
    );
  }
  function builder(table: string, op: "read" | "update" | "insert", patch?: Row, inserted?: Row) {
    const filters: { kind: "eq" | "in"; column: string; value: unknown }[] = [];
    const apply = () => {
      if (op === "insert" && inserted) {
        db[table]?.push(inserted);
        return [{ id: inserted.id ?? "take" }];
      }
      const matched = rows(table, filters);
      if (op === "update" && patch) {
        for (const row of matched) Object.assign(row, patch);
      }
      return matched;
    };
    const api = {
      select() {
        if (op === "read") return api;
        return Promise.resolve({ data: apply(), error: null });
      },
      eq(column: string, value: unknown) {
        filters.push({ kind: "eq", column, value });
        return api;
      },
      in(column: string, value: unknown) {
        filters.push({ kind: "in", column, value });
        return api;
      },
      maybeSingle: async () => ({ data: apply()[0] ?? null, error: null }),
      then(resolve: (value: { data: Row[]; error: null }) => unknown, reject?: (reason: unknown) => unknown) {
        return Promise.resolve({ data: apply(), error: null }).then(resolve, reject);
      },
    };
    return api;
  }
  const supabase = {
    from(table: string) {
      return {
        select() {
          return builder(table, "read");
        },
        insert(row: Row) {
          return builder(table, "insert", undefined, row);
        },
        update(row: Row) {
          return builder(table, "update", row);
        },
      };
    },
    storage: {
      from() {
        return {
          download: async () => ({ data: new Blob([jpeg]), error: null }),
        };
      },
    },
  };
  return { db, supabase: supabase as unknown as SupabaseClient };
}

test("Keep my idea dismisses the warning and does not call the model", async () => {
  install("rewrite");
  const { db, supabase } = draftClient();
  const before = JSON.stringify(db.post_draft_captions);
  const kept = await keepPhotoIdea(supabase, { workspaceId, draftId });
  expect(kept).toEqual({ error: null });
  expect(generate).not.toHaveBeenCalled();
  expect(db.post_draft_caption_takes).toEqual([]);
  expect(JSON.stringify(db.post_draft_captions)).toBe(before);
  expect(photoFitChoiceFromCalls(db.post_drafts[0]?.calls)).toEqual({ choice: "kept", note: "" });
  expect(noticeFor(false, "kept")).toBeNull();
  const again = await keepPhotoIdea(supabase, { workspaceId, draftId });
  expect(again).toEqual({ error: null });
  expect(generate).not.toHaveBeenCalled();
});

test("Write from the photo rewrites from the photo and the note, then the warning stays gone", async () => {
  install("rewrite");
  const { db, supabase } = draftClient();
  const puppy = "Cute little puppy I saw this morning.";
  const written = await writeCaptionFromPhoto(supabase, { workspaceId, userId, draftId, note: puppy });
  expect(written.saved).toBe(true);
  expect(written.error).toBeNull();
  const requests = vi.mocked(generate).mock.calls.map((call) => call[0]);
  expect(requests).toHaveLength(2);
  const vision = requests.find((request) => request.prompt.includes("Look at the attached photo"));
  expect(vision?.prompt).toContain(puppy);
  expect(vision?.prompt).toContain(`Note: ${puppy}`);
  expect(vision?.prompt).not.toContain("Giants tailgate with my daughter");
  expect(vision?.prompt).toContain("Short and warm.");
  expect(vision?.prompt).toContain(`${workspaceId}/${draftId}/picture.jpg`);
  expect(vision?.prompt).not.toContain("photo_fits_idea");
  expect(vision?.prompt).not.toContain("The parking lot is the party.");
  expect(vision?.prompt).not.toContain("Show up before kickoff.");
  expect(vision?.images?.[0]?.base64).toBe(Buffer.from(jpeg).toString("base64"));
  expect(vision?.workspaceId).toBe(workspaceId);
  expect(db.post_draft_captions[0]?.caption).toBe("The tailgate is packed.");
  expect(db.post_draft_caption_takes[0]).toMatchObject({
    caption: "Snacks in the parking lot with my daughter.",
    hashtags: ["#giants"],
    alt_text: "A cat asleep on a couch.",
  });
  expect(photoFitChoiceFromCalls(db.post_drafts[0]?.calls)).toEqual({ choice: "photo", note: puppy });
  expect(noticeFor(false, "photo")).toBeNull();
  vi.mocked(generate).mockClear();
  const again = await writeCaptionFromPhoto(supabase, { workspaceId, userId, draftId, note: "A different note" });
  expect(again).toEqual({ error: null, saved: true });
  expect(generate).not.toHaveBeenCalled();
  expect(db.post_draft_caption_takes).toHaveLength(1);
});

test("a failed rewrite leaves the warning and the caption already written", async () => {
  install("fail");
  const { db, supabase } = draftClient();
  const failed = await writeCaptionFromPhoto(supabase, { workspaceId, userId, draftId, note });
  expect(failed).toEqual({ error: POST_CAP_MESSAGE, saved: false });
  expect(db.post_draft_caption_takes).toEqual([]);
  expect(photoFitChoiceFromCalls(db.post_drafts[0]?.calls).choice).toBe("open");
  expect(db.post_draft_captions[0]?.caption).toBe("The tailgate is packed.");
  expect(noticeFor(false)).not.toBeNull();
});
