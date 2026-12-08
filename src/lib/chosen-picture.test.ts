import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ORIGINAL_PICTURE_ID } from "@/lib/picture-edit";
import { shownImagePath } from "@/lib/post-drafts";
import {
  CHOOSE_PICTURE_REFUSED,
  chosenLaterRow,
  chosenPictureIdForView,
  chosenPictureIdFromRow,
  choosePictureVersion,
  ORIGINAL_PICTURE_CHOICE,
  pictureChoiceFromId,
  resolveChosenPicture,
  UNSET_PICTURE_CHOICE,
} from "@/lib/chosen-picture";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const draftId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const otherDraftId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const pictureId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const otherPictureId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const originalPath = `${workspaceId}/${draftId}/picture.png`;

test("the migration remembers a picture on this post and can run twice", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261208230000_remember_chosen_version.sql"),
    "utf8",
  );
  expect(sql).toContain("add column if not exists chosen_picture_id");
  expect(sql).toContain("add column if not exists chosen_picture_kind");
  expect(sql).toContain("on delete set null");
  expect(sql).toContain("post_draft_id = new.id");
  expect(sql).toContain("workspace_id = new.workspace_id");
  expect(sql).toContain("drop trigger if exists post_drafts_guard_chosen_picture");
  expect(sql).toContain("drop constraint if exists post_drafts_chosen_picture_id_fkey");
  expect(sql).not.toMatch(/drop\s+table/i);
  expect(sql).not.toMatch(/drop\s+column/i);
  expect(sql.toLowerCase()).not.toMatch(/delete\s+from/);
  expect(sql.toLowerCase()).not.toMatch(/\btruncate\b/);
  expect(ORIGINAL_PICTURE_CHOICE).toBe(ORIGINAL_PICTURE_ID);
});

test("a missing or deleted choice falls back to the newest picture", () => {
  const original = { id: "original", createdAt: "", path: originalPath };
  const older = { id: pictureId, createdAt: "2026-12-06T00:00:00Z", path: `${workspaceId}/${draftId}/${pictureId}.png` };
  const newer = { id: otherPictureId, createdAt: "2026-12-06T01:00:00Z", path: `${workspaceId}/${draftId}/${otherPictureId}.png` };
  const later = [older, newer];

  expect(resolveChosenPicture(original, later, UNSET_PICTURE_CHOICE)?.id).toBe(otherPictureId);
  expect(resolveChosenPicture(original, [], UNSET_PICTURE_CHOICE)?.id).toBe("original");
  expect(resolveChosenPicture(original, later, pictureChoiceFromId("original"))?.path).toBe(originalPath);
  expect(resolveChosenPicture(original, later, pictureChoiceFromId(older.id))?.id).toBe(pictureId);
  expect(resolveChosenPicture(original, later, pictureChoiceFromId("ffffffff-ffff-4fff-8fff-ffffffffffff"))?.id).toBe(otherPictureId);
  expect(chosenPictureIdForView(["original", older.id, newer.id], pictureChoiceFromId(older.id))).toBe(older.id);
  expect(chosenPictureIdForView(["original", newer.id], pictureChoiceFromId(older.id))).toBeNull();
  expect(chosenPictureIdFromRow("picture", null)).toBeNull();
  expect(chosenPictureIdFromRow("original", pictureId)).toBe("original");
  expect(chosenLaterRow(later, pictureChoiceFromId("original"))).toBeNull();
  expect(chosenLaterRow(later, UNSET_PICTURE_CHOICE)?.id).toBe(otherPictureId);

  expect(shownImagePath(originalPath, later)).toBe(newer.path);
  expect(shownImagePath(originalPath, later, pictureChoiceFromId("original"))).toBe(originalPath);
  expect(shownImagePath(originalPath, later, pictureChoiceFromId(older.id))).toBe(older.path);
  expect(shownImagePath(originalPath, later, pictureChoiceFromId("ffffffff-ffff-4fff-8fff-ffffffffffff"))).toBe(newer.path);
});

type DraftState = {
  id: string;
  workspace_id: string;
  image_path: string | null;
  chosen_picture_kind: string;
  chosen_picture_id: string | null;
};

function memoryClient(input: { draft: DraftState | null; pictures: { id: string; post_draft_id: string; workspace_id: string }[] }) {
  const calls: string[] = [];
  const supabase = {
    from(table: string) {
      calls.push(table);
      if (table === "generations" || table === "workspace_monthly_spend") throw new Error(`spend path touched ${table}`);
      const filters: [string, unknown][] = [];
      const matches = (row: Record<string, unknown>) => filters.every(([column, value]) => row[column] === value);
      const api = {
        select() {
          return api;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return api;
        },
        async maybeSingle() {
          if (table === "post_drafts") {
            const row = input.draft;
            return { data: row && matches(row) ? row : null, error: null };
          }
          const row = input.pictures.find((picture) => matches(picture));
          return { data: row ?? null, error: null };
        },
        update(patch: Record<string, unknown>) {
          const updateApi = {
            eq(column: string, value: unknown) {
              filters.push([column, value]);
              return updateApi;
            },
            async select() {
              if (table !== "post_drafts" || !input.draft || !matches(input.draft)) return { data: [], error: null };
              Object.assign(input.draft, patch);
              return { data: [{ id: input.draft.id }], error: null };
            },
          };
          return updateApi;
        },
      };
      return api;
    },
  };
  return { calls, supabase: supabase as unknown as SupabaseClient };
}

test("choosing a version writes this post only and does not call a model", async () => {
  const draft: DraftState = {
    id: draftId,
    workspace_id: workspaceId,
    image_path: originalPath,
    chosen_picture_kind: "unset",
    chosen_picture_id: null,
  };
  const saved = memoryClient({
    draft,
    pictures: [
      { id: pictureId, post_draft_id: draftId, workspace_id: workspaceId },
      { id: otherPictureId, post_draft_id: otherDraftId, workspace_id: workspaceId },
    ],
  });

  const picked = await choosePictureVersion(saved.supabase, { workspaceId, draftId, pictureId });
  expect(picked).toEqual({ error: null });
  expect(draft.chosen_picture_kind).toBe("picture");
  expect(draft.chosen_picture_id).toBe(pictureId);
  expect(saved.calls).not.toContain("generations");
  expect(saved.calls).not.toContain("workspace_monthly_spend");

  const original = await choosePictureVersion(saved.supabase, {
    workspaceId,
    draftId,
    pictureId: ORIGINAL_PICTURE_CHOICE,
  });
  expect(original).toEqual({ error: null });
  expect(draft.chosen_picture_kind).toBe("original");
  expect(draft.chosen_picture_id).toBeNull();

  const refused = await choosePictureVersion(saved.supabase, { workspaceId, draftId, pictureId: otherPictureId });
  expect(refused).toEqual({ error: CHOOSE_PICTURE_REFUSED });
  expect(draft.chosen_picture_kind).toBe("original");
  expect(draft.chosen_picture_id).toBeNull();
  expect(saved.calls).not.toContain("generations");
});
