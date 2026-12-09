import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, test } from "vitest";
import ws from "ws";

if (typeof globalThis.WebSocket === "undefined") {
  globalThis.WebSocket = ws as unknown as typeof globalThis.WebSocket;
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.API_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY;

if (!url || !anonKey || !serviceKey) {
  throw new Error(
    "Missing local Supabase env. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.",
  );
}

const apiHost = new URL(url).hostname;
if (apiHost !== "127.0.0.1" && apiHost !== "localhost") {
  throw new Error(`Refusing to run cap reservation tests against ${apiHost}.`);
}

const localUrl = url;
const localAnonKey = anonKey;
const localServiceKey = serviceKey;
const password = randomPassword();

const admin = createClient(localUrl, localServiceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const createdUsers: string[] = [];
const createdWorkspaces: string[] = [];
const knownEmails = [
  "cap-reserve-race@example.com",
  "cap-reserve-settle@example.com",
  "cap-reserve-stale@example.com",
  "cap-reserve-zero@example.com",
  "cap-reserve-owner-a@example.com",
  "cap-reserve-owner-b@example.com",
  "cap-reserve-member-a@example.com",
  "cap-reserve-lock@example.com",
];

type ReserveData = {
  ok?: boolean;
  code?: string;
  hold_id?: string;
};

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

async function removeKnownUsers() {
  const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (listed.error) throw new Error(listed.error.message);
  for (const user of listed.data.users) {
    if (user.email && knownEmails.includes(user.email)) {
      const removed = await admin.auth.admin.deleteUser(user.id);
      if (removed.error) throw new Error(removed.error.message);
    }
  }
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

async function workspace(name: string, ownerId: string, cap: number): Promise<string> {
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

function reserve(client: SupabaseClient, workspaceId: string, userId: string, ceiling: string, kind = "text") {
  return client.rpc("reserve_spend", {
    p_workspace_id: workspaceId,
    p_ceiling_usd: ceiling,
    p_kind: kind,
    p_user_id: userId,
  });
}

function psqlBin(): string {
  const fromPath = execFileSync("bash", ["-c", "command -v psql || true"], { encoding: "utf8" }).trim();
  if (fromPath) return fromPath;
  const found = execFileSync("find", [join(homedir(), ".supabase", "cache", "stack"), "-name", "psql", "-type", "f"], {
    encoding: "utf8",
  })
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.endsWith("/psql"));
  if (!found) throw new Error("psql was not found. Start the local Supabase stack first.");
  return found;
}

function databaseUrl(): string {
  const named = process.env.DB_URL || process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (named) return named;
  const text = execFileSync("npx", ["supabase", "status", "--env", "--output-format", "text"], {
    encoding: "utf8",
  });
  const line = text.split("\n").find((item) => item.startsWith("DB_URL="));
  if (!line) throw new Error(`DB_URL missing from supabase status:\n${text}`);
  return line.slice("DB_URL=".length).replace(/^"|"$/g, "");
}

beforeAll(async () => {
  await removeKnownUsers();
});

afterAll(async () => {
  if (createdWorkspaces.length > 0) {
    const removedRooms = await admin.from("workspaces").delete().in("id", createdWorkspaces);
    if (removedRooms.error) throw new Error(removedRooms.error.message);
  }
  for (const userId of createdUsers) {
    const removed = await admin.auth.admin.deleteUser(userId);
    if (removed.error) throw new Error(removed.error.message);
  }
});

test("two reservations at once let exactly one through when only one fits", async () => {
  const owner = await createUser("cap-reserve-race@example.com");
  const room = await workspace("Cap race", owner.id, 1);
  const results = await Promise.all(
    Array.from({ length: 4 }, () => reserve(admin, room, owner.id, "0.600000")),
  );
  for (const result of results) expect(result.error).toBeNull();
  const won = results.filter((result) => (result.data as ReserveData | null)?.ok === true);
  const lost = results.filter((result) => (result.data as ReserveData | null)?.ok === false);
  expect(won).toHaveLength(1);
  expect(lost).toHaveLength(3);
  expect(lost.every((result) => (result.data as ReserveData).code === "cap")).toBe(true);

  const holds = await admin.from("spend_holds").select("id, status").eq("workspace_id", room);
  expect(holds.error).toBeNull();
  expect(holds.data?.filter((row) => row.status === "open")).toHaveLength(1);
});

test("settling counts the logged cost and releasing frees the hold", async () => {
  const owner = await createUser("cap-reserve-settle@example.com");
  const room = await workspace("Cap settle", owner.id, 1);
  const first = await reserve(admin, room, owner.id, "0.800000");
  expect(first.error).toBeNull();
  expect(first.data).toMatchObject({ ok: true });
  const holdId = (first.data as ReserveData).hold_id ?? "";

  const blocked = await reserve(admin, room, owner.id, "0.800000");
  expect(blocked.data).toMatchObject({ ok: false, code: "cap" });

  const released = await admin.rpc("release_spend", { p_hold_id: holdId });
  expect(released.error).toBeNull();
  expect(released.data).toMatchObject({ ok: true, code: "released" });
  const again = await reserve(admin, room, owner.id, "0.800000");
  expect(again.data).toMatchObject({ ok: true });
  const openId = (again.data as ReserveData).hold_id ?? "";

  const logged = await admin
    .from("generations")
    .insert({
      workspace_id: room,
      user_id: owner.id,
      model_id: "test/model",
      prompt: "settled call",
      cost_usd: 0.1,
    })
    .select("id")
    .single();
  expect(logged.error).toBeNull();

  const settled = await admin.rpc("settle_spend", { p_hold_id: openId, p_cost_usd: "0.100000" });
  expect(settled.error).toBeNull();
  expect(settled.data).toMatchObject({ ok: true, code: "settled" });
  const twice = await admin.rpc("settle_spend", { p_hold_id: openId, p_cost_usd: "0.100000" });
  expect(twice.data).toMatchObject({ ok: true, code: "settled" });

  const fits = await reserve(admin, room, owner.id, "0.900000");
  expect(fits.data).toMatchObject({ ok: true });
  const over = await reserve(admin, room, owner.id, "0.010000");
  expect(over.data).toMatchObject({ ok: false, code: "cap" });
});

test("a hold older than 15 minutes stops counting and is released on the next reserve", async () => {
  const owner = await createUser("cap-reserve-stale@example.com");
  const room = await workspace("Cap stale", owner.id, 1);
  const stale = await reserve(admin, room, owner.id, "0.800000");
  expect(stale.data).toMatchObject({ ok: true });
  const staleId = (stale.data as ReserveData).hold_id ?? "";
  const aged = await admin
    .from("spend_holds")
    .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
    .eq("id", staleId)
    .select("id, expires_at");
  expect(aged.error).toBeNull();
  expect(aged.data).toHaveLength(1);

  const next = await reserve(admin, room, owner.id, "0.800000");
  expect(next.data).toMatchObject({ ok: true });
  const old = await admin.from("spend_holds").select("status").eq("id", staleId).single();
  expect(old.error).toBeNull();
  expect(old.data?.status).toBe("released");
});

test("a zero cap refuses and does not leave a hold", async () => {
  const owner = await createUser("cap-reserve-zero@example.com");
  const room = await workspace("Cap zero", owner.id, 0);
  const refused = await reserve(admin, room, owner.id, "0.000000");
  expect(refused.error).toBeNull();
  expect(refused.data).toMatchObject({ ok: false, code: "cap" });
  const holds = await admin.from("spend_holds").select("id").eq("workspace_id", room);
  expect(holds.error).toBeNull();
  expect(holds.data).toEqual([]);
});

test("another workspace's member and a signed-out caller cannot reserve", async () => {
  const ownerA = await createUser("cap-reserve-owner-a@example.com");
  const ownerB = await createUser("cap-reserve-owner-b@example.com");
  const memberA = await createUser("cap-reserve-member-a@example.com");
  const room = await workspace("Cap isolation", ownerA.id, 5);
  const member = await admin.from("workspace_members").insert({
    workspace_id: room,
    user_id: memberA.id,
    role: "member",
  });
  expect(member.error).toBeNull();

  const stranger = await reserve(ownerB.client, room, ownerB.id, "0.010000");
  expect(stranger.error).toBeNull();
  expect(stranger.data).toMatchObject({ ok: false, code: "forbidden" });

  const anon = userClient();
  const signedOut = await reserve(anon, room, ownerA.id, "0.010000");
  expect(signedOut.error).not.toBeNull();
  expect(signedOut.data).toBeNull();

  const spoof = await reserve(memberA.client, room, ownerA.id, "0.010000");
  expect(spoof.error).toBeNull();
  expect(spoof.data).toMatchObject({ ok: false, code: "forbidden" });

  const allowed = await reserve(memberA.client, room, memberA.id, "0.010000", "image");
  expect(allowed.error).toBeNull();
  expect(allowed.data).toMatchObject({ ok: true, code: "reserved" });
  const holdId = (allowed.data as ReserveData).hold_id ?? "";

  const holds = await admin.from("spend_holds").select("id, user_id, kind, status").eq("workspace_id", room);
  expect(holds.error).toBeNull();
  expect(holds.data).toEqual([{ id: holdId, user_id: memberA.id, kind: "image", status: "open" }]);

  const peeked = await ownerB.client.from("spend_holds").select("id").eq("workspace_id", room);
  expect(peeked.data ?? []).toEqual([]);

  const settleDenied = await memberA.client.rpc("settle_spend", { p_hold_id: holdId, p_cost_usd: "0.010000" });
  expect(settleDenied.error).not.toBeNull();
  const releaseDenied = await anon.rpc("release_spend", { p_hold_id: holdId });
  expect(releaseDenied.error).not.toBeNull();
  const stillOpen = await admin.from("spend_holds").select("status").eq("id", holdId).single();
  expect(stillOpen.data?.status).toBe("open");
});

test("reserve_spend waits while another transaction holds the workspace row", async () => {
  const owner = await createUser("cap-reserve-lock@example.com");
  const room = await workspace("Cap lock", owner.id, 5);
  const dbUrl = databaseUrl();
  const dir = mkdtempSync(join(tmpdir(), "cap-lock-"));
  const marker = join(dir, "ready");
  const child = spawn(psqlBin(), [dbUrl, "-v", "ON_ERROR_STOP=1", "-X"], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });
  const exited = new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
  child.stdin.write(
    `BEGIN;\nSELECT id FROM public.workspaces WHERE id = '${room}' FOR UPDATE;\n\\o ${marker}\nSELECT 'ready';\n\\o\nSELECT pg_sleep(2);\nCOMMIT;\n`,
  );
  child.stdin.end();

  const ready = await waitForFile(marker, 8000);
  expect(ready, stderr).toBe(true);

  const started = Date.now();
  const pending = reserve(admin, room, owner.id, "0.010000");
  const early = await Promise.race([
    pending.then(() => "done" as const),
    new Promise<"waiting">((resolve) => setTimeout(() => resolve("waiting"), 500)),
  ]);
  expect(early).toBe("waiting");
  const result = await pending;
  expect(Date.now() - started).toBeGreaterThan(500);
  expect(result.error).toBeNull();
  expect(result.data).toMatchObject({ ok: true });
  expect(await exited, stderr).toBe(0);
  rmSync(dir, { recursive: true, force: true });
}, 20000);

async function waitForFile(path: string, timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      if (readFileSync(path, "utf8").includes("ready")) return true;
    } catch {
      // The marker is written after the row lock is taken.
    }
    await new Promise((resolve) => setTimeout(() => resolve(undefined), 50));
  }
  return false;
}
