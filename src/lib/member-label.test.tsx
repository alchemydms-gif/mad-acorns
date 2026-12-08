import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { RemovedMemberSpend } from "@/components/removed-member-spend";
import { memberLabel, REMOVED_MEMBER } from "@/lib/member-label";
import { removedMemberSpendLine, removedMemberSpendRows } from "@/lib/removed-member-spend";

test("a null user is a removed member and a real id is not", () => {
  expect(memberLabel(null)).toBe(REMOVED_MEMBER);
  expect(memberLabel("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")).toBe("");
});

test("admin spend rows keep the cost and name a null user", () => {
  const rows = removedMemberSpendRows([
    { id: "row-1", model_id: "test/model", cost_usd: "1.250000", user_id: null },
    { id: "row-2", model_id: "test/model", cost_usd: 0.5, user_id: "user-1" },
    { id: "row-3", model_id: "test/model", cost_usd: "nope", user_id: null },
  ]);
  expect(rows).toEqual([
    { id: "row-1", modelId: "test/model", costLabel: "$1.25", memberLabel: "Removed member" },
  ]);
  const [row] = rows;
  if (!row) throw new Error("missing spend row");
  expect(removedMemberSpendLine(row)).toBe("Removed member · test/model · $1.25");
  const html = renderToStaticMarkup(<RemovedMemberSpend rows={rows} />);
  expect(html).toContain("Removed member");
  expect(html).toContain("$1.25");
  expect(html).toContain("Spend from people who were removed");
  expect(renderToStaticMarkup(<RemovedMemberSpend rows={[]} />)).toBe("");
});

test("the revoke migration does not change the invite check", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261208190000_revoke_invite.sql"),
    "utf8",
  );
  expect(sql).not.toMatch(/function public\.email_is_invited/);
  expect(sql).not.toMatch(/grant execute on function public\.email_is_invited/);
  expect(sql).toContain("on delete set null");
  expect(sql).toContain("revoke_invite");
  expect(sql).not.toMatch(/drop\s+table/i);
  expect(sql.toLowerCase()).not.toMatch(/\btruncate\b/);
});
