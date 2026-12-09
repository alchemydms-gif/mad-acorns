import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import {
  continueLastDraft,
  loadNewPostScreen,
  loadPostDraft,
  beginPhotoStartInput,
  startBlankPost,
} from "./post-inputs";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const openId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const olderId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const linkId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ideaSetId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const briefId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const photoId = "12121212-1212-4121-8121-121212121212";
const photoOnlyId = "34343434-3434-4343-8343-343434343434";

type Row = Record<string, unknown>;

function input(id: string, status: "open" | "draft", note: string, updatedAt: string) {
  return {
    id,
    workspace_id: workspaceId,
    note,
    status,
    created_at: updatedAt,
    updated_at: updatedAt,
  };
}

function photo(postInputId: string) {
  return {
    id: photoId,
    workspace_id: workspaceId,
    post_input_id: postInputId,
    kind: "image",
    path: `${workspaceId}/${postInputId}/desk.jpg`,
    size_bytes: 1200,
    content_type: "image/jpeg",
    file_name: "desk.jpg",
    link_url: null,
    link_readable: null,
    created_at: "2026-12-05T12:00:01.000Z",
  };
}

function link(postInputId: string) {
  return {
    id: linkId,
    workspace_id: workspaceId,
    post_input_id: postInputId,
    kind: "link",
    path: null,
    size_bytes: null,
    content_type: null,
    file_name: null,
    link_url: "https://seriouseats.com/hot-sauce-guide",
    link_readable: null,
    created_at: "2026-12-05T12:00:01.000Z",
  };
}

function memory(tables: Record<string, Row[]>) {
  const inserts: string[] = [];
  let tick = 20;
  let insertedCount = 0;
  const stamp = () => {
    tick += 1;
    return `2026-12-05T12:00:${String(tick).padStart(2, "0")}.000Z`;
  };
  const supabase = {
    from(table: string) {
      if (!tables[table]) tables[table] = [];
      const rows = tables[table];
      const filters: [string, unknown][] = [];
      const orders: { col: string; asc: boolean }[] = [];
      let limit: number | null = null;
      let op: "select" | "update" | "delete" | "insert" = "select";
      let patch: Row | null = null;
      let inserted: Row | null = null;
      const matches = (row: Row) => filters.every(([col, value]) => row[col] === value);
      const ordered = (list: Row[]) => {
        const copy = [...list];
        copy.sort((a, b) => {
          for (const order of orders) {
            const left = String(a[order.col] ?? "");
            const right = String(b[order.col] ?? "");
            if (left < right) return order.asc ? -1 : 1;
            if (left > right) return order.asc ? 1 : -1;
          }
          return 0;
        });
        return limit === null ? copy : copy.slice(0, limit);
      };
      const execute = () => {
        if (op === "insert" && inserted) {
          inserts.push(table);
          insertedCount += 1;
          const row = {
            id: `99999999-9999-4999-8999-${String(insertedCount).padStart(12, "0")}`,
            created_at: stamp(),
            ...inserted,
            updated_at: stamp(),
          };
          rows.push(row);
          return { data: [{ ...row }], error: null as null };
        }
        if (op === "update" && patch) {
          const matched = rows.filter(matches);
          for (const row of matched) Object.assign(row, patch, { updated_at: stamp() });
          return { data: ordered(matched).map((row) => ({ ...row })), error: null as null };
        }
        if (op === "delete") {
          const kept: Row[] = [];
          const removed: Row[] = [];
          for (const row of rows) {
            if (matches(row)) removed.push({ ...row });
            else kept.push(row);
          }
          rows.splice(0, rows.length, ...kept);
          return { data: ordered(removed), error: null as null };
        }
        return { data: ordered(rows.filter(matches)).map((row) => ({ ...row })), error: null as null };
      };
      const api = {
        select() {
          return api;
        },
        insert(row: Row) {
          op = "insert";
          inserted = row;
          return api;
        },
        update(row: Row) {
          op = "update";
          patch = row;
          return api;
        },
        delete() {
          op = "delete";
          return api;
        },
        eq(col: string, value: unknown) {
          filters.push([col, value]);
          return api;
        },
        order(col: string, options?: { ascending?: boolean }) {
          orders.push({ col, asc: options?.ascending !== false });
          return api;
        },
        limit(count: number) {
          limit = count;
          return api;
        },
        maybeSingle: async () => {
          const result = execute();
          const data = result.data ?? [];
          if (data.length > 1) return { data: null, error: { message: "multiple", code: "PGRST116" } };
          return { data: data[0] ?? null, error: null };
        },
        single: async () => {
          const result = execute();
          const data = result.data ?? [];
          if (data.length !== 1) return { data: null, error: { message: "single" } };
          return { data: data[0], error: null };
        },
        then(resolve: (value: { data: Row[] | null; error: null }) => unknown, reject?: (reason: unknown) => unknown) {
          return Promise.resolve(execute()).then(resolve, reject);
        },
      };
      return api;
    },
    inserts,
  };
  return supabase;
}

function db(tables: Record<string, Row[]>) {
  const store = memory(tables);
  return { store, supabase: store as unknown as SupabaseClient };
}

function notes(tables: Record<string, Row[]>) {
  return (tables.post_inputs ?? []).map((row) => `${row.status}:${row.note}`);
}

test("New post parks a filled capture and does not insert a row", async () => {
  const tables = {
    post_inputs: [input(openId, "open", "Garden peppers", "2026-12-05T12:00:01.000Z")],
    post_inspirations: [link(openId)],
  };
  const { store, supabase } = db(tables);
  await startBlankPost(supabase, workspaceId);
  await startBlankPost(supabase, workspaceId);
  expect(store.inserts).toEqual([]);
  expect(tables.post_inputs).toHaveLength(1);
  expect(notes(tables)).toEqual(["draft:Garden peppers"]);
  expect(tables.post_inspirations).toHaveLength(1);
  const screen = await loadNewPostScreen(supabase, workspaceId);
  expect(screen).toMatchObject({ note: "", items: [], continueDraft: true });
});

test("an empty capture is not parked and repeated New post adds no rows", async () => {
  const tables = { post_inputs: [input(openId, "open", "   ", "2026-12-05T12:00:01.000Z")] };
  const { store, supabase } = db(tables);
  await startBlankPost(supabase, workspaceId);
  await startBlankPost(supabase, workspaceId);
  await startBlankPost(supabase, workspaceId);
  expect(store.inserts).toEqual([]);
  expect(notes(tables)).toEqual(["open:   "]);
  const screen = await loadNewPostScreen(supabase, workspaceId);
  expect(screen.continueDraft).toBe(false);
});

test("New post with nothing saved inserts nothing and offers no draft", async () => {
  const tables: Record<string, Row[]> = {};
  const { store, supabase } = db(tables);
  await startBlankPost(supabase, workspaceId);
  expect(store.inserts).toEqual([]);
  expect(tables.post_inputs ?? []).toHaveLength(0);
  expect((await loadNewPostScreen(supabase, workspaceId)).continueDraft).toBe(false);
});

test("a photo start does not park an empty open capture", async () => {
  const tables = { post_inputs: [input(openId, "open", "", "2026-12-05T12:00:01.000Z")] };
  const { store, supabase } = db(tables);
  const fresh = await beginPhotoStartInput(supabase, workspaceId);
  expect(fresh.id).toBe(openId);
  expect(fresh.status).toBe("open");
  expect(store.inserts).toEqual([]);
  expect(notes(tables)).toEqual(["open:"]);
  expect((await loadNewPostScreen(supabase, workspaceId)).continueDraft).toBe(false);
});

test("a photo start reuses a photo-only capture and leaves the real draft in place", async () => {
  const tables = {
    post_inputs: [
      input(olderId, "draft", "Tailgating with my daughter", "2026-12-05T12:00:01.000Z"),
      input(photoOnlyId, "open", "", "2026-12-05T12:00:04.000Z"),
    ],
    post_inspirations: [photo(photoOnlyId)],
    post_photo_originals: [{ id: photoId, post_input_id: photoOnlyId, path: `${workspaceId}/${photoOnlyId}/original.png` }],
  };
  const { store, supabase } = db(tables);
  const fresh = await beginPhotoStartInput(supabase, workspaceId);
  expect(fresh.id).toBe(photoOnlyId);
  expect(fresh.status).toBe("open");
  expect(store.inserts).toEqual([]);
  expect(notes(tables)).toContain("draft:Tailgating with my daughter");
  expect(notes(tables)).toContain("open:");
  expect(tables.post_inspirations).toHaveLength(1);
  expect(tables.post_photo_originals).toHaveLength(1);
  const screen = await loadNewPostScreen(supabase, workspaceId);
  expect(screen.continueDraft).toBe(true);
  expect(screen.items).toHaveLength(1);
});

test("New post leaves a photo-only capture open so the real draft stays available", async () => {
  const tables = {
    post_inputs: [
      input(olderId, "draft", "Tailgating with my daughter", "2026-12-05T12:00:01.000Z"),
      input(photoOnlyId, "open", "", "2026-12-05T12:00:04.000Z"),
    ],
    post_inspirations: [photo(photoOnlyId)],
  };
  const { store, supabase } = db(tables);
  await startBlankPost(supabase, workspaceId);
  expect(store.inserts).toEqual([]);
  expect(tables.post_inputs.find((row) => row.id === photoOnlyId)?.status).toBe("open");
  expect(notes(tables)).toContain("draft:Tailgating with my daughter");
  expect(tables.post_inspirations).toHaveLength(1);
  expect((await loadNewPostScreen(supabase, workspaceId)).continueDraft).toBe(true);
});

test("continue skips a newer photo-only leftover and restores the real draft", async () => {
  const tables = {
    post_inputs: [
      input(olderId, "draft", "Tailgating with my daughter", "2026-12-05T12:00:01.000Z"),
      input(photoOnlyId, "draft", "", "2026-12-05T12:00:06.000Z"),
      input(openId, "open", "", "2026-12-05T12:00:07.000Z"),
    ],
    post_inspirations: [photo(photoOnlyId)],
  };
  const { supabase } = db(tables);
  expect((await loadNewPostScreen(supabase, workspaceId)).continueDraft).toBe(true);
  await continueLastDraft(supabase, workspaceId);
  expect(notes(tables)).toContain("open:Tailgating with my daughter");
  expect(notes(tables)).toContain("draft:");
  expect(tables.post_inspirations).toHaveLength(1);
  expect(tables.post_inputs.find((row) => row.id === photoOnlyId)?.status).toBe("draft");
  const restored = await loadPostDraft(supabase, workspaceId);
  expect(restored.note).toBe("Tailgating with my daughter");
});

test("a photo start parks an open post that already has an idea and opens a blank one", async () => {
  const tables = {
    post_inputs: [input(openId, "open", "Tailgating with my daughter", "2026-12-05T12:00:01.000Z")],
    post_briefs: [{ id: briefId, post_input_id: openId }],
    post_idea_sets: [{ id: ideaSetId, post_input_id: openId }],
  };
  const { supabase } = db(tables);
  const fresh = await beginPhotoStartInput(supabase, workspaceId);
  expect(fresh.id).not.toBe(openId);
  expect(fresh.note).toBe("");
  expect(fresh.status).toBe("open");
  expect(notes(tables)).toContain("draft:Tailgating with my daughter");
  expect(notes(tables)).toContain("open:");
  const again = await beginPhotoStartInput(supabase, workspaceId);
  expect(again.id).toBe(fresh.id);
  expect(tables.post_briefs).toEqual([{ id: briefId, post_input_id: openId }]);
});

test("a note-free capture with a link, ideas, or a brief is kept", async () => {
  const withLink = {
    post_inputs: [input(openId, "open", "", "2026-12-05T12:00:01.000Z")],
    post_inspirations: [link(openId)],
  };
  await startBlankPost(db(withLink).supabase, workspaceId);
  expect(notes(withLink)).toEqual(["draft:"]);

  const withIdeas = {
    post_inputs: [input(openId, "open", "", "2026-12-05T12:00:01.000Z")],
    post_idea_sets: [{ id: ideaSetId, post_input_id: openId }],
  };
  await startBlankPost(db(withIdeas).supabase, workspaceId);
  expect(notes(withIdeas)).toEqual(["draft:"]);

  const withBrief = {
    post_inputs: [input(openId, "open", "", "2026-12-05T12:00:01.000Z")],
    post_briefs: [{ id: briefId, post_input_id: openId }],
  };
  await startBlankPost(db(withBrief).supabase, workspaceId);
  expect(notes(withBrief)).toEqual(["draft:"]);
});

test("continue restores the parked note and link, and only the newest draft", async () => {
  const tables = {
    post_inputs: [
      input(olderId, "draft", "Older peppers", "2026-12-05T12:00:01.000Z"),
      input(openId, "open", "Garden peppers", "2026-12-05T12:00:02.000Z"),
    ],
    post_inspirations: [link(openId)],
  };
  const { supabase } = db(tables);
  await startBlankPost(supabase, workspaceId);
  expect((await loadPostDraft(supabase, workspaceId))).toEqual({ note: "", items: [] });
  await continueLastDraft(supabase, workspaceId);
  const restored = await loadPostDraft(supabase, workspaceId);
  expect(restored.note).toBe("Garden peppers");
  expect(restored.items.map((item) => (item.kind === "link" ? item.url : item.fileName))).toEqual([
    "https://seriouseats.com/hot-sauce-guide",
  ]);
  expect(notes(tables).sort()).toEqual(["draft:Older peppers", "open:Garden peppers"].sort());
  const screen = await loadNewPostScreen(supabase, workspaceId);
  expect(screen.continueDraft).toBe(false);
  expect(screen.note).toBe("Garden peppers");
});

test("continue skips an empty parked row and does not replace a post in progress", async () => {
  const skipped = {
    post_inputs: [
      input(olderId, "draft", "Kept", "2026-12-05T12:00:01.000Z"),
      input(openId, "draft", "", "2026-12-05T12:00:05.000Z"),
    ],
  };
  const { supabase } = db(skipped);
  await continueLastDraft(supabase, workspaceId);
  expect(notes(skipped).sort()).toEqual(["draft:", "open:Kept"].sort());

  const busy = {
    post_inputs: [
      input(olderId, "draft", "Old", "2026-12-05T12:00:01.000Z"),
      input(openId, "open", "Current", "2026-12-05T12:00:02.000Z"),
    ],
  };
  await continueLastDraft(db(busy).supabase, workspaceId);
  expect(notes(busy).sort()).toEqual(["draft:Old", "open:Current"].sort());
});

test("continue drops an empty open shell and reopens the draft", async () => {
  const tables = {
    post_inputs: [
      input(olderId, "draft", "Garden peppers", "2026-12-05T12:00:01.000Z"),
      input(openId, "open", "", "2026-12-05T12:00:03.000Z"),
    ],
    post_inspirations: [link(olderId)],
  };
  const { store, supabase } = db(tables);
  await continueLastDraft(supabase, workspaceId);
  expect(store.inserts).toEqual([]);
  expect(tables.post_inputs).toHaveLength(1);
  expect(notes(tables)).toEqual(["open:Garden peppers"]);
  expect(tables.post_inputs[0]?.id).toBe(olderId);
  const restored = await loadPostDraft(supabase, workspaceId);
  expect(restored.note).toBe("Garden peppers");
  expect(restored.items).toHaveLength(1);
});
