import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { GenerateRequest } from "@/lib/ai/gateway";
import { parseCreativeBrief } from "@/lib/brief-schema";
import { loadDraftById, redoDraftById } from "@/lib/post-drafts";
import { DRAFT_NOT_FOUND_MESSAGE } from "@/lib/post-view";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherWorkspace = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const oldDraftId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const siblingId = "cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd";
const openDraftId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const foreignDraftId = "abababab-abab-4aba-8aba-abababababab";
const oldBriefId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const openBriefId = "12121212-1212-4121-8121-121212121212";
const oldInputId = "11111111-1111-4111-8111-111111111111";
const openInputId = "22222222-2222-4222-8222-222222222222";
const handleId = "33333333-3333-4333-8333-333333333333";
const userId = "44444444-4444-4444-8444-444444444444";
const laterPictureId = "55555555-5555-4555-8555-555555555555";
const captionPrompt = "EXACT CAPTION PROMPT THAT WAS SENT";
const firstPicturePrompt = "EXACT FIRST PICTURE PROMPT";
const laterPicturePrompt = "EXACT LATER PICTURE PROMPT";
const firstImagePrompt = "First brief jar on a wooden table.";
const newestImagePrompt = "Newest brief jar that must not be sent.";
const openImagePrompt = "Open post jar that must not be sent.";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

type Row = Record<string, unknown>;
type Write = { op: "insert" | "update"; table: string; row: Row; ids: string[] };

function call(prompt: string) {
  return {
    generationId: "66666666-6666-4666-8666-666666666666",
    modelId: "fixture/model",
    prompt,
    costUsd: 0.02,
    logged: true,
    fallbackFromModelId: "",
    providerGenerationId: "",
    costIsActual: true,
    ceilingUsd: 0.15,
    calledAt: "2026-12-06T00:00:00.000Z",
    refused: false,
  };
}

function briefBody(hook: string, imagePrompt: string, imageAspectRatio = "") {
  const body = {
    idea: {
      id: "11111111-1111-4111-8111-111111111112",
      title: "Homemade gift",
      hook,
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
    imagePrompt,
    imageAspectRatio,
    variations: 1,
  };
  if (!parseCreativeBrief(body)) throw new Error("fixture brief");
  return body;
}

function seed(): Record<string, Row[]> {
  return {
    post_drafts: [
      {
        id: oldDraftId,
        workspace_id: workspaceId,
        post_brief_id: oldBriefId,
        post_input_id: oldInputId,
        brief_version: 1,
        variant: 1,
        status: "ready",
        notice: "",
        image_path: `${workspaceId}/${oldDraftId}/picture.png`,
        calls: [call(firstPicturePrompt)],
      },
      {
        id: siblingId,
        workspace_id: workspaceId,
        post_brief_id: oldBriefId,
        post_input_id: oldInputId,
        brief_version: 1,
        variant: 2,
        status: "ready",
        notice: "sibling",
        image_path: `${workspaceId}/${siblingId}/picture.png`,
        calls: [],
      },
      {
        id: openDraftId,
        workspace_id: workspaceId,
        post_brief_id: openBriefId,
        post_input_id: openInputId,
        brief_version: 1,
        variant: 1,
        status: "ready",
        notice: "leave me",
        image_path: `${workspaceId}/${openDraftId}/picture.png`,
        calls: [call(openImagePrompt)],
      },
      {
        id: foreignDraftId,
        workspace_id: otherWorkspace,
        post_brief_id: oldBriefId,
        post_input_id: oldInputId,
        brief_version: 1,
        variant: 1,
        status: "ready",
        notice: "",
        image_path: `${otherWorkspace}/${foreignDraftId}/picture.png`,
        calls: [call("foreign prompt")],
      },
    ],
    post_brief_versions: [
      {
        workspace_id: workspaceId,
        post_brief_id: oldBriefId,
        version: 1,
        body: briefBody("Hook from the first brief.", firstImagePrompt),
      },
      {
        workspace_id: workspaceId,
        post_brief_id: oldBriefId,
        version: 2,
        body: briefBody("Hook from the newest brief.", newestImagePrompt, "16:9"),
      },
      {
        workspace_id: workspaceId,
        post_brief_id: openBriefId,
        version: 1,
        body: briefBody("Hook from the open post.", openImagePrompt),
      },
      {
        workspace_id: otherWorkspace,
        post_brief_id: oldBriefId,
        version: 1,
        body: briefBody("Hook from another workspace.", "Foreign jar."),
      },
    ],
    post_draft_captions: [
      {
        id: "77777777-7777-4777-8777-777777777777",
        workspace_id: workspaceId,
        post_draft_id: oldDraftId,
        handle_id: handleId,
        handle_name: "@dave.grows",
        platform: "Instagram",
        caption: "Wear gloves.",
        hashtags: ["#hotsauce"],
        alt_text: "A jar.",
        calls: [call(captionPrompt), { pictureMatch: { onImageText: "GLOVES", subject: "a jar from the first post" } }],
      },
      {
        id: "88888888-8888-4888-8888-888888888888",
        workspace_id: workspaceId,
        post_draft_id: openDraftId,
        handle_id: handleId,
        handle_name: "@dave.grows",
        platform: "Instagram",
        caption: "Open post caption.",
        hashtags: [],
        alt_text: "Open.",
        calls: [call("OPEN CAPTION PROMPT"), { pictureMatch: { onImageText: "OPENWORD", subject: "the open post subject" } }],
      },
    ],
    post_draft_caption_takes: [],
    post_draft_pictures: [
      {
        id: laterPictureId,
        workspace_id: workspaceId,
        post_draft_id: oldDraftId,
        image_path: `${workspaceId}/${oldDraftId}/${laterPictureId}.png`,
        created_at: "2026-12-06T02:00:00.000Z",
        calls: [call(laterPicturePrompt)],
      },
    ],
  };
}

function memory(options: { ignoreEq?: string[] } = {}) {
  const tables = structuredClone(seed());
  const writes: Write[] = [];
  const touched: string[] = [];
  const blocked = new Set(["post_inputs", "post_briefs"]);
  const ignore = new Set(options.ignoreEq ?? []);

  function list(table: string): Row[] {
    touched.push(table);
    if (blocked.has(table)) throw new Error(`blocked table ${table}`);
    return tables[table] ?? [];
  }

  function query(table: string) {
    let rows = list(table).slice();
    const api = {
      eq(column: string, value: unknown) {
        if (!ignore.has(column)) rows = rows.filter((row) => row[column] === value);
        return api;
      },
      in(column: string, values: readonly unknown[]) {
        rows = rows.filter((row) => values.includes(row[column]));
        return api;
      },
      order() {
        return api;
      },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then(
        onFulfilled: (value: { data: Row[]; error: null }) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) {
        return Promise.resolve({ data: rows, error: null }).then(onFulfilled, onRejected);
      },
    };
    return api;
  }

  const supabase = {
    from(table: string) {
      return {
        select() {
          return query(table);
        },
        insert(row: Row) {
          if (blocked.has(table)) throw new Error(`blocked table ${table}`);
          touched.push(table);
          const copy = structuredClone(row);
          tables[table] = [...(tables[table] ?? []), copy];
          writes.push({ op: "insert", table, row: copy, ids: [String(copy.id ?? "")] });
          return {
            select: async () => ({ data: [{ id: copy.id ?? "new" }], error: null }),
          };
        },
        update(row: Row) {
          if (blocked.has(table)) throw new Error(`blocked table ${table}`);
          touched.push(table);
          const filters: [string, unknown][] = [];
          const api = {
            eq(column: string, value: unknown) {
              filters.push([column, value]);
              return api;
            },
            select: async () => {
              const matched = (tables[table] ?? []).filter((item) =>
                filters.every(([column, value]) => item[column] === value),
              );
              for (const item of matched) Object.assign(item, structuredClone(row));
              const ids = matched.map((item) => String(item.id ?? ""));
              writes.push({ op: "update", table, row: structuredClone(row), ids });
              return { data: matched.map((item) => ({ id: item.id })), error: null };
            },
          };
          return api;
        },
      };
    },
    storage: {
      from() {
        return {
          upload: async () => ({ error: null }),
          remove: async () => ({ error: null }),
          createSignedUrl: async (path: string) => ({
            data: {
              signedUrl: `http://127.0.0.1:54321/storage/v1/object/sign/post-draft-images/${path}?token=t`,
            },
            error: null,
          }),
        };
      },
    },
  };

  return { tables, writes, touched, supabase: supabase as unknown as SupabaseClient };
}

function resultOf(reply: string, images?: string[]) {
  return {
    generationId: "99999999-9999-4999-8999-999999999999",
    modelId: "fixture/post",
    reply,
    inputTokens: 1,
    outputTokens: 1,
    imageCount: images ? 1 : null,
    costUsd: 0.01,
    ...(images ? { images } : {}),
  };
}

test("the parked-post update still refuses a new draft on anything but the open capture", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261207010000_reopen_parked_draft.sql"),
    "utf8",
  );
  expect(sql).toContain("create or replace function private.guard_post_draft()");
  expect(sql).toContain("tg_op = 'INSERT'");
  expect(sql).toContain("and status = 'open'");
  expect(sql).toContain("status in ('open', 'draft')");
  expect(sql).toContain("A draft stays on the brief version it was made for");
  expect(sql).not.toMatch(/drop\s+table/i);
  expect(sql.toLowerCase()).not.toMatch(/delete\s+from/);
});

test("loading by id uses that post's brief version, its later picture prompt, and hides other workspaces", async () => {
  const db = memory();
  const view = await loadDraftById(db.supabase, workspaceId, oldDraftId);
  expect(view?.draftId).toBe(oldDraftId);
  expect(view?.hook).toBe("Hook from the first brief.");
  expect(view?.canFinish).toBe(false);
  expect(view?.variants).toHaveLength(1);
  expect(view?.variants[0]?.ratio).toBe("4:5");
  expect(view?.variants[0]?.imagePrompts.map((item) => item.prompt)).toEqual([laterPicturePrompt]);
  expect(view?.variants[0]?.captions[0]?.prompts.map((item) => item.prompt)).toEqual([captionPrompt]);
  expect(view?.variants[0]?.captionAhead).toBe(false);
  expect(view?.variants[0]?.captions[0]?.caption).toBe("Wear gloves.");
  expect(view?.variants[0]?.imageUrl).toContain(`${laterPictureId}.png`);
  expect(db.touched).not.toContain("post_inputs");
  expect(db.touched).not.toContain("post_briefs");

  expect(await loadDraftById(db.supabase, workspaceId, foreignDraftId)).toBeNull();
  expect(await loadDraftById(db.supabase, workspaceId, "nope")).toBeNull();
  expect(await loadDraftById(db.supabase, workspaceId, "99999999-9999-4999-8999-999999999999")).toBeNull();

  const leak = memory({ ignoreEq: ["workspace_id"] });
  expect(await loadDraftById(leak.supabase, workspaceId, foreignDraftId)).toBeNull();
  expect(leak.touched).not.toContain("post_inputs");
});

test("redo on an old draft updates only that draft and does not touch the open post", async () => {
  const db = memory();
  const openBefore = structuredClone(db.tables.post_drafts?.find((row) => row.id === openDraftId));
  const siblingBefore = structuredClone(db.tables.post_drafts?.find((row) => row.id === siblingId));
  const sent: GenerateRequest[] = [];
  const outcome = await redoDraftById(db.supabase, {
    workspaceId,
    userId,
    draftId: oldDraftId,
    piece: "image",
    handleId,
    generateImpl: async (request) => {
      sent.push(request);
      if (request.qualityTier === "draft") {
        return resultOf(
          JSON.stringify({
            imagePrompt: "A low side view of the first post jar on a stone ledge, cool light, no words on the picture.",
          }),
        );
      }
      return resultOf("Image ready.", [PNG]);
    },
  });

  expect(outcome).toEqual({ error: null, saved: true });
  expect(sent.map((request) => request.qualityTier)).toEqual(["draft", "best", "draft"]);
  expect(sent[0]?.prompt).toContain(laterPicturePrompt);
  expect(sent[0]?.prompt).toContain(firstPicturePrompt);
  expect(sent[0]?.prompt).not.toContain(openImagePrompt);
  expect(sent[0]?.prompt).not.toContain(newestImagePrompt);
  const picture = sent[1]?.prompt ?? "";
  expect(picture).toContain("stone ledge");
  expect(picture).not.toContain(firstImagePrompt);
  expect(picture).toContain("GLOVES");
  expect(picture).toContain("a jar from the first post");
  expect(picture).not.toContain("OPENWORD");
  expect(picture).not.toContain("the open post subject");
  expect(picture).not.toContain(newestImagePrompt);
  expect(picture).not.toContain(openImagePrompt);
  expect(picture.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(picture).not.toBe(laterPicturePrompt);
  expect(db.touched).not.toContain("post_inputs");
  expect(db.touched).not.toContain("post_briefs");

  const inserted = db.writes.filter((write) => write.op === "insert");
  expect(inserted.map((write) => write.table)).toEqual(["post_draft_pictures"]);
  expect(inserted[0]?.row.post_draft_id).toBe(oldDraftId);
  expect(JSON.stringify(inserted[0]?.row.calls)).toContain("stone ledge");
  expect(JSON.stringify(inserted[0]?.row.calls)).not.toContain(newestImagePrompt);

  const updates = db.writes.filter((write) => write.op === "update");
  expect(updates.map((write) => write.table)).toEqual(["post_drafts", "post_drafts"]);
  expect(updates[0]?.ids).toEqual([oldDraftId]);
  expect(updates[0]?.row).toEqual({ chosen_picture_kind: "unset", chosen_picture_id: null });
  expect(updates[1]?.ids).toEqual([oldDraftId]);
  expect(updates[1]?.row).toEqual({ notice: "" });

  expect(db.tables.post_drafts?.find((row) => row.id === openDraftId)).toEqual(openBefore);
  expect(db.tables.post_drafts?.find((row) => row.id === siblingId)).toEqual(siblingBefore);
  expect(await redoDraftById(db.supabase, { workspaceId, userId, draftId: foreignDraftId, piece: "image", handleId })).toEqual({
    error: DRAFT_NOT_FOUND_MESSAGE,
    saved: false,
  });
});

test("redo both on a reopened post uses that post's caption, then a picture aligned to the new one", async () => {
  const db = memory();
  const openBefore = structuredClone(db.tables.post_drafts?.find((row) => row.id === openDraftId));
  const versionsBefore = structuredClone(db.tables.post_brief_versions);
  const sent: GenerateRequest[] = [];
  const outcome = await redoDraftById(db.supabase, {
    workspaceId,
    userId,
    draftId: oldDraftId,
    piece: "both",
    handleId,
    generateImpl: async (request) => {
      sent.push(request);
      if (request.assetType === "image") return resultOf("Image ready.", [PNG]);
      return resultOf(
        JSON.stringify({
          caption: "A new line for the saved post.",
          hashtags: ["#fresh"],
          altText: "The first jar.",
          onImageText: "FORGE",
          subject: "the first post jar",
        }),
      );
    },
  });
  expect(outcome).toEqual({ error: null, saved: true });
  expect(sent.map((request) => `${request.assetType}/${request.qualityTier}`)).toEqual([
    "text/best",
    "text/draft",
    "image/best",
    "text/draft",
  ]);
  expect(sent[0]?.prompt).toContain("Hook from the first brief.");
  expect(sent[0]?.prompt).not.toContain("Hook from the open post.");
  expect(sent[1]?.prompt).toContain(laterPicturePrompt);
  expect(sent[1]?.prompt).not.toContain(openImagePrompt);
  const picture = sent[2]?.prompt ?? "";
  expect(picture).toContain("FORGE");
  expect(picture).toContain("the first post jar");
  expect(picture).toContain(firstImagePrompt);
  expect(picture).toContain("use a noticeably different composition than before");
  expect(picture).not.toBe(laterPicturePrompt);
  expect(picture).not.toContain(newestImagePrompt);
  expect(picture).not.toContain(openImagePrompt);
  expect(picture).not.toContain("OPENWORD");
  expect(picture.match(/Aspect ratio:/g)).toHaveLength(1);
  const inserted = db.writes.filter((write) => write.op === "insert");
  expect(inserted.map((write) => write.table)).toEqual(["post_draft_caption_takes", "post_draft_pictures"]);
  expect(inserted[0]?.row.post_draft_id).toBe(oldDraftId);
  expect(inserted[0]?.row.caption).toBe("A new line for the saved post.");
  expect(inserted[1]?.row.post_draft_id).toBe(oldDraftId);
  expect(db.tables.post_drafts?.find((row) => row.id === openDraftId)).toEqual(openBefore);
  expect(db.tables.post_brief_versions).toEqual(versionsBefore);
});
