import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, expect, test } from "vitest";
import ws from "ws";

if (typeof globalThis.WebSocket === "undefined") {
  globalThis.WebSocket = ws as unknown as typeof globalThis.WebSocket;
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.API_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY;

if (!url || !anonKey || !serviceKey) {
  throw new Error("Missing local Supabase env.");
}

const apiHost = new URL(url).hostname;
if (apiHost !== "127.0.0.1" && apiHost !== "localhost") {
  throw new Error(`Refusing to run revoke tests against ${apiHost}.`);
}

const localUrl = url;
const localAnonKey = anonKey;
const localServiceKey = serviceKey;
const password = randomPassword();
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const admin = createClient(localUrl, localServiceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const createdUsers: string[] = [];
const createdWorkspaces: string[] = [];
const createdFiles: string[] = [];

function randomPassword() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64url");
}

function userClient() {
  return createClient(localUrl, localAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function createUser(email: string): Promise<{ id: string; client: SupabaseClient }> {
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw new Error(created.error?.message ?? email);
  createdUsers.push(created.data.user.id);
  const client = userClient();
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error || !signedIn.data.user) throw new Error(signedIn.error?.message ?? email);
  return { id: created.data.user.id, client };
}

async function workspace(name: string, ownerId: string, cap = 10): Promise<string> {
  const inserted = await admin
    .from("workspaces")
    .insert({ name, created_by: ownerId, monthly_spend_cap_usd: cap })
    .select("id")
    .single();
  if (inserted.error || !inserted.data) throw new Error(inserted.error?.message ?? name);
  createdWorkspaces.push(inserted.data.id);
  const member = await admin.from("workspace_members").insert({
    workspace_id: inserted.data.id,
    user_id: ownerId,
    role: "owner",
  });
  if (member.error) throw new Error(member.error.message);
  return inserted.data.id;
}

async function inviteMember(email: string, userId: string, workspaceId: string, role: "member" | "owner") {
  const saved = await admin.from("invites").upsert(
    { email, workspace_id: workspaceId, workspace_name: null, role },
    { onConflict: "email" },
  );
  if (saved.error) throw new Error(saved.error.message);
  const placed = await admin.rpc("provision_invited_user", { target_user: userId });
  if (placed.error) throw new Error(placed.error.message);
}

async function logSpend(workspaceId: string, userId: string, cost: number, prompt: string, suffix: string) {
  const inserted = await admin
    .from("generations")
    .insert({
      workspace_id: workspaceId,
      user_id: userId,
      model_id: "test/model",
      prompt,
      cost_usd: cost,
      provider_generation_id: `gen-revoke${suffix}`,
      ceiling_usd: cost,
      cost_is_actual: true,
    })
    .select("id, cost_usd")
    .single();
  if (inserted.error || !inserted.data) throw new Error(inserted.error?.message ?? "generation");
  return inserted.data;
}

async function ledger(workspaceId: string) {
  const rows = await admin
    .from("generations")
    .select("id, user_id, cost_usd")
    .eq("workspace_id", workspaceId)
    .order("id");
  if (rows.error) throw new Error(rows.error.message);
  return rows.data ?? [];
}

async function monthSpend(client: SupabaseClient, workspaceId: string) {
  const view = await client.from("workspace_monthly_spend").select("spend_usd").eq("workspace_id", workspaceId).single();
  if (view.error) throw new Error(view.error.message);
  return view.data?.spend_usd;
}

async function userExists(userId: string): Promise<boolean> {
  const found = await admin.auth.admin.getUserById(userId);
  return Boolean(found.data.user) && !found.error;
}

afterAll(async () => {
  if (createdFiles.length > 0) await admin.storage.from("post-draft-images").remove(createdFiles);
  if (createdWorkspaces.length > 0) await admin.from("workspaces").delete().in("id", createdWorkspaces);
  for (const userId of createdUsers) {
    await admin.auth.admin.deleteUser(userId);
  }
}, 30_000);

test("revoking a member removes the membership, deletes the account, and keeps the spend", async () => {
  const owner = await createUser("revoke-owner@example.com");
  const member = await createUser("revoke-member@example.com");
  const room = await workspace("Revoke room", owner.id);
  await inviteMember("revoke-member@example.com", member.id, room, "member");
  const granted = await admin.from("app_admins").upsert({ user_id: member.id }, { onConflict: "user_id" });
  expect(granted.error).toBeNull();

  const memberSpend = await logSpend(room, member.id, 1.25, "member prompt", "member01");
  const ownerSpend = await logSpend(room, owner.id, 0.75, "owner prompt", "owner001");
  const handle = await admin
    .from("handles")
    .insert({ workspace_id: room, platform: "Instagram", name: "@revoke.stays" })
    .select("id")
    .single();
  expect(handle.error).toBeNull();
  const path = `${room}/revoke-check/picture.png`;
  createdFiles.push(path);
  const uploaded = await admin.storage.from("post-draft-images").upload(path, png, { contentType: "image/png" });
  expect(uploaded.error).toBeNull();

  const before = await ledger(room);
  const beforeMonth = await monthSpend(owner.client, room);
  expect(before).toHaveLength(2);

  const revoked = await admin.rpc("revoke_invite", { target_email: "revoke-member@example.com" });
  expect(revoked.error).toBeNull();
  expect(revoked.data).toMatchObject({
    invite: "removed",
    membership: "removed",
    account: "deleted",
    message: "Invite removed. Membership removed. Sign-in account deleted.",
  });

  const members = await admin.from("workspace_members").select("user_id").eq("workspace_id", room);
  expect(members.data?.map((row) => row.user_id)).toEqual([owner.id]);
  expect(await userExists(member.id)).toBe(false);
  expect(await userExists(owner.id)).toBe(true);
  const adminRow = await admin.from("app_admins").select("user_id").eq("user_id", member.id);
  expect(adminRow.data ?? []).toEqual([]);

  const after = await ledger(room);
  expect(after.map((row) => row.id).sort()).toEqual(before.map((row) => row.id).sort());
  expect(after.map((row) => row.cost_usd)).toEqual(before.map((row) => row.cost_usd));
  expect(after.find((row) => row.id === memberSpend.id)?.user_id).toBeNull();
  expect(after.find((row) => row.id === ownerSpend.id)?.user_id).toBe(owner.id);
  expect(await monthSpend(owner.client, room)).toEqual(beforeMonth);

  const stillThere = await admin.from("handles").select("name").eq("id", handle.data?.id).single();
  expect(stillThere.data?.name).toBe("@revoke.stays");
  const file = await admin.storage.from("post-draft-images").download(path);
  expect(file.error).toBeNull();
  expect(file.data?.size).toBe(png.length);

  const again = execFileSync(process.execPath, ["scripts/revoke-invite.mjs", "revoke-member@example.com"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: localUrl,
      SUPABASE_SERVICE_ROLE_KEY: localServiceKey,
    },
  }).trim();
  expect(again).toBe("Invite already gone. No membership removed. Sign-in account already gone.");
  expect(await ledger(room)).toEqual(after);
  expect(await monthSpend(owner.client, room)).toEqual(beforeMonth);
});

test("a person who still belongs to another workspace keeps the sign-in account", async () => {
  const ownerA = await createUser("revoke-keep-owner-a@example.com");
  const ownerB = await createUser("revoke-keep-owner-b@example.com");
  const person = await createUser("revoke-keep-person@example.com");
  const roomA = await workspace("Revoke keep A", ownerA.id);
  const roomB = await workspace("Revoke keep B", ownerB.id);
  await inviteMember("revoke-keep-person@example.com", person.id, roomA, "member");
  const extra = await admin.from("workspace_members").insert({
    workspace_id: roomB,
    user_id: person.id,
    role: "member",
  });
  expect(extra.error).toBeNull();
  await logSpend(roomA, person.id, 2, "keep-a", "keepa001");
  await logSpend(roomB, person.id, 3, "keep-b", "keepb001");
  const beforeA = await ledger(roomA);
  const beforeB = await ledger(roomB);
  const beforeMonthA = await monthSpend(ownerA.client, roomA);
  const beforeMonthB = await monthSpend(ownerB.client, roomB);

  const revoked = await admin.rpc("revoke_invite", { target_email: "revoke-keep-person@example.com" });
  expect(revoked.error).toBeNull();
  expect(revoked.data).toMatchObject({
    invite: "removed",
    membership: "removed",
    account: "kept",
    message: "Invite removed. Membership removed. Sign-in account kept because this person still belongs to another workspace.",
  });

  const inA = await admin.from("workspace_members").select("user_id").eq("workspace_id", roomA).eq("user_id", person.id);
  const inB = await admin.from("workspace_members").select("role").eq("workspace_id", roomB).eq("user_id", person.id);
  expect(inA.data ?? []).toEqual([]);
  expect(inB.data).toEqual([{ role: "member" }]);
  expect(await userExists(person.id)).toBe(true);
  expect(await ledger(roomA)).toEqual(beforeA);
  expect(await ledger(roomB)).toEqual(beforeB);
  expect(await monthSpend(ownerA.client, roomA)).toEqual(beforeMonthA);
  expect(await monthSpend(ownerB.client, roomB)).toEqual(beforeMonthB);

  const again = await admin.rpc("revoke_invite", { target_email: "revoke-keep-person@example.com" });
  expect(again.error).toBeNull();
  expect(again.data.message).toBe(
    "Invite already gone. No membership removed. Sign-in account kept because this person still belongs to a workspace.",
  );
  const stillB = await admin.from("workspace_members").select("user_id").eq("workspace_id", roomB).eq("user_id", person.id);
  expect(stillB.data).toEqual([{ user_id: person.id }]);
  expect(await userExists(person.id)).toBe(true);
});

test("revoke refuses the last owner and changes nothing", async () => {
  const owner = await createUser("revoke-last-owner@example.com");
  const saved = await admin.from("invites").upsert(
    { email: "revoke-last-owner@example.com", workspace_id: null, workspace_name: "Only owner room", role: "owner" },
    { onConflict: "email" },
  );
  expect(saved.error).toBeNull();
  const placed = await admin.rpc("provision_invited_user", { target_user: owner.id });
  expect(placed.error).toBeNull();
  const room = String(placed.data);
  createdWorkspaces.push(room);
  const spend = await logSpend(room, owner.id, 4.5, "last-owner", "lastown1");
  const before = await ledger(room);
  const beforeMonth = await monthSpend(owner.client, room);

  const refused = await admin.rpc("revoke_invite", { target_email: "revoke-last-owner@example.com" });
  expect(refused.error?.message).toContain("Can't remove the last owner of this workspace");
  const invite = await admin.from("invites").select("email").eq("email", "revoke-last-owner@example.com");
  expect(invite.data).toEqual([{ email: "revoke-last-owner@example.com" }]);
  const members = await admin.from("workspace_members").select("user_id, role").eq("workspace_id", room);
  expect(members.data).toEqual([{ user_id: owner.id, role: "owner" }]);
  expect(await userExists(owner.id)).toBe(true);
  expect(await ledger(room)).toEqual(before);
  expect(await monthSpend(owner.client, room)).toEqual(beforeMonth);

  const other = await createUser("revoke-second-owner@example.com");
  const added = await admin.from("workspace_members").insert({
    workspace_id: room,
    user_id: other.id,
    role: "owner",
  });
  expect(added.error).toBeNull();
  const removed = await admin.rpc("revoke_invite", { target_email: "revoke-last-owner@example.com" });
  expect(removed.error).toBeNull();
  expect(removed.data).toMatchObject({
    invite: "removed",
    membership: "removed",
    account: "deleted",
  });
  expect(await userExists(owner.id)).toBe(false);
  expect(await userExists(other.id)).toBe(true);
  const roomRow = await admin.from("workspaces").select("id, name, created_by").eq("id", room).single();
  expect(roomRow.data).toMatchObject({ id: room, name: "Only owner room", created_by: null });
  const after = await ledger(room);
  expect(after.map((row) => row.cost_usd)).toEqual(before.map((row) => row.cost_usd));
  expect(after.find((row) => row.id === spend.id)?.user_id).toBeNull();
  expect(await monthSpend(other.client, room)).toEqual(beforeMonth);
  const remaining = await admin.from("workspace_members").select("user_id, role").eq("workspace_id", room);
  expect(remaining.data).toEqual([{ user_id: other.id, role: "owner" }]);
});

test("an invite that was never accepted still removes the sign-in account", async () => {
  const person = await createUser("revoke-pending@example.com");
  const saved = await admin.from("invites").insert({
    email: "revoke-pending@example.com",
    workspace_name: "Pending room",
    role: "owner",
  });
  expect(saved.error).toBeNull();
  const revoked = await admin.rpc("revoke_invite", { target_email: "revoke-pending@example.com" });
  expect(revoked.error).toBeNull();
  expect(revoked.data).toMatchObject({
    invite: "removed",
    membership: "none",
    account: "deleted",
    message: "Invite removed. No membership to remove. Sign-in account deleted.",
  });
  expect(await userExists(person.id)).toBe(false);
  const invite = await admin.from("invites").select("email").eq("email", "revoke-pending@example.com");
  expect(invite.data ?? []).toEqual([]);
});

test("signed-out and signed-in people cannot revoke an invite", async () => {
  const anon = userClient();
  const denied = await anon.rpc("revoke_invite", { target_email: "revoke-stranger@example.com" });
  expect(denied.error).not.toBeNull();
  expect(denied.data).toBeNull();

  const person = await createUser("revoke-signed-in@example.com");
  const asMember = await person.client.rpc("revoke_invite", { target_email: "revoke-signed-in@example.com" });
  expect(asMember.error).not.toBeNull();
  expect(asMember.data).toBeNull();
  expect(await userExists(person.id)).toBe(true);
});
