import { expect, test } from "vitest";
import { planInvite } from "./invite-plan.mjs";

test("a named invite creates that person's own workspace", () => {
  expect(planInvite({ workspaceName: "  Sister  " })).toEqual({
    ok: true,
    workspaceId: null,
    workspaceName: "Sister",
    role: "owner",
  });
});

test("a join invite keeps the requested role", () => {
  expect(planInvite({ workspaceId: "room-1", role: "member" })).toMatchObject({
    ok: true,
    workspaceId: "room-1",
    role: "member",
  });
});

test("rejects both targets, neither target, and a bad role", () => {
  expect(planInvite({ workspaceId: "room-1", workspaceName: "Sister" }).ok).toBe(false);
  expect(planInvite({}).ok).toBe(false);
  expect(planInvite({ workspaceId: "room-1", role: "admin" }).ok).toBe(false);
  expect(planInvite({ workspaceName: "x".repeat(81) }).ok).toBe(false);
});
