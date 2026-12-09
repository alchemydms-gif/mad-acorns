import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GatewayError, SpendCapError, type GenerateRequest } from "@/lib/ai/gateway";
import { parseCreativeBrief, type CreativeBrief } from "@/lib/brief-schema";
import { POST_CAP_MESSAGE } from "@/lib/brief-view";
import {
  applyDraftRedo,
  applyPictureEdit,
  draftImagePath,
  loadPictureEditPrices,
  draftRedoImagePath,
  isDraftImageUrl,
  loadRedoCeilings,
  makeErrorMessage,
  shownCaption,
  shownImagePath,
} from "@/lib/post-drafts";
import {
  captionIsAhead,
  draftProgress,
  POST_CAP_OFF_MESSAGE,
  POST_MIGRATION_MESSAGE,
  pictureRedoUsd,
  redoBothLabel,
  redoControlLabel,
} from "@/lib/post-view";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const draftId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

test("the draft migration is idempotent, private, and scoped to the workspace", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261206010000_post_drafts.sql"),
    "utf8",
  );
  expect(sql).toContain("create table if not exists public.post_drafts");
  expect(sql).toContain("create table if not exists public.post_draft_captions");
  expect(sql).toContain("enable row level security");
  expect(sql).toContain("private.is_workspace_member(workspace_id)");
  expect(sql).toContain("private.is_workspace_member(private.post_draft_workspace_id(name))");
  expect(sql).toContain("'post-draft-images'");
  expect(sql).toContain("public = excluded.public");
  expect(sql).toContain("on conflict (id) do update");
  expect(sql.toLowerCase()).not.toMatch(/delete\s+from/);
  expect(sql).not.toMatch(/drop\s+table/i);
});

test("a picture link is a short-lived signed url for this bucket", () => {
  expect(draftImagePath(workspaceId, draftId, "png")).toBe(`${workspaceId}/${draftId}/picture.png`);
  expect(draftImagePath(workspaceId, draftId, "jpg")).toContain("/picture.jpg");
  expect(() => draftImagePath("nope", draftId, "png")).toThrow();
  const signed = `https://files.example/storage/v1/object/sign/post-draft-images/${workspaceId}/${draftId}/picture.png?token=short-lived`;
  expect(isDraftImageUrl(signed)).toBe(true);
  expect(isDraftImageUrl(signed.replace("/object/sign/", "/object/public/"))).toBe(false);
  expect(isDraftImageUrl("https://files.example/storage/v1/object/sign/post-inspiration-images/a.png?token=x")).toBe(
    false,
  );
  expect(isDraftImageUrl("http://127.0.0.1:54321/storage/v1/object/sign/post-draft-images/a/b/picture.png?token=t")).toBe(
    true,
  );
  const redoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  expect(draftRedoImagePath(workspaceId, draftId, redoId, "png")).toBe(`${workspaceId}/${draftId}/${redoId}.png`);
  expect(draftRedoImagePath(workspaceId, draftId, redoId, "jpg")).toContain(`/${redoId}.jpg`);
  expect(() => draftRedoImagePath(workspaceId, draftId, "picture", "png")).toThrow();
  const redoUrl = `https://files.example/storage/v1/object/sign/post-draft-images/${workspaceId}/${draftId}/${redoId}.png?token=short-lived`;
  expect(isDraftImageUrl(redoUrl)).toBe(true);
});

test("the redo migration keeps old rows, adds a new picture path, and stays private", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261206030000_post_draft_redos.sql"),
    "utf8",
  );
  expect(sql).toContain("create table if not exists public.post_draft_caption_takes");
  expect(sql).toContain("create table if not exists public.post_draft_pictures");
  expect(sql).toContain("enable row level security");
  expect(sql).toContain("private.is_workspace_member(workspace_id)");
  expect(sql).toContain("picture.png");
  expect(sql).toContain("id::text || '.png'");
  expect(sql).not.toMatch(/drop\s+table/i);
  expect(sql).not.toMatch(/drop\s+column/i);
  expect(sql.toLowerCase()).not.toMatch(/delete\s+from/);
  expect(sql.toLowerCase()).not.toMatch(/\btruncate\b/);
});

test("the screen keeps earlier pieces and shows only the latest", () => {
  const first = { id: "a", createdAt: "2026-12-06T00:00:00Z", caption: "first" };
  const second = { id: "b", createdAt: "2026-12-06T01:00:00Z", caption: "second" };
  const tied = { id: "c", createdAt: "2026-12-06T01:00:00Z", caption: "tied" };
  expect(shownCaption(first, [])).toBe(first);
  expect(shownCaption(first, [first, second])?.caption).toBe("second");
  expect(shownCaption(first, [second, tied])?.caption).toBe("tied");
  expect(shownImagePath(`${workspaceId}/${draftId}/picture.png`, [])).toBe(`${workspaceId}/${draftId}/picture.png`);
  expect(
    shownImagePath(`${workspaceId}/${draftId}/picture.png`, [
      { id: "a", createdAt: "2026-12-06T00:00:00Z", path: `${workspaceId}/${draftId}/picture.png` },
      { id: "b", createdAt: "2026-12-06T01:00:00Z", path: `${workspaceId}/${draftId}/b.png` },
    ]),
  ).toBe(`${workspaceId}/${draftId}/b.png`);
});

test("draft progress and the cap message", () => {
  expect(draftProgress(2, [])).toBe("none");
  expect(draftProgress(2, [{ status: "ready" }])).toBe("partial");
  expect(draftProgress(1, [{ status: "partial" }])).toBe("partial");
  expect(draftProgress(2, [{ status: "ready" }, { status: "ready" }])).toBe("ready");
  expect(makeErrorMessage(new SpendCapError("This call could cost up to $0.18 and $0.00 is left this month."))).toBe(
    POST_CAP_MESSAGE,
  );
  expect(makeErrorMessage(new SpendCapError("This workspace's monthly cap is $0, so generation is turned off."))).toBe(
    POST_CAP_OFF_MESSAGE,
  );
  expect(makeErrorMessage(new Error("relation post_drafts does not exist"))).toBe(POST_MIGRATION_MESSAGE);
  expect(makeErrorMessage(new Error("relation post_draft_caption_takes does not exist"))).toBe(POST_MIGRATION_MESSAGE);
});

const userId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const briefId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const postInputId = "11111111-1111-4111-8111-111111111111";
const handleId = "22222222-2222-4222-8222-222222222222";
const secondHandle = "33333333-3333-4333-8333-333333333333";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

type ModelCostRow = {
  asset_type: string;
  quality_tier: string;
  model_id: string;
  max_cost_usd: string;
  max_output_tokens: number;
  max_prompt_usd_per_million: string;
  max_completion_usd_per_million: string;
  max_image_usd: string;
  enabled: boolean;
  request_api: string;
  image_resolution: null;
  image_quality: string | null;
  image_aspect_ratio: string | null;
  fallback_quality_tier: string | null;
};

function costRow(asset: string, tier: string, cost: string): ModelCostRow {
  return {
    asset_type: asset,
    quality_tier: tier,
    model_id: `${asset}/${tier}`,
    max_cost_usd: cost,
    max_output_tokens: asset === "text" ? 4096 : 1,
    max_prompt_usd_per_million: asset === "text" ? "5" : "0",
    max_completion_usd_per_million: asset === "text" ? "25" : "0",
    max_image_usd: asset === "text" ? "0" : cost,
    enabled: true,
    request_api: asset === "text" ? "chat" : "images",
    image_resolution: null,
    image_quality: asset === "image" && tier === "best" ? "high" : null,
    image_aspect_ratio: asset === "image" && tier === "standard" ? "1:1" : null,
    fallback_quality_tier: asset === "image" && tier === "best" ? "standard" : null,
  };
}

const costCatalog = [
  costRow("text", "draft", "0.001140"),
  costRow("text", "best", "0.182400"),
  costRow("image", "best", "0.150000"),
  costRow("image", "standard", "0.070000"),
];

function costClient(tier: string): SupabaseClient {
  return {
    from(table: string) {
      if (table === "app_settings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { value: tier }, error: null }),
            }),
          }),
        };
      }
      if (table === "model_configs") {
        const filters: Record<string, string> = {};
        const query = {
          eq(column: string, value: string) {
            filters[column] = value;
            return query;
          },
          maybeSingle: async () => ({
            data: costCatalog.find((row) => row.asset_type === filters.asset_type && row.quality_tier === filters.quality_tier) ?? null,
            error: null,
          }),
        };
        return { select: () => query };
      }
      throw new Error(`unexpected table ${table}`);
    },
  } as unknown as SupabaseClient;
}

function creativeBrief(): CreativeBrief {
  const parsed = parseCreativeBrief({
    idea: {
      id: "11111111-1111-4111-8111-111111111112",
      title: "Homemade gift",
      hook: "This year everyone's getting hot sauce.",
      why: "Timely.",
      source: "From the season",
      remix: "",
    },
    inspiration: { note: "", items: [] },
    handles: [
      {
        id: handleId,
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "Short and jokey.",
        wordsToAvoid: [],
      },
      {
        id: secondHandle,
        name: "@dave.writes",
        platform: "X",
        learnedStyle: "Short.",
        wordsToAvoid: [],
      },
    ],
    tones: ["Funny"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "Wear gloves.",
    mustInclude: "",
    callToAction: "",
    timing: "",
    angle: "A homemade gift feels personal.",
    keyMessage: "Homemade hot sauce beats a store gift.",
    visualConcept: "A jar of red sauce on a wooden table.",
    imagePrompt: "A glass jar of red sauce on a wooden table.",
    variations: 1,
  });
  if (!parsed) throw new Error("fixture brief");
  return parsed;
}

function resultOf(reply: string, images?: string[]) {
  return {
    generationId: "gen",
    modelId: "fixture/post",
    reply,
    inputTokens: 1,
    outputTokens: 1,
    imageCount: images ? 1 : null,
    costUsd: 0.01,
    ...(images ? { images } : {}),
  };
}

function memoryDraft(options: { failPictureInsert?: boolean } = {}) {
  const writes: { table: string; row: Record<string, unknown> }[] = [];
  const uploads: string[] = [];
  const removed: string[] = [];
  const chain = (result: { data: unknown; error: { message: string } | null }) => {
    const query = {
      eq() {
        return query;
      },
      select() {
        return Promise.resolve(result);
      },
    };
    return query;
  };
  const supabase = {
    from(table: string) {
      return {
        insert(row: Record<string, unknown>) {
          writes.push({ table, row });
          if (table === "post_draft_captions" || table === "post_drafts") throw new Error(`wrote ${table}`);
          const failed = table === "post_draft_pictures" && options.failPictureInsert === true;
          return chain(
            failed ? { data: null, error: { message: "insert failed" } } : { data: [{ id: row.id ?? "take" }], error: null },
          );
        },
        update(row: Record<string, unknown>) {
          writes.push({ table, row });
          if ("image_path" in row || "image_content_type" in row) throw new Error("picture column overwritten");
          return chain({ data: [{ id: draftId }], error: null });
        },
      };
    },
    storage: {
      from() {
        return {
          upload(path: string) {
            uploads.push(path);
            return Promise.resolve({ error: null });
          },
          remove(paths: string[]) {
            removed.push(...paths);
            return Promise.resolve({ error: null });
          },
        };
      },
    },
  };
  return { writes, uploads, removed, supabase: supabase as unknown as SupabaseClient };
}

test("the redo price is the ceiling of the selected row", async () => {
  const best = await loadRedoCeilings(costClient("best"));
  const standard = await loadRedoCeilings(costClient("standard"));
  expect(redoControlLabel("caption", best.captionUsd)).toBe("Redo caption · up to $0.18");
  expect(redoControlLabel("image", best.imageUsd)).toBe("Redo image · up to $0.15");
  expect(redoControlLabel("caption", standard.captionUsd)).toBe("Redo caption · up to $0.18");
  expect(redoControlLabel("image", standard.imageUsd)).toBe("Redo image · up to $0.07");
  expect(best.captionUsd).toBeCloseTo(0.1824, 6);
  expect(best.imageUsd).toBeCloseTo(0.15, 6);
  expect(best.rewriteUsd).toBeCloseTo(0.00114, 6);
  expect(standard.imageUsd).toBeCloseTo(0.07, 6);
  expect(standard.rewriteUsd).toBeCloseTo(0.00114, 6);
  expect(redoControlLabel("image", pictureRedoUsd(best.imageUsd, best.rewriteUsd))).toBe("Redo image · up to $0.152");
  expect(redoControlLabel("image", pictureRedoUsd(standard.imageUsd, standard.rewriteUsd))).toBe(
    "Redo image · up to $0.072",
  );
  expect(redoControlLabel("image", null)).toBeNull();
  expect(redoBothLabel(best.captionUsd, best.imageUsd)).toBe("Redo both · up to $0.33");
  expect(redoBothLabel(standard.captionUsd, standard.imageUsd)).toBe("Redo both · up to $0.25");
  expect(redoBothLabel(best.captionUsd, best.imageUsd, best.rewriteUsd ?? 0)).toBe("Redo both · up to $0.335");
  expect(redoBothLabel(standard.captionUsd, standard.imageUsd, standard.rewriteUsd ?? 0)).toBe("Redo both · up to $0.255");
  expect(redoBothLabel(null, best.imageUsd)).toBe("Redo both");
  expect(captionIsAhead("", "")).toBe(false);
  expect(captionIsAhead("2026-12-07T01:00:00.000Z", "")).toBe(true);
  expect(captionIsAhead("2026-12-07T01:00:00.000Z", "2026-12-07T02:00:00.000Z")).toBe(false);
  expect(captionIsAhead("2026-12-07T03:00:00.000Z", "2026-12-07T02:00:00.000Z")).toBe(true);
  expect(captionIsAhead("2026-12-07T02:00:00.000Z", "2026-12-07T02:00:00.000Z")).toBe(false);
});

test("redo picture keeps every caption, and redo caption keeps the picture and the other handles", async () => {
  const brief = creativeBrief();
  const located = { workspaceId, briefId, postInputId, version: 1, brief };
  const picture = memoryDraft();
  const sent: GenerateRequest[] = [];
  const redone = await applyDraftRedo(picture.supabase, {
    located,
    draftId,
    variant: 1,
    piece: "image",
    handleId: handleId,
    storedHandles: [handleId, secondHandle],
    hasImage: true,
    priorMatch: null,
    userId,
    pictureTier: "standard",
    generateImpl: async (request) => {
      sent.push(request);
      if (request.assetType === "text" && request.images && request.images.length > 0) {
        return resultOf("A glass jar of red sauce on a stone ledge.");
      }
      return resultOf("Image ready.", [PNG]);
    },
  });
  expect(redone).toEqual({ error: null, saved: true });
  expect(sent.map((request) => `${request.assetType}/${request.qualityTier}`)).toEqual([
    "text/draft",
    "image/standard",
    "text/draft",
  ]);
  expect(sent[2]?.images).toHaveLength(1);
  expect(sent[2]?.prompt).not.toContain(PNG);
  expect(sent[2]?.prompt).toContain("Look at the attached picture");
  expect(picture.writes[0]?.row.alt_text).toBe("A glass jar of red sauce on a stone ledge.");
  expect(picture.writes[0]?.row.alt_stale).toBe(false);
  expect(sent[1]?.prompt).toContain("use a noticeably different composition than before");
  expect(sent[1]?.prompt.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(picture.writes.map((write) => write.table)).toEqual(["post_draft_pictures", "post_drafts", "post_drafts"]);
  expect(picture.writes[1]?.row).toEqual({ chosen_picture_kind: "unset", chosen_picture_id: null });
  expect(picture.writes[2]?.row).toEqual({ notice: "" });
  expect(picture.uploads).toHaveLength(1);
  expect(picture.uploads[0]).toMatch(new RegExp(`^${workspaceId}/${draftId}/[0-9a-f-]{36}\\.png$`));
  expect(picture.uploads[0]).not.toContain("picture.png");
  expect(picture.writes[0]?.row.image_path).toBe(picture.uploads[0]);
  expect(picture.writes[0]?.row.photo_adjustments).toEqual({
    crop: { x: 0, y: 0, width: 1, height: 1 },
    rotation: 0,
    brightness: 0,
  });
  expect(picture.removed).toEqual([]);

  const captions = memoryDraft();
  const captionCalls: GenerateRequest[] = [];
  const captionRedo = await applyDraftRedo(captions.supabase, {
    located,
    draftId,
    variant: 1,
    piece: "caption",
    handleId: secondHandle,
    storedHandles: [handleId, secondHandle],
    hasImage: true,
    priorMatch: null,
    userId,
    pictureTier: "best",
    generateImpl: async (request) => {
      captionCalls.push(request);
      const text = request.prompt.includes("@dave.writes") ? "A new caption for the second handle." : "Should not replace the first.";
      return resultOf(JSON.stringify({ caption: text, hashtags: ["#fresh"], altText: "Still the jar." }));
    },
  });
  expect(captionRedo).toEqual({ error: null, saved: true });
  expect(captionCalls).toHaveLength(1);
  expect(captionCalls[0]?.assetType).toBe("text");
  expect(captionCalls[0]?.qualityTier).toBe("best");
  expect(captionCalls[0]?.prompt).toContain("@dave.writes");
  expect(captionCalls[0]?.prompt).toContain("at most 280 characters");
  expect(captionCalls[0]?.prompt).not.toContain("@dave.grows");
  expect(captions.uploads).toEqual([]);
  expect(captions.removed).toEqual([]);
  expect(captions.writes.every((write) => !("photo_adjustments" in write.row))).toBe(true);
  expect(captions.writes.map((write) => write.table)).toEqual(["post_draft_caption_takes", "post_drafts"]);
  expect(captions.writes[0]?.row).toMatchObject({
    handle_id: secondHandle,
    caption: "A new caption for the second handle.",
    alt_text: "Still the jar.",
    hashtags: ["#fresh"],
  });
  expect(JSON.stringify(captions.writes)).not.toContain(handleId);

  const blocked = memoryDraft();
  const blockedRedo = await applyDraftRedo(blocked.supabase, {
    located,
    draftId,
    variant: 1,
    piece: "caption",
    handleId: handleId,
    storedHandles: [handleId, secondHandle],
    hasImage: true,
    priorMatch: null,
    userId,
    pictureTier: "best",
    generateImpl: async () => {
      throw new SpendCapError("This call could cost up to $0.18 and $0.00 is left this month.");
    },
  });
  expect(blockedRedo).toEqual({ error: POST_CAP_MESSAGE, saved: false });
  expect(blocked.writes).toEqual([]);
  expect(blocked.uploads).toEqual([]);
  expect(blocked.removed).toEqual([]);

  const missing = await applyDraftRedo(memoryDraft().supabase, {
    located,
    draftId,
    variant: 1,
    piece: "image",
    handleId: handleId,
    storedHandles: [handleId],
    hasImage: false,
    priorMatch: null,
    userId,
    pictureTier: "best",
    generateImpl: async () => {
      throw new Error("should not call the model");
    },
  });
  expect(missing).toEqual({ error: "That piece isn't ready to redo yet.", saved: false });
});

test("a failed picture save removes only the new file", async () => {
  const failed = memoryDraft({ failPictureInsert: true });
  const outcome = await applyDraftRedo(failed.supabase, {
    located: { workspaceId, briefId, postInputId, version: 1, brief: creativeBrief() },
    draftId,
    variant: 1,
    piece: "image",
    handleId: handleId,
    storedHandles: [handleId],
    hasImage: true,
    priorMatch: null,
    userId,
    pictureTier: "best",
    generateImpl: async () => resultOf("Image ready.", [PNG]),
  });
  expect(outcome.saved).toBe(false);
  expect(outcome.error).toBe("Couldn't save that. Try again.");
  expect(failed.uploads).toHaveLength(1);
  expect(failed.removed).toEqual(failed.uploads);
  expect(failed.removed[0]).not.toContain("picture.png");
});

test("redo picture follows the caption on the draft, and redo both writes the caption then an aligned picture", async () => {
  const brief = creativeBrief();
  const located = { workspaceId, briefId, postInputId, version: 1, brief };
  const stored = "A poster that says FORGE in big letters, close-up, warm evening light.";
  located.brief = { ...brief, imagePrompt: stored };
  const picture = memoryDraft();
  const sent: GenerateRequest[] = [];
  const aligned = await applyDraftRedo(picture.supabase, {
    located,
    draftId,
    variant: 1,
    piece: "image",
    handleId: handleId,
    storedHandles: [handleId, secondHandle],
    hasImage: true,
    priorMatch: { onImageText: "FOCUS", subject: "a glass jar of hot sauce" },
    userId,
    pictureTier: "best",
    generateImpl: async (request) => {
      sent.push(request);
      return resultOf("Image ready.", [PNG]);
    },
  });
  expect(aligned).toEqual({ error: null, saved: true });
  expect(sent.map((request) => request.qualityTier)).toEqual(["draft", "best", "draft"]);
  const picturePrompt = sent[1]?.prompt ?? "";
  expect(picturePrompt).toContain("FOCUS");
  expect(picturePrompt).toContain("a glass jar of hot sauce");
  expect(picturePrompt).toContain("close-up, warm evening light");
  expect(picturePrompt).toContain("use a noticeably different composition than before");
  expect(picturePrompt.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(picturePrompt.endsWith("Aspect ratio: 4:5")).toBe(true);
  expect(located.brief.imagePrompt).toBe(stored);

  const both = memoryDraft();
  const order: string[] = [];
  const redone = await applyDraftRedo(both.supabase, {
    located,
    draftId,
    variant: 1,
    piece: "both",
    handleId: handleId,
    storedHandles: [handleId],
    hasImage: true,
    priorMatch: { onImageText: "OLD", subject: "an old subject" },
    userId,
    pictureTier: "best",
    generateImpl: async (request) => {
      order.push(request.assetType);
      if (request.assetType === "text" && request.images && request.images.length > 0) {
        return resultOf("A jar of hot sauce seen from the side.");
      }
      if (request.assetType === "image") {
        expect(request.prompt).toContain("Forge");
        expect(request.prompt).toContain("a jar of hot sauce");
        expect(request.prompt).not.toContain("OLD");
        expect(request.prompt).toContain("close-up, warm evening light");
        expect(request.prompt.match(/Aspect ratio:/g)).toHaveLength(1);
        expect(request.prompt.endsWith("Aspect ratio: 4:5")).toBe(true);
        return resultOf("Image ready.", [PNG]);
      }
      return resultOf(
        JSON.stringify({
          caption: "A second take, still about the hot sauce.",
          hashtags: ["#fresh"],
          altText: "The jar again.",
          onImageText: "Forge",
          subject: "a jar of hot sauce",
        }),
      );
    },
  });
  expect(redone).toEqual({ error: null, saved: true });
  expect(order).toEqual(["text", "text", "image", "text"]);
  expect(both.writes.map((write) => write.table)).toEqual([
    "post_draft_caption_takes",
    "post_draft_pictures",
    "post_drafts",
    "post_drafts",
  ]);
  expect(both.writes[0]?.row.caption).toBe("A second take, still about the hot sauce.");
  expect(JSON.stringify(both.writes[0]?.row.calls)).toContain("Forge");
  expect(JSON.stringify(both.writes[1]?.row.calls)).toContain("Forge");
  expect(both.writes[1]?.row.alt_text).toBe("A jar of hot sauce seen from the side.");
  expect(both.writes[1]?.row.alt_stale).toBe(false);
  expect(located.brief.imagePrompt).toBe(stored);

  const second = memoryDraft();
  const secondOrder: GenerateRequest[] = [];
  const later = await applyDraftRedo(second.supabase, {
    located,
    draftId,
    variant: 1,
    piece: "both",
    handleId: secondHandle,
    storedHandles: [handleId, secondHandle],
    hasImage: true,
    priorMatch: { onImageText: "FOCUS", subject: "a glass jar of hot sauce" },
    userId,
    pictureTier: "standard",
    generateImpl: async (request) => {
      secondOrder.push(request);
      if (request.assetType === "text" && request.images && request.images.length > 0) {
        return resultOf("A jar of hot sauce seen from the side.");
      }
      if (request.assetType === "image") return resultOf("Image ready.", [PNG]);
      return resultOf(
        JSON.stringify({
          caption: "A new caption for the second handle.",
          hashtags: [],
          altText: "Still the jar.",
          onImageText: "SECOND",
          subject: "a pair of sneakers",
        }),
      );
    },
  });
  expect(later.saved).toBe(true);
  expect(secondOrder.map((request) => `${request.assetType}/${request.qualityTier}`)).toEqual([
    "text/best",
    "text/draft",
    "image/standard",
    "text/draft",
  ]);
  const laterPrompt = secondOrder.find((request) => request.assetType === "image")?.prompt ?? "";
  expect(laterPrompt).toContain("FOCUS");
  expect(laterPrompt).toContain("a glass jar of hot sauce");
  expect(laterPrompt).not.toContain("SECOND");
  expect(laterPrompt).not.toContain("sneakers");
  expect(second.writes[0]?.row).toMatchObject({ handle_id: secondHandle, caption: "A new caption for the second handle." });
});

function editTextRow(): Record<string, unknown> {
  return {
    asset_type: "text",
    quality_tier: "draft",
    model_id: "anthropic/claude-haiku-5.5",
    max_cost_usd: "0.001140",
    max_output_tokens: 1024,
    max_prompt_usd_per_million: "0.125000",
    max_completion_usd_per_million: "0.625000",
    max_image_usd: "0",
    enabled: true,
    request_api: "chat",
    image_resolution: null,
    image_quality: null,
    image_aspect_ratio: null,
    fallback_quality_tier: null,
  };
}

function editCatalogRow(tier: "draft" | "best"): Record<string, unknown> {
  const flux = tier === "draft";
  return {
    asset_type: "image",
    quality_tier: tier,
    model_id: flux ? "black-forest-labs/flux-3-1-image" : "openai/gpt-image-2.6-sunburst",
    max_cost_usd: flux ? "0.009375" : "0.150000",
    max_output_tokens: 1,
    max_prompt_usd_per_million: "0",
    max_completion_usd_per_million: "0",
    max_image_usd: flux ? "0.009375" : "0.150000",
    enabled: true,
    request_api: "images",
    image_resolution: flux ? "1K" : null,
    image_quality: flux ? "low" : "high",
    image_aspect_ratio: null,
    fallback_quality_tier: flux ? null : "standard",
  };
}

function editClient() {
  const writes: { table: string; row: Record<string, unknown> }[] = [];
  const uploads: string[] = [];
  const chain = (result: { data: unknown; error: { message: string } | null }) => {
    const query = {
      eq() {
        return query;
      },
      select() {
        return Promise.resolve(result);
      },
    };
    return query;
  };
  const supabase = {
    from(table: string) {
      if (table === "model_configs") {
        const filters: Record<string, string> = {};
        const query = {
          eq(column: string, value: string) {
            filters[column] = value;
            return query;
          },
          maybeSingle: async () => ({
            data:
              [editCatalogRow("draft"), editCatalogRow("best"), editTextRow()].find(
                (row) => row.asset_type === filters.asset_type && row.quality_tier === filters.quality_tier,
              ) ?? null,
            error: null,
          }),
        };
        return { select: () => query };
      }
      if (table === "workspace_monthly_spend") {
        throw new Error("picture edits reserve spend inside generate(), not with a separate read");
      }
      return {
        insert(row: Record<string, unknown>) {
          writes.push({ table, row });
          return chain({ data: [{ id: row.id ?? "picture" }], error: null });
        },
        update(row: Record<string, unknown>) {
          writes.push({ table, row });
          if ("image_path" in row || "image_content_type" in row) throw new Error("picture column overwritten");
          return chain({ data: [{ id: draftId }], error: null });
        },
      };
    },
    storage: {
      from() {
        return {
          upload(path: string) {
            uploads.push(path);
            return Promise.resolve({ error: null });
          },
          remove() {
            return Promise.resolve({ error: null });
          },
        };
      },
    },
  };
  return { writes, uploads, supabase: supabase as unknown as SupabaseClient };
}

const editPhoto = {
  mediaType: "image/png" as const,
  base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
};

test("edit button prices include the alt-text read and the budget check stays the picture call", async () => {
  const prices = await loadPictureEditPrices(editClient().supabase);
  expect(prices.notesMicros - prices.preciseMicros).toBe(12_968);
  expect(prices.preciseMicros).toBe(166_000);
  expect(prices.notesUsd).toBeCloseTo(0.180108, 6);
  expect(prices.preciseUsd).toBeCloseTo(0.16714, 6);
});

test("a notes edit saves a new picture and a cap refusal saves nothing", async () => {
  const blocked = editClient();
  const blockedCalls: GenerateRequest[] = [];
  const stopped = await applyPictureEdit(blocked.supabase, {
    located: { workspaceId, briefId, postInputId, version: 1, brief: creativeBrief() },
    draftId,
    image: editPhoto,
    note: "make the jar blue",
    mode: "notes",
    userId,
    generateImpl: async (request) => {
      blockedCalls.push(request);
      throw new SpendCapError("This call could cost up to $0.013 and $0.010 is left this month.");
    },
  });
  expect(stopped.saved).toBe(false);
  expect(stopped.error).toMatch(/monthly budget/i);
  expect(blockedCalls).toHaveLength(1);
  expect(blocked.uploads).toHaveLength(0);

  const saved = editClient();
  const sent: GenerateRequest[] = [];
  const edited = await applyPictureEdit(saved.supabase, {
    located: { workspaceId, briefId, postInputId, version: 1, brief: creativeBrief() },
    draftId,
    image: editPhoto,
    note: "make the jar blue",
    mode: "notes",
    userId,
    previousAlt: "A jar of red sauce on a wooden table.",
    generateImpl: async (request) => {
      sent.push(request);
      if (request.assetType === "text") return resultOf("A blue glass jar of hot sauce on a wooden table.");
      if (request.qualityTier === "draft") throw new GatewayError("FLUX declined this edit.", 422);
      return {
        ...resultOf("Image ready.", [PNG]),
        modelId: "openai/gpt-image-2.6-sunburst",
      };
    },
  });
  expect(edited.saved).toBe(true);
  expect(sent.map((request) => `${request.assetType}/${request.qualityTier}`)).toEqual([
    "image/draft",
    "image/best",
    "text/draft",
  ]);
  expect(sent[2]?.images).toHaveLength(1);
  expect(sent[2]?.prompt).not.toContain(editPhoto.base64);
  expect(saved.writes[0]?.row.alt_text).toBe("A blue glass jar of hot sauce on a wooden table.");
  expect(saved.writes[0]?.row.alt_stale).toBe(false);
  expect(sent[0]?.imageAspectRatio).toBe("4:5");
  expect(sent[0]?.prompt.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(sent[0]?.prompt).toContain("make the jar blue");
  expect(sent.every((request) => !request.prompt.includes(editPhoto.base64))).toBe(true);
  expect(sent.every((request) => request.qualityTier === "draft" || request.qualityTier === "best")).toBe(true);
  expect(sent.some((request) => request.qualityTier === "standard")).toBe(false);
  expect(saved.uploads).toHaveLength(1);
  expect(saved.uploads[0]).not.toContain("picture.png");
  expect(saved.writes.map((write) => write.table)).toEqual(["post_draft_pictures", "post_drafts", "post_drafts"]);
  expect(saved.writes[1]?.row).toEqual({ chosen_picture_kind: "unset", chosen_picture_id: null });
  expect(saved.writes[2]?.row).toEqual({ notice: "" });
  const calls = JSON.stringify(saved.writes[0]?.row.calls);
  expect(calls).toContain("make the jar blue");
  expect(calls).toContain("openai/gpt-image-2.6-sunburst");
  expect(calls).toContain("black-forest-labs/flux-3-1-image");
  expect(calls).not.toContain(editPhoto.base64);

  const precise = editClient();
  const preciseSent: GenerateRequest[] = [];
  const preciseEdit = await applyPictureEdit(precise.supabase, {
    located: { workspaceId, briefId, postInputId, version: 1, brief: creativeBrief() },
    draftId,
    image: editPhoto,
    note: "keep the people where they are",
    mode: "precise",
    userId,
    previousAlt: "A jar of red sauce on a wooden table.",
    generateImpl: async (request) => {
      preciseSent.push(request);
      if (request.assetType === "text") return resultOf("A glass jar of hot sauce with the lid on, on a wooden table.");
      return { ...resultOf("Image ready.", [PNG]), modelId: "openai/gpt-image-2.6-sunburst" };
    },
  });
  expect(preciseEdit.saved).toBe(true);
  expect(preciseSent.map((request) => `${request.assetType}/${request.qualityTier}`)).toEqual(["image/best", "text/draft"]);
  expect(precise.uploads).toHaveLength(1);
  expect(precise.writes[0]?.row.alt_text).toBe("A glass jar of hot sauce with the lid on, on a wooden table.");

  const failedAlt = editClient();
  const failed = await applyPictureEdit(failedAlt.supabase, {
    located: { workspaceId, briefId, postInputId, version: 1, brief: creativeBrief() },
    draftId,
    image: editPhoto,
    note: "add a spoon",
    mode: "precise",
    userId,
    previousAlt: "A jar of red sauce on a wooden table.",
    generateImpl: async (request) => {
      if (request.assetType === "text") throw new GatewayError("The alt text didn't come back.", 502);
      return { ...resultOf("Image ready.", [PNG]), modelId: "openai/gpt-image-2.6-sunburst" };
    },
  });
  expect(failed.saved).toBe(true);
  expect(failedAlt.uploads).toHaveLength(1);
  expect(failedAlt.writes[0]?.row.alt_text).toBe("A jar of red sauce on a wooden table.");
  expect(failedAlt.writes[0]?.row.alt_stale).toBe(true);
  expect(failedAlt.writes[0]?.row.image_path).toBe(failedAlt.uploads[0]);
});
