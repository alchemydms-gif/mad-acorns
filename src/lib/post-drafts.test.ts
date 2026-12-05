import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { SpendCapError } from "@/lib/ai/gateway";
import { draftImagePath, isDraftImageUrl, makeErrorMessage } from "@/lib/post-drafts";
import { POST_CAP_MESSAGE } from "@/lib/brief-view";
import { draftProgress, POST_CAP_OFF_MESSAGE, POST_MIGRATION_MESSAGE } from "@/lib/post-view";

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
});
