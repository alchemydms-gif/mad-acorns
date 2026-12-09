import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, expect, test } from "vitest";
import ws from "ws";
import { createWorkspaceLogo, deleteWorkspaceLogo, LOGO_BUCKET } from "../src/lib/logos";
import { PHOTO_NOT_IN_WORKSPACE } from "../src/lib/user-photo";
import { loadUserPhotoBytes, loadVersionOnePhoto, referenceChoiceForWorkspace } from "../src/lib/user-photo-store";

// supabase-js always builds a realtime client. Keep a fallback for runtimes without a global WebSocket.
if (typeof globalThis.WebSocket === "undefined") {
  globalThis.WebSocket = ws as unknown as typeof globalThis.WebSocket;
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.API_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY;

if (!url || !anonKey || !serviceKey) {
  throw new Error(
    "Missing local Supabase env. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY (supabase status --env prints API_URL, ANON_KEY, and SERVICE_ROLE_KEY).",
  );
}

const apiHost = new URL(url).hostname;
if (apiHost !== "127.0.0.1" && apiHost !== "localhost") {
  throw new Error(
    `Refusing to run workspace isolation tests against ${apiHost}. Start the local Supabase stack.`,
  );
}

const localUrl = url;
const localAnonKey = anonKey;
const localServiceKey = serviceKey;

const ownerAEmail = "isolation-owner-a@example.com";
const ownerBEmail = "isolation-owner-b@example.com";
const memberAEmail = "isolation-member-a@example.com";
const adminEmail = "isolation-admin@example.com";
const strangerEmail = "isolation-stranger@example.com";
const unknownOtpEmail = "isolation-not-a-user@example.com";
const promptA = "workspace-a private prompt";
const promptB = "workspace-b private prompt";
const password = randomPassword();

type AppClient = SupabaseClient;
type Session = { client: AppClient; userId: string };

const sessions: {
  admin: AppClient | null;
  ownerA: Session | null;
  ownerB: Session | null;
  memberA: Session | null;
  appAdmin: Session | null;
  workspaceA: string;
  workspaceB: string;
  generationB: string;
  handleA: string;
  handleB: string;
} = {
  admin: null,
  ownerA: null,
  ownerB: null,
  memberA: null,
  appAdmin: null,
  workspaceA: "",
  workspaceB: "",
  generationB: "",
  handleA: "",
  handleB: "",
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

async function removeUsers(admin: AppClient, emails: string[]) {
  const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (listed.error) throw new Error(listed.error.message);
  for (const user of listed.data.users) {
    if (user.email && emails.includes(user.email)) {
      const removed = await admin.auth.admin.deleteUser(user.id);
      if (removed.error) throw new Error(removed.error.message);
    }
  }
}

async function signUp(admin: AppClient, email: string): Promise<Session> {
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    throw new Error(created.error?.message ?? `Could not create ${email}`);
  }
  const client = userClient();
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error || !signedIn.data.user) {
    throw new Error(signedIn.error?.message ?? `Could not sign in ${email}`);
  }
  return { client, userId: signedIn.data.user.id };
}

beforeAll(async () => {
  const admin = createClient(localUrl, localServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  sessions.admin = admin;
  await removeUsers(admin, [ownerAEmail, ownerBEmail, memberAEmail, adminEmail, strangerEmail, unknownOtpEmail]);

  const ownerA = await signUp(admin, ownerAEmail);
  const ownerB = await signUp(admin, ownerBEmail);
  const memberA = await signUp(admin, memberAEmail);
  const appAdmin = await signUp(admin, adminEmail);
  sessions.ownerA = ownerA;
  sessions.ownerB = ownerB;
  sessions.memberA = memberA;
  sessions.appAdmin = appAdmin;

  const granted = await admin.from("app_admins").upsert({ user_id: appAdmin.userId }, { onConflict: "user_id" });
  if (granted.error) throw new Error(granted.error.message);

  const workspaceA = await admin
    .from("workspaces")
    .insert({ name: "Acorn A", created_by: ownerA.userId, monthly_spend_cap_usd: 10 })
    .select("id")
    .single();
  if (workspaceA.error || !workspaceA.data) throw new Error(workspaceA.error?.message ?? "workspace A");
  const workspaceB = await admin
    .from("workspaces")
    .insert({ name: "Acorn B", created_by: ownerB.userId, monthly_spend_cap_usd: 20 })
    .select("id")
    .single();
  if (workspaceB.error || !workspaceB.data) throw new Error(workspaceB.error?.message ?? "workspace B");
  sessions.workspaceA = workspaceA.data.id;
  sessions.workspaceB = workspaceB.data.id;

  const membership = await admin.from("workspace_members").insert([
    { workspace_id: sessions.workspaceA, user_id: ownerA.userId, role: "owner" },
    { workspace_id: sessions.workspaceB, user_id: ownerB.userId, role: "owner" },
    { workspace_id: sessions.workspaceA, user_id: memberA.userId, role: "member" },
  ]);
  if (membership.error) throw new Error(membership.error.message);

  const generationA = await admin.from("generations").insert({
    workspace_id: sessions.workspaceA,
    user_id: ownerA.userId,
    model_id: "test/model",
    prompt: promptA,
    input_tokens: 12,
    output_tokens: 4,
    image_count: 0,
    cost_usd: 0.25,
    provider_generation_id: "gen-workspaceAcheck001",
    ceiling_usd: 0.1824,
    cost_is_actual: true,
  });
  if (generationA.error) throw new Error(generationA.error.message);

  const generationB = await admin
    .from("generations")
    .insert({
      workspace_id: sessions.workspaceB,
      user_id: ownerB.userId,
      model_id: "test/model",
      prompt: promptB,
      input_tokens: 8,
      output_tokens: 3,
      image_count: 1,
      cost_usd: 1.5,
      provider_generation_id: "gen-workspaceBcheck001",
      ceiling_usd: 0.15,
      cost_is_actual: true,
    })
    .select("id")
    .single();
  if (generationB.error || !generationB.data) throw new Error(generationB.error?.message ?? "generation B");
  sessions.generationB = generationB.data.id;

  const handleA = await admin
    .from("handles")
    .insert({
      workspace_id: sessions.workspaceA,
      platform: "Instagram",
      name: "@dave.grows",
      learned_summary: "handle-a private style",
      kept_post_count: 9,
      default_tones: ["Funny"],
      words_to_avoid: ["#blessed"],
    })
    .select("id")
    .single();
  if (handleA.error || !handleA.data) throw new Error(handleA.error?.message ?? "handle A");
  const handleB = await admin
    .from("handles")
    .insert({
      workspace_id: sessions.workspaceB,
      platform: "TikTok",
      name: "@backyardheat",
      learned_summary: "handle-b private style",
      kept_post_count: 3,
      default_tones: ["Funny", "Irreverent"],
      words_to_avoid: ["mild"],
    })
    .select("id")
    .single();
  if (handleB.error || !handleB.data) throw new Error(handleB.error?.message ?? "handle B");
  sessions.handleA = handleA.data.id;
  sessions.handleB = handleB.data.id;
}, 30_000);

afterAll(async () => {
  const admin = sessions.admin;
  if (!admin) return;
  if (sessions.workspaceA || sessions.workspaceB) {
    await admin.from("workspaces").delete().in("id", [sessions.workspaceA, sessions.workspaceB].filter(Boolean));
  }
  if (sessions.appAdmin) {
    await admin.from("workspaces").delete().eq("created_by", sessions.appAdmin.userId);
  }
  await removeUsers(admin, [ownerAEmail, ownerBEmail, memberAEmail, adminEmail, strangerEmail, unknownOtpEmail]);
}, 30_000);

test("both workspaces have a generation the other must not see", async () => {
  const admin = sessions.admin;
  if (!admin) throw new Error("admin client missing");
  const rows = await admin.from("generations").select("prompt, workspace_id");
  expect(rows.error).toBeNull();
  expect(rows.data?.map((row) => row.prompt).sort()).toEqual([promptA, promptB].sort());
});

test("a member only reads their own workspace, ledger, members, and monthly spend", async () => {
  const ownerA = sessions.ownerA;
  if (!ownerA) throw new Error("owner A missing");

  const workspaces = await ownerA.client.from("workspaces").select("id, name");
  expect(workspaces.error).toBeNull();
  expect(workspaces.data?.map((row) => row.id)).toEqual([sessions.workspaceA]);

  const generations = await ownerA.client.from("generations").select("prompt, workspace_id, provider_generation_id");
  expect(generations.error).toBeNull();
  expect(generations.data).toEqual([
    { prompt: promptA, workspace_id: sessions.workspaceA, provider_generation_id: "gen-workspaceAcheck001" },
  ]);

  const hiddenId = await ownerA.client
    .from("generations")
    .select("provider_generation_id")
    .eq("provider_generation_id", "gen-workspaceBcheck001");
  expect(hiddenId.error).toBeNull();
  expect(hiddenId.data).toEqual([]);

  const byId = await ownerA.client.from("generations").select("prompt").eq("id", sessions.generationB);
  expect(byId.error).toBeNull();
  expect(byId.data).toEqual([]);

  const members = await ownerA.client.from("workspace_members").select("workspace_id, user_id");
  expect(members.error).toBeNull();
  expect(members.data?.map((row) => row.user_id).sort()).toEqual(
    [ownerA.userId, sessions.memberA?.userId].sort(),
  );
  expect(members.data?.every((row) => row.workspace_id === sessions.workspaceA)).toBe(true);

  const spend = await ownerA.client
    .from("workspace_monthly_spend")
    .select("workspace_id, spend_usd, monthly_spend_cap_usd");
  expect(spend.error).toBeNull();
  expect(spend.data).toHaveLength(1);
  expect(spend.data?.[0]?.workspace_id).toBe(sessions.workspaceA);
  expect(Number(spend.data?.[0]?.spend_usd)).toBeCloseTo(0.25);
  expect(Number(spend.data?.[0]?.monthly_spend_cap_usd)).toBe(10);
});

test("the other owner cannot read the first workspace", async () => {
  const ownerB = sessions.ownerB;
  if (!ownerB) throw new Error("owner B missing");
  const generations = await ownerB.client.from("generations").select("prompt");
  expect(generations.error).toBeNull();
  expect(generations.data?.map((row) => row.prompt)).toEqual([promptB]);
  const workspaces = await ownerB.client.from("workspaces").select("id");
  expect(workspaces.data?.map((row) => row.id)).toEqual([sessions.workspaceB]);
});

test("a non-owner member can read the workspace but cannot change its cap", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  if (!admin || !memberA) throw new Error("member setup missing");

  const seen = await memberA.client.from("generations").select("prompt");
  expect(seen.error).toBeNull();
  expect(seen.data?.map((row) => row.prompt)).toEqual([promptA]);

  const before = await admin
    .from("workspaces")
    .select("monthly_spend_cap_usd")
    .eq("id", sessions.workspaceA)
    .single();
  const attack = await memberA.client
    .from("workspaces")
    .update({ monthly_spend_cap_usd: 1 })
    .eq("id", sessions.workspaceA)
    .select("id");
  const after = await admin
    .from("workspaces")
    .select("monthly_spend_cap_usd")
    .eq("id", sessions.workspaceA)
    .single();

  expect(attack.data ?? []).toEqual([]);
  expect(after.data?.monthly_spend_cap_usd).toEqual(before.data?.monthly_spend_cap_usd);
});

test("a workspace owner who is not an app admin cannot create a workspace or change a cap", async () => {
  const admin = sessions.admin;
  const ownerA = sessions.ownerA;
  if (!admin || !ownerA) throw new Error("owner setup missing");

  const created = await ownerA.client
    .from("workspaces")
    .insert({ name: "Not allowed", monthly_spend_cap_usd: 5 })
    .select("id");
  expect(created.error).not.toBeNull();
  expect(created.data ?? []).toEqual([]);

  const promoted = await ownerA.client.from("app_admins").insert({ user_id: ownerA.userId });
  expect(promoted.error).not.toBeNull();

  const renamed = await ownerA.client
    .from("workspaces")
    .update({ name: "Acorn A renamed" })
    .eq("id", sessions.workspaceA)
    .select("name")
    .single();
  expect(renamed.error).toBeNull();
  expect(renamed.data?.name).toBe("Acorn A renamed");

  const capped = await ownerA.client
    .from("workspaces")
    .update({ monthly_spend_cap_usd: 32 })
    .eq("id", sessions.workspaceA);
  expect(capped.error).not.toBeNull();

  const after = await admin.from("workspaces").select("name, monthly_spend_cap_usd").eq("id", sessions.workspaceA).single();
  expect(after.data?.name).toBe("Acorn A renamed");
  expect(Number(after.data?.monthly_spend_cap_usd)).toBe(10);
});

test("an app admin can create a workspace and change a monthly cap", async () => {
  const admin = sessions.admin;
  const appAdmin = sessions.appAdmin;
  if (!admin || !appAdmin) throw new Error("app admin missing");

  const created = await appAdmin.client
    .from("workspaces")
    .insert({ name: "Admin room", monthly_spend_cap_usd: 4 })
    .select("id")
    .single();
  expect(created.error).toBeNull();
  expect(created.data?.id).toBeTruthy();

  const capped = await appAdmin.client
    .from("workspaces")
    .update({ monthly_spend_cap_usd: 32 })
    .eq("id", sessions.workspaceA);
  expect(capped.error).toBeNull();

  const after = await admin.from("workspaces").select("monthly_spend_cap_usd").eq("id", sessions.workspaceA).single();
  expect(Number(after.data?.monthly_spend_cap_usd)).toBe(32);
  await admin.from("workspaces").update({ monthly_spend_cap_usd: 10 }).eq("id", sessions.workspaceA);
});

test("an authenticated user cannot insert a generation", async () => {
  const admin = sessions.admin;
  const ownerA = sessions.ownerA;
  if (!admin || !ownerA) throw new Error("ledger setup missing");

  const inserted = await ownerA.client.from("generations").insert({
    workspace_id: sessions.workspaceA,
    user_id: ownerA.userId,
    model_id: "test/model",
    prompt: "member wrote the ledger",
    cost_usd: 1,
  });
  expect(inserted.error).not.toBeNull();

  const rows = await admin.from("generations").select("prompt").eq("workspace_id", sessions.workspaceA);
  expect(rows.data?.map((row) => row.prompt)).toEqual([promptA]);
});

test("an uninvited email cannot sign up", async () => {
  const admin = sessions.admin;
  if (!admin) throw new Error("admin client missing");
  const anon = userClient();
  const signedUp = await anon.auth.signUp({ email: strangerEmail, password });
  const otp = await anon.auth.signInWithOtp({
    email: strangerEmail,
    options: { shouldCreateUser: true },
  });

  expect(signedUp.error).not.toBeNull();
  expect(signedUp.data.session).toBeNull();
  expect(otp.error).not.toBeNull();
  expect(otp.data.session).toBeNull();

  const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  expect(listed.error).toBeNull();
  expect(listed.data.users.some((user) => user.email === strangerEmail)).toBe(false);
});

function rejectedInviteProbe(result: { data: unknown; error: { message: string } | null }) {
  expect(result.error).not.toBeNull();
  expect(typeof result.data).not.toBe("boolean");
}

test("anon and a signed-in member cannot execute email_is_invited", async () => {
  const ownerA = sessions.ownerA;
  if (!ownerA) throw new Error("owner setup missing");
  const anon = userClient();

  const asAnon = await anon.rpc("email_is_invited", { target_email: ownerAEmail });
  const asMember = await ownerA.client.rpc("email_is_invited", { target_email: strangerEmail });

  rejectedInviteProbe(asAnon);
  rejectedInviteProbe(asMember);
});

test("a magic-link request does not create a user", async () => {
  const admin = sessions.admin;
  if (!admin) throw new Error("admin client missing");
  const anon = userClient();

  const unknown = await anon.auth.signInWithOtp({
    email: unknownOtpEmail,
    options: { shouldCreateUser: false },
  });
  const existing = await anon.auth.signInWithOtp({
    email: ownerAEmail,
    options: { shouldCreateUser: false },
  });

  expect(unknown.data.user).toBeNull();
  expect(unknown.data.session).toBeNull();
  expect(existing.data.user).toBeNull();
  expect(existing.data.session).toBeNull();

  const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  expect(listed.error).toBeNull();
  const emails = listed.data.users.map((user) => user.email);
  expect(emails.filter((email) => email === unknownOtpEmail)).toEqual([]);
  expect(emails.filter((email) => email === ownerAEmail)).toEqual([ownerAEmail]);
});

test("a member cannot write the other workspace's rows", async () => {
  const admin = sessions.admin;
  const ownerA = sessions.ownerA;
  if (!admin || !ownerA) throw new Error("write setup missing");

  const before = await admin.from("generations").select("id, prompt").eq("workspace_id", sessions.workspaceB);
  expect(before.data?.map((row) => row.prompt)).toEqual([promptB]);

  const inserted = await ownerA.client.from("generations").insert({
    workspace_id: sessions.workspaceB,
    user_id: ownerA.userId,
    model_id: "test/model",
    prompt: "smuggled prompt",
    cost_usd: 9,
  });
  const joined = await ownerA.client.from("workspace_members").insert({
    workspace_id: sessions.workspaceB,
    user_id: ownerA.userId,
    role: "owner",
  });
  const renamed = await ownerA.client
    .from("workspaces")
    .update({ name: "stolen", monthly_spend_cap_usd: 9999 })
    .eq("id", sessions.workspaceB)
    .select("id");
  const rewritten = await ownerA.client
    .from("generations")
    .update({ prompt: "stolen prompt" })
    .eq("id", sessions.generationB)
    .select("id");
  const removed = await ownerA.client.from("generations").delete().eq("id", sessions.generationB).select("id");

  expect(inserted.error).not.toBeNull();
  expect(joined.error).not.toBeNull();
  expect(renamed.data ?? []).toEqual([]);
  expect(rewritten.error).not.toBeNull();
  expect(removed.error).not.toBeNull();

  const generations = await admin.from("generations").select("prompt").eq("workspace_id", sessions.workspaceB);
  const workspace = await admin.from("workspaces").select("name, monthly_spend_cap_usd").eq("id", sessions.workspaceB).single();
  expect(generations.data?.map((row) => row.prompt)).toEqual([promptB]);
  expect(workspace.data?.name).toBe("Acorn B");
  expect(Number(workspace.data?.monthly_spend_cap_usd)).toBe(20);
});

const namedModels: [string, string, string, number][] = [
  ["text", "draft", "anthropic/claude-haiku-5.5", 0.00114],
  ["text", "standard", "anthropic/claude-sonnet-5.5", 0.0456],
  ["text", "best", "anthropic/claude-opus-5.5", 0.1824],
  ["image", "draft", "black-forest-labs/flux-3-1-image", 0.009375],
  ["image", "standard", "microsoft/mai-image-2.7", 0.07],
  ["image", "best", "openai/gpt-image-2.6-sunburst", 0.15],
];

const refusedModels: [string, string, string, number][] = [
  ["video", "draft", "google/gemini-omni-1.1-flash", 1],
  ["video", "standard", "google/gemini-omni-1.2-flash", 4],
  ["video", "best", "google/gemini-omni-1.2-flash", 12],
  ["audio", "draft", "openai/gpt-audio-mini", 0.05],
  ["audio", "standard", "openai/gpt-audio", 0.25],
  ["audio", "best", "google/lyria-3-pro-preview", 1],
];

test("a signed-in member can read model config and nothing else is enabled twice", async () => {
  const memberA = sessions.memberA;
  if (!memberA) throw new Error("member setup missing");

  const rows = await memberA.client
    .from("model_configs")
    .select(
      "asset_type, quality_tier, model_id, max_cost_usd, max_image_usd, enabled, note, request_api, image_resolution, image_quality, image_aspect_ratio, fallback_quality_tier",
    );
  expect(rows.error).toBeNull();
  expect(rows.data).toHaveLength(namedModels.length + refusedModels.length);

  for (const [assetType, qualityTier, modelId, maxCost] of namedModels) {
    const row = rows.data?.find((item) => item.asset_type === assetType && item.quality_tier === qualityTier);
    expect(row?.model_id).toBe(modelId);
    expect(Number(row?.max_cost_usd)).toBeCloseTo(maxCost, 6);
    expect(row?.enabled).toBe(true);
    expect(row?.note.startsWith("Placeholder.")).toBe(false);
    expect(row?.model_id).not.toMatch(/auto|router|openrouter\//i);
  }

  for (const [assetType, qualityTier, modelId, maxCost] of refusedModels) {
    const row = rows.data?.find((item) => item.asset_type === assetType && item.quality_tier === qualityTier);
    expect(row?.model_id).toBe(modelId);
    expect(Number(row?.max_cost_usd)).toBeCloseTo(maxCost);
    expect(row?.enabled).toBe(true);
    expect(row?.note.startsWith("Placeholder.")).toBe(true);
  }

  const imageRows = [
    ["draft", "images", "1K", "low", null, 0.009375],
    ["standard", "images", null, null, "1:1", 0.07],
    ["best", "images", null, "high", null, 0.15],
  ] as const;
  for (const [qualityTier, requestApi, resolution, quality, aspectRatio, maxImage] of imageRows) {
    const row = rows.data?.find((item) => item.asset_type === "image" && item.quality_tier === qualityTier);
    expect(row?.request_api).toBe(requestApi);
    expect(row?.image_resolution).toBe(resolution);
    expect(row?.image_quality).toBe(quality);
    expect(row?.image_aspect_ratio).toBe(aspectRatio);
    expect(Number(row?.max_image_usd)).toBeCloseTo(maxImage, 6);
    const fallback = qualityTier === "standard" ? "best" : qualityTier === "best" ? "standard" : null;
    expect(row?.fallback_quality_tier).toBe(fallback);
  }

  for (const row of rows.data ?? []) {
    if (row.asset_type !== "text") continue;
    expect(row.request_api).toBe("chat");
    expect(row.image_resolution).toBeNull();
    expect(row.image_quality).toBeNull();
    expect(row.image_aspect_ratio).toBeNull();
    expect(row.fallback_quality_tier).toBeNull();
  }
});

test("a normal member cannot insert, update, or delete model config", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  if (!admin || !memberA) throw new Error("member setup missing");

  const before = await admin
    .from("model_configs")
    .select("id, model_id, max_cost_usd, note")
    .eq("asset_type", "text")
    .eq("quality_tier", "draft")
    .single();
  if (before.error || !before.data) throw new Error(before.error?.message ?? "text draft missing");

  const inserted = await memberA.client
    .from("model_configs")
    .insert({
      asset_type: "text",
      quality_tier: "draft",
      model_id: "test/member-write",
      max_cost_usd: 1,
      enabled: false,
      note: "A member must not write model config.",
    })
    .select("id");
  const updated = await memberA.client
    .from("model_configs")
    .update({ max_cost_usd: 99, note: "A member rewrote model config." })
    .eq("id", before.data.id)
    .select("id");
  const removed = await memberA.client.from("model_configs").delete().eq("id", before.data.id).select("id");

  expect(inserted.error).not.toBeNull();
  expect(inserted.data ?? []).toEqual([]);
  expect(updated.data ?? []).toEqual([]);
  expect(removed.data ?? []).toEqual([]);

  const after = await admin
    .from("model_configs")
    .select("model_id, max_cost_usd, note")
    .eq("id", before.data.id)
    .single();
  expect(after.data).toEqual({
    model_id: before.data.model_id,
    max_cost_usd: before.data.max_cost_usd,
    note: before.data.note,
  });
  const smuggled = await admin.from("model_configs").select("id").eq("model_id", "test/member-write");
  expect(smuggled.data ?? []).toEqual([]);
});

test("an app admin can write model config, and only one row per asset and tier stays enabled", async () => {
  const admin = sessions.admin;
  const appAdmin = sessions.appAdmin;
  if (!admin || !appAdmin) throw new Error("app admin missing");

  const created = await appAdmin.client
    .from("model_configs")
    .insert({
      asset_type: "audio",
      quality_tier: "draft",
      model_id: "test/disabled-extra",
      max_cost_usd: 0.01,
      enabled: false,
      note: "RLS test row. Not a model pick.",
    })
    .select("id")
    .single();
  expect(created.error).toBeNull();
  const id = created.data?.id;
  expect(id).toBeTruthy();

  try {
    const changed = await appAdmin.client
      .from("model_configs")
      .update({ max_cost_usd: 0.02 })
      .eq("id", id)
      .select("max_cost_usd")
      .single();
    expect(changed.error).toBeNull();
    expect(Number(changed.data?.max_cost_usd)).toBeCloseTo(0.02);

    const second = await appAdmin.client
      .from("model_configs")
      .insert({
        asset_type: "text",
        quality_tier: "draft",
        model_id: "test/second-enabled",
        max_cost_usd: 0.01,
        enabled: true,
        note: "Should be rejected. One enabled row per asset and tier.",
      })
      .select("id");
    expect(second.error).not.toBeNull();
    expect(second.data ?? []).toEqual([]);

    const enabled = await appAdmin.client.from("model_configs").update({ enabled: true }).eq("id", id);
    expect(enabled.error).not.toBeNull();
    const stillDisabled = await admin.from("model_configs").select("enabled").eq("id", id).single();
    expect(stillDisabled.data?.enabled).toBe(false);

    const removed = await appAdmin.client.from("model_configs").delete().eq("id", id).select("id");
    expect(removed.error).toBeNull();
    expect(removed.data).toEqual([{ id }]);
  } finally {
    await admin.from("model_configs").delete().eq("id", id);
    await admin.from("model_configs").delete().in("model_id", ["test/disabled-extra", "test/second-enabled"]);
  }
});

test("the anon key cannot read workspace data or model config", async () => {
  const anon = userClient();
  const workspaces = await anon.from("workspaces").select("id, name");
  const generations = await anon.from("generations").select("prompt");
  const members = await anon.from("workspace_members").select("user_id");
  const spend = await anon.from("workspace_monthly_spend").select("workspace_id, spend_usd");
  const models = await anon.from("model_configs").select("model_id, note");
  const handles = await anon.from("handles").select("name, learned_summary");
  const screenshots = await anon.from("handle_example_screenshots").select("path");
  const postInputs = await anon.from("post_inputs").select("note");
  const inspirations = await anon.from("post_inspirations").select("link_url, path");

  for (const result of [workspaces, generations, members, spend, models, handles, screenshots, postInputs, inspirations]) {
    expect(result.error).not.toBeNull();
    expect(JSON.stringify(result.data ?? [])).not.toContain(promptA);
    expect(JSON.stringify(result.data ?? [])).not.toContain(promptB);
    expect(JSON.stringify(result.data ?? [])).not.toContain("openrouter/auto");
    expect(JSON.stringify(result.data ?? [])).not.toContain("claude-haiku-5.5");
    expect(JSON.stringify(result.data ?? [])).not.toContain("handle-a private style");
    expect(JSON.stringify(result.data ?? [])).not.toContain("handle-b private style");
  }
});

test("the service role can read monthly spend for the gateway", async () => {
  const admin = sessions.admin;
  if (!admin) throw new Error("admin client missing");
  const spend = await admin
    .from("workspace_monthly_spend")
    .select("workspace_id, spend_usd, monthly_spend_cap_usd")
    .eq("workspace_id", sessions.workspaceA)
    .single();
  expect(spend.error).toBeNull();
  expect(spend.data?.workspace_id).toBe(sessions.workspaceA);
  expect(Number(spend.data?.spend_usd)).toBeCloseTo(0.25);
  expect(Number(spend.data?.monthly_spend_cap_usd)).toBeGreaterThan(0);
});

test("a member only reads handles in their own workspace", async () => {
  const ownerA = sessions.ownerA;
  const ownerB = sessions.ownerB;
  if (!ownerA || !ownerB) throw new Error("handle read setup missing");

  const mine = await ownerA.client
    .from("handles")
    .select("id, name, learned_summary, learned_from, last_learned_at, workspace_id");
  expect(mine.error).toBeNull();
  expect(mine.data).toEqual([
    {
      id: sessions.handleA,
      name: "@dave.grows",
      learned_summary: "handle-a private style",
      learned_from: "",
      last_learned_at: null,
      workspace_id: sessions.workspaceA,
    },
  ]);

  const hidden = await ownerA.client.from("handles").select("name").eq("id", sessions.handleB);
  expect(hidden.error).toBeNull();
  expect(hidden.data).toEqual([]);

  const other = await ownerB.client.from("handles").select("name, learned_summary");
  expect(other.error).toBeNull();
  expect(other.data).toEqual([{ name: "@backyardheat", learned_summary: "handle-b private style" }]);
});

test("a member can add, edit, and remove a handle in their workspace", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  if (!admin || !memberA) throw new Error("member setup missing");

  const created = await memberA.client
    .from("handles")
    .insert({ workspace_id: sessions.workspaceA, platform: "Threads", name: "@member.writes" })
    .select(
      "id, learned_summary, kept_post_count, default_tones, audience, words_to_avoid, examples, learned_from, last_learned_at",
    )
    .single();
  expect(created.error).toBeNull();
  const id = created.data?.id;
  expect(id).toBeTruthy();
  expect(created.data).toMatchObject({
    learned_summary: "",
    kept_post_count: 0,
    default_tones: [],
    audience: "",
    words_to_avoid: [],
    examples: "",
    learned_from: "",
    last_learned_at: null,
  });

  try {
    const edited = await memberA.client
      .from("handles")
      .update({
        learned_summary: "Short and jokey.",
        kept_post_count: 2,
        default_tones: ["Funny", "Irreverent"],
        audience: "Gardeners",
        words_to_avoid: ["#blessed"],
        examples: "Past post one",
        name: "Dave (personal page)",
        platform: "Facebook",
      })
      .eq("id", id)
      .select(
        "name, platform, learned_summary, kept_post_count, default_tones, audience, words_to_avoid, examples, workspace_id",
      )
      .single();
    expect(edited.error).toBeNull();
    expect(edited.data).toEqual({
      name: "Dave (personal page)",
      platform: "Facebook",
      learned_summary: "Short and jokey.",
      kept_post_count: 2,
      default_tones: ["Funny", "Irreverent"],
      audience: "Gardeners",
      words_to_avoid: ["#blessed"],
      examples: "Past post one",
      workspace_id: sessions.workspaceA,
    });

    const removed = await memberA.client.from("handles").delete().eq("id", id).select("id");
    expect(removed.error).toBeNull();
    expect(removed.data).toEqual([{ id }]);
  } finally {
    await admin.from("handles").delete().eq("id", id);
  }
});

test("a member cannot read or change another workspace's handles", async () => {
  const admin = sessions.admin;
  const ownerA = sessions.ownerA;
  if (!admin || !ownerA) throw new Error("handle write setup missing");

  const inserted = await ownerA.client
    .from("handles")
    .insert({ workspace_id: sessions.workspaceB, platform: "Instagram", name: "@smuggled" })
    .select("id");
  const edited = await ownerA.client
    .from("handles")
    .update({
      learned_summary: "stolen style",
      learned_from: "stolen",
      last_learned_at: "2026-12-05T00:00:00.000Z",
      name: "stolen",
    })
    .eq("id", sessions.handleB)
    .select("id");
  const removed = await ownerA.client.from("handles").delete().eq("id", sessions.handleB).select("id");

  expect(inserted.error?.code).toBe("42501");
  expect(inserted.data ?? []).toEqual([]);
  expect(edited.error).toBeNull();
  expect(edited.data ?? []).toEqual([]);
  expect(removed.error).toBeNull();
  expect(removed.data ?? []).toEqual([]);

  const after = await admin
    .from("handles")
    .select("name, learned_summary, learned_from, last_learned_at, workspace_id")
    .eq("id", sessions.handleB)
    .single();
  expect(after.data).toEqual({
    name: "@backyardheat",
    learned_summary: "handle-b private style",
    learned_from: "",
    last_learned_at: null,
    workspace_id: sessions.workspaceB,
  });
  const smuggled = await admin.from("handles").select("id").eq("name", "@smuggled");
  expect(smuggled.data ?? []).toEqual([]);
});

test("an app admin who is not a member cannot read or write handles", async () => {
  const admin = sessions.admin;
  const appAdmin = sessions.appAdmin;
  if (!admin || !appAdmin) throw new Error("app admin missing");

  const seen = await appAdmin.client.from("handles").select("name, learned_summary");
  expect(seen.error).toBeNull();
  expect(seen.data ?? []).toEqual([]);

  const inserted = await appAdmin.client
    .from("handles")
    .insert({ workspace_id: sessions.workspaceA, platform: "Instagram", name: "@admin.snoops" })
    .select("id");
  expect(inserted.error?.code).toBe("42501");
  expect(inserted.data ?? []).toEqual([]);

  const leftover = await admin.from("handles").select("id").eq("name", "@admin.snoops");
  expect(leftover.data ?? []).toEqual([]);
});

test("a handle stays in the workspace it was added to", async () => {
  const admin = sessions.admin;
  if (!admin) throw new Error("admin client missing");
  const moved = await admin.from("handles").update({ workspace_id: sessions.workspaceB }).eq("id", sessions.handleA);
  expect(moved.error?.message ?? "").toContain("stays in the workspace");
  const row = await admin.from("handles").select("workspace_id, name").eq("id", sessions.handleA).single();
  expect(row.data).toEqual({ workspace_id: sessions.workspaceA, name: "@dave.grows" });
});

test("the database rejects a platform or tone the Handles screen does not offer", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  if (!admin || !memberA) throw new Error("member setup missing");

  const platform = await memberA.client
    .from("handles")
    .insert({ workspace_id: sessions.workspaceA, platform: "MySpace", name: "@nope" })
    .select("id");
  const tone = await memberA.client
    .from("handles")
    .insert({
      workspace_id: sessions.workspaceA,
      platform: "Instagram",
      name: "@nope-tone",
      default_tones: ["Silly"],
    })
    .select("id");
  const blank = await memberA.client
    .from("handles")
    .insert({ workspace_id: sessions.workspaceA, platform: "Instagram", name: "   " })
    .select("id");
  const repeated = await memberA.client
    .from("handles")
    .insert({
      workspace_id: sessions.workspaceA,
      platform: "X",
      name: "@repeat-tone",
      default_tones: ["Calm", "Calm"],
    })
    .select("id");

  for (const result of [platform, tone, blank, repeated]) {
    expect(result.error?.code).toBe("23514");
    expect(result.data ?? []).toEqual([]);
  }
  const leftover = await admin.from("handles").select("id").in("name", ["@nope", "@nope-tone", "@repeat-tone"]);
  expect(leftover.data ?? []).toEqual([]);
});

test("a workspace cannot add the same handle twice on one platform", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  if (!admin || !memberA) throw new Error("member setup missing");

  const same = await memberA.client
    .from("handles")
    .insert({ workspace_id: sessions.workspaceA, platform: "Instagram", name: "@Dave.Grows" })
    .select("id");
  expect(same.error?.code).toBe("23505");
  expect(same.data ?? []).toEqual([]);

  const otherPlatform = await memberA.client
    .from("handles")
    .insert({ workspace_id: sessions.workspaceA, platform: "Threads", name: "@dave.grows" })
    .select("id")
    .single();
  expect(otherPlatform.error).toBeNull();

  const otherWorkspace = await admin
    .from("handles")
    .insert({ workspace_id: sessions.workspaceB, platform: "Instagram", name: "@dave.grows" })
    .select("id")
    .single();
  expect(otherWorkspace.error).toBeNull();

  const tooLong = await memberA.client
    .from("handles")
    .update({ words_to_avoid: ["a".repeat(41)] })
    .eq("id", sessions.handleA)
    .select("id");
  expect(tooLong.error?.code).toBe("23514");

  const tooMany = await memberA.client
    .from("handles")
    .update({ words_to_avoid: Array.from({ length: 101 }, (_, index) => `w${index}`) })
    .eq("id", sessions.handleA)
    .select("id");
  expect(tooMany.error?.code).toBe("23514");

  try {
    const accepted = await memberA.client
      .from("handles")
      .update({ words_to_avoid: ["a".repeat(40)] })
      .eq("id", sessions.handleA)
      .select("words_to_avoid")
      .single();
    expect(accepted.error).toBeNull();
    expect(accepted.data?.words_to_avoid).toEqual(["a".repeat(40)]);
  } finally {
    await admin.from("handles").update({ words_to_avoid: ["#blessed"] }).eq("id", sessions.handleA);
    await admin
      .from("handles")
      .delete()
      .in("id", [otherPlatform.data?.id, otherWorkspace.data?.id].filter((id): id is string => Boolean(id)));
  }
});

test("another workspace cannot read, list, upload, or delete example screenshots", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  const ownerB = sessions.ownerB;
  const appAdmin = sessions.appAdmin;
  if (!admin || !memberA || !ownerB || !appAdmin) throw new Error("screenshot setup missing");

  const bucket = "handle-example-screenshots";
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const folder = `${sessions.workspaceA}/${sessions.handleA}`;
  const path = `${folder}/kept.png`;
  const createdIds: string[] = [];

  const uploaded = await memberA.client.storage.from(bucket).upload(path, png, {
    contentType: "image/png",
    upsert: false,
  });
  expect(uploaded.error).toBeNull();

  try {
    const info = await admin.storage.getBucket(bucket);
    expect(info.data?.public).toBe(false);
    expect(Number(info.data?.file_size_limit)).toBe(4 * 1024 * 1024);
    const linked = await memberA.client
      .from("handle_example_screenshots")
      .insert({
        workspace_id: sessions.workspaceA,
        handle_id: sessions.handleA,
        path,
        size_bytes: png.length,
        content_type: "image/png",
      })
      .select("id, path, size_bytes, content_type")
      .single();
    expect(linked.error).toBeNull();
    const shotId = linked.data?.id;
    expect(shotId).toBeTruthy();
    if (shotId) createdIds.push(shotId);

    const mine = await memberA.client.storage.from(bucket).download(path);
    expect(mine.error).toBeNull();
    expect(mine.data?.size).toBe(png.length);
    const listed = await memberA.client.storage.from(bucket).list(folder);
    expect(listed.error).toBeNull();
    expect(listed.data?.map((file) => file.name)).toContain("kept.png");

    const hiddenList = await ownerB.client.storage.from(bucket).list(folder);
    expect(JSON.stringify(hiddenList.data ?? [])).not.toContain("kept.png");
    const hiddenFile = await ownerB.client.storage.from(bucket).download(path);
    expect(hiddenFile.error).not.toBeNull();
    expect(hiddenFile.data).toBeNull();
    const hiddenRows = await ownerB.client.from("handle_example_screenshots").select("path");
    expect(hiddenRows.error).toBeNull();
    expect(hiddenRows.data ?? []).toEqual([]);

    const sneakyUpload = await ownerB.client.storage.from(bucket).upload(`${folder}/sneak.png`, png, {
      contentType: "image/png",
      upsert: false,
    });
    expect(sneakyUpload.error).not.toBeNull();
    const sneakyRow = await ownerB.client
      .from("handle_example_screenshots")
      .insert({
        workspace_id: sessions.workspaceA,
        handle_id: sessions.handleA,
        path: `${folder}/sneak.png`,
        size_bytes: png.length,
        content_type: "image/png",
      })
      .select("id");
    expect(sneakyRow.error?.code).toBe("42501");
    await ownerB.client.storage.from(bucket).remove([path]);
    await ownerB.client.from("handle_example_screenshots").delete().eq("id", shotId);
    const stillThere = await admin.storage.from(bucket).download(path);
    expect(stillThere.error).toBeNull();
    const stillLinked = await admin.from("handle_example_screenshots").select("id").eq("id", shotId).single();
    expect(stillLinked.data?.id).toBe(shotId);

    const ownPath = `${sessions.workspaceB}/${sessions.handleB}/own.png`;
    const ownUpload = await ownerB.client.storage.from(bucket).upload(ownPath, png, {
      contentType: "image/png",
      upsert: false,
    });
    expect(ownUpload.error).toBeNull();
    const ownRemoved = await ownerB.client.storage.from(bucket).remove([ownPath]);
    expect(ownRemoved.error).toBeNull();

    const gif = await memberA.client.storage.from(bucket).upload(`${folder}/note.gif`, png, {
      contentType: "image/gif",
      upsert: false,
    });
    expect(gif.error).not.toBeNull();
    const tooBig = await memberA.client.storage.from(bucket).upload(`${folder}/big.png`, Buffer.alloc(4 * 1024 * 1024 + 1), {
      contentType: "image/png",
      upsert: false,
    });
    expect(tooBig.error).not.toBeNull();
    const exactRow = await memberA.client
      .from("handle_example_screenshots")
      .insert({
        workspace_id: sessions.workspaceA,
        handle_id: sessions.handleA,
        path: `${folder}/exact.png`,
        size_bytes: 4 * 1024 * 1024,
        content_type: "image/png",
      })
      .select("id")
      .single();
    expect(exactRow.error).toBeNull();
    if (exactRow.data?.id) createdIds.push(exactRow.data.id);
    const oversizeRow = await memberA.client
      .from("handle_example_screenshots")
      .insert({
        workspace_id: sessions.workspaceA,
        handle_id: sessions.handleA,
        path: `${folder}/over.png`,
        size_bytes: 4 * 1024 * 1024 + 1,
        content_type: "image/png",
      })
      .select("id");
    expect(oversizeRow.error?.code).toBe("23514");

    const anon = userClient();
    const anonFile = await anon.storage.from(bucket).download(path);
    expect(anonFile.error).not.toBeNull();
    const anonList = await anon.storage.from(bucket).list(folder);
    expect(JSON.stringify(anonList.data ?? [])).not.toContain("kept.png");

    const adminView = await appAdmin.client.storage.from(bucket).download(path);
    expect(adminView.error).not.toBeNull();
    const adminRows = await appAdmin.client.from("handle_example_screenshots").select("path");
    expect(adminRows.data ?? []).toEqual([]);

    const removed = await memberA.client.storage.from(bucket).remove([path]);
    expect(removed.error).toBeNull();
    const unlinked = await memberA.client.from("handle_example_screenshots").delete().eq("id", shotId).select("id");
    expect(unlinked.data).toEqual([{ id: shotId }]);
    if (exactRow.data?.id) {
      const exactRemoved = await memberA.client
        .from("handle_example_screenshots")
        .delete()
        .eq("id", exactRow.data.id)
        .select("id");
      expect(exactRemoved.data).toEqual([{ id: exactRow.data.id }]);
    }
    createdIds.length = 0;
  } finally {
    await admin.storage.from(bucket).remove([path, `${folder}/sneak.png`, `${folder}/note.gif`, `${folder}/big.png`, `${sessions.workspaceB}/${sessions.handleB}/own.png`]);
    if (createdIds.length > 0) {
      await admin.from("handle_example_screenshots").delete().in("id", createdIds);
    }
  }
});

test("another workspace cannot read what's on your mind, its photos, or its links", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  const ownerB = sessions.ownerB;
  const appAdmin = sessions.appAdmin;
  if (!admin || !memberA || !ownerB || !appAdmin) throw new Error("post input setup missing");

  const bucket = "post-inspiration-images";
  const note = "workspace-a private thought";
  const secretLink = "https://secret.example/a-private-page";
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const created = await admin
    .from("post_inputs")
    .insert({ workspace_id: sessions.workspaceA, note, status: "open" })
    .select("id")
    .single();
  if (created.error || !created.data) throw new Error(created.error?.message ?? "post input");
  const inputId = created.data.id as string;
  const folder = `${sessions.workspaceA}/${inputId}`;
  const path = `${folder}/kept.png`;
  const storagePaths = [path];
  let parkedId = "";

  try {
    const info = await admin.storage.getBucket(bucket);
    expect(info.data?.public).toBe(false);
    expect(Number(info.data?.file_size_limit)).toBe(4 * 1024 * 1024);

    const mine = await memberA.client.from("post_inputs").select("note").eq("id", inputId).single();
    expect(mine.data?.note).toBe(note);
    const hidden = await ownerB.client.from("post_inputs").select("note");
    expect(hidden.data ?? []).toEqual([]);
    expect(JSON.stringify(hidden.data ?? [])).not.toContain(note);
    const adminRows = await appAdmin.client.from("post_inputs").select("note");
    expect(adminRows.data ?? []).toEqual([]);

    const smuggled = await memberA.client
      .from("post_inputs")
      .insert({ workspace_id: sessions.workspaceB, note: "stolen thought" })
      .select("id");
    expect(smuggled.error?.code).toBe("42501");
    const edited = await ownerB.client.from("post_inputs").update({ note: "stolen" }).eq("id", inputId).select("id");
    expect(edited.data ?? []).toEqual([]);
    const removed = await ownerB.client.from("post_inputs").delete().eq("id", inputId).select("id");
    expect(removed.data ?? []).toEqual([]);
    const still = await admin.from("post_inputs").select("note").eq("id", inputId).single();
    expect(still.data?.note).toBe(note);

    const beside = await memberA.client
      .from("post_inputs")
      .insert({ workspace_id: sessions.workspaceA, note: "workspace-a parked draft", status: "draft" })
      .select("id")
      .single();
    expect(beside.error).toBeNull();
    parkedId = String(beside.data?.id ?? "");
    const hiddenParked = await ownerB.client.from("post_inputs").select("note");
    expect(hiddenParked.data ?? []).toEqual([]);
    expect(JSON.stringify(hiddenParked.data ?? [])).not.toContain("parked draft");
    const anonParked = await userClient().from("post_inputs").select("note");
    expect(anonParked.data ?? []).toEqual([]);
    const secondOpen = await memberA.client
      .from("post_inputs")
      .insert({ workspace_id: sessions.workspaceA, note: "second open", status: "open" })
      .select("id");
    expect(secondOpen.error?.code).toBe("23505");
    const posted = await memberA.client.from("post_inputs").update({ status: "posted" }).eq("id", inputId).select("status");
    expect(posted.error).not.toBeNull();
    await admin.from("post_inputs").delete().eq("id", parkedId);
    parkedId = "";

    const parked = await memberA.client.from("post_inputs").update({ status: "draft" }).eq("id", inputId).select("status").single();
    expect(parked.data?.status).toBe("draft");
    const whileParked = await memberA.client
      .from("post_inspirations")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        kind: "link",
        link_url: "https://secret.example/while-parked",
        link_readable: false,
      })
      .select("id");
    expect(whileParked.error?.message ?? "").toContain("open post");
    const reopened = await memberA.client.from("post_inputs").update({ status: "open" }).eq("id", inputId).select("status").single();
    expect(reopened.data?.status).toBe("open");

    const tooLong = await memberA.client
      .from("post_inputs")
      .update({ note: "a".repeat(2001) })
      .eq("id", inputId)
      .select("note");
    expect(tooLong.error).not.toBeNull();

    const linked = await memberA.client
      .from("post_inspirations")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        kind: "link",
        link_url: secretLink,
        link_readable: false,
      })
      .select("id, link_url")
      .single();
    expect(linked.error).toBeNull();
    expect(linked.data?.link_url).toBe(secretLink);
    const hiddenLinks = await ownerB.client.from("post_inspirations").select("link_url");
    expect(hiddenLinks.data ?? []).toEqual([]);
    expect(JSON.stringify(hiddenLinks.data ?? [])).not.toContain(secretLink);
    const claimed = await memberA.client
      .from("post_inspirations")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        kind: "link",
        link_url: "https://example.com/already-read",
        link_readable: true,
      })
      .select("id");
    expect(claimed.error).not.toBeNull();
    const stolenLink = await ownerB.client
      .from("post_inspirations")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        kind: "link",
        link_url: "https://example.com/stolen",
      })
      .select("id");
    expect(stolenLink.error?.code).toBe("42501");

    for (let i = 0; i < 7; i += 1) {
      const extra = await memberA.client
        .from("post_inspirations")
        .insert({
          workspace_id: sessions.workspaceA,
          post_input_id: inputId,
          kind: "link",
          link_url: `https://example.com/p/${i}`,
        })
        .select("id");
      expect(extra.error).toBeNull();
    }
    const overflow = await memberA.client
      .from("post_inspirations")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        kind: "link",
        link_url: "https://example.com/p/overflow",
      })
      .select("id");
    expect(overflow.error?.message ?? "").toContain("8 links");

    const uploaded = await memberA.client.storage.from(bucket).upload(path, png, {
      contentType: "image/png",
      upsert: false,
    });
    expect(uploaded.error).toBeNull();
    const shot = await memberA.client
      .from("post_inspirations")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        kind: "image",
        path,
        size_bytes: png.length,
        content_type: "image/png",
        file_name: "kept.png",
      })
      .select("id")
      .single();
    expect(shot.error).toBeNull();
    const downloaded = await memberA.client.storage.from(bucket).download(path);
    expect(downloaded.data?.size).toBe(png.length);
    const hiddenFile = await ownerB.client.storage.from(bucket).download(path);
    expect(hiddenFile.error).not.toBeNull();
    const hiddenList = await ownerB.client.storage.from(bucket).list(folder);
    expect(JSON.stringify(hiddenList.data ?? [])).not.toContain("kept.png");
    const sneaky = await ownerB.client.storage.from(bucket).upload(`${folder}/sneak.png`, png, {
      contentType: "image/png",
      upsert: false,
    });
    expect(sneaky.error).not.toBeNull();
    storagePaths.push(`${folder}/sneak.png`);
    const gif = await memberA.client.storage.from(bucket).upload(`${folder}/note.gif`, png, {
      contentType: "image/gif",
      upsert: false,
    });
    expect(gif.error).not.toBeNull();
    storagePaths.push(`${folder}/note.gif`);
    const tooBig = await memberA.client.storage
      .from(bucket)
      .upload(`${folder}/big.png`, Buffer.alloc(4 * 1024 * 1024 + 1), { contentType: "image/png", upsert: false });
    expect(tooBig.error).not.toBeNull();
    storagePaths.push(`${folder}/big.png`);
    const anonFile = await userClient().storage.from(bucket).download(path);
    expect(anonFile.error).not.toBeNull();
    const adminView = await appAdmin.client.storage.from(bucket).download(path);
    expect(adminView.error).not.toBeNull();

    for (let i = 0; i < 7; i += 1) {
      const fileName = `extra-${i}.png`;
      const extraPath = `${folder}/${fileName}`;
      storagePaths.push(extraPath);
      const extra = await memberA.client
        .from("post_inspirations")
        .insert({
          workspace_id: sessions.workspaceA,
          post_input_id: inputId,
          kind: "image",
          path: extraPath,
          size_bytes: 1,
          content_type: "image/png",
          file_name: fileName,
        })
        .select("id");
      expect(extra.error).toBeNull();
    }
    const extraPhoto = await memberA.client
      .from("post_inspirations")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        kind: "image",
        path: `${folder}/overflow.png`,
        size_bytes: 1,
        content_type: "image/png",
        file_name: "overflow.png",
      })
      .select("id");
    expect(extraPhoto.error?.message ?? "").toContain("8 photos");
  } finally {
    await admin.storage.from(bucket).remove(storagePaths);
    if (parkedId) await admin.from("post_inputs").delete().eq("id", parkedId);
    await admin.from("post_inputs").delete().eq("id", inputId);
  }
});

test("another workspace cannot read pitched ideas", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  const ownerB = sessions.ownerB;
  const appAdmin = sessions.appAdmin;
  if (!admin || !memberA || !ownerB || !appAdmin) throw new Error("idea setup missing");

  const created = await admin
    .from("post_inputs")
    .insert({ workspace_id: sessions.workspaceA, note: "workspace-a private thought", status: "open" })
    .select("id")
    .single();
  if (created.error || !created.data) throw new Error(created.error?.message ?? "post input");
  const inputId = created.data.id as string;
  const title = "workspace-a private idea";

  try {
    const parked = await memberA.client.from("post_inputs").update({ status: "draft" }).eq("id", inputId).select("status").single();
    expect(parked.data?.status).toBe("draft");
    const whileParked = await memberA.client
      .from("post_idea_sets")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        mode: "shared",
        steer: "",
        notices: "",
        image_count: 0,
        link_count: 0,
      })
      .select("id");
    expect(whileParked.error?.message ?? "").toContain("open post");
    const reopened = await memberA.client.from("post_inputs").update({ status: "open" }).eq("id", inputId).select("status").single();
    expect(reopened.data?.status).toBe("open");

    const set = await memberA.client
      .from("post_idea_sets")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        mode: "shared",
        steer: "",
        notices: "",
        image_count: 0,
        link_count: 0,
      })
      .select("id")
      .single();
    expect(set.error).toBeNull();
    const setId = set.data?.id as string;
    const idea = await memberA.client
      .from("post_ideas")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        set_id: setId,
        position: 1,
        title,
        hook: "A private hook.",
        reason: "Because it is theirs.",
        source: "From your note",
      })
      .select("id, title")
      .single();
    expect(idea.error).toBeNull();
    expect(idea.data?.title).toBe(title);

    const hidden = await ownerB.client.from("post_ideas").select("title");
    expect(hidden.data ?? []).toEqual([]);
    expect(JSON.stringify(hidden.data ?? [])).not.toContain(title);
    const hiddenSets = await ownerB.client.from("post_idea_sets").select("id");
    expect(hiddenSets.data ?? []).toEqual([]);
    const adminRows = await appAdmin.client.from("post_ideas").select("title");
    expect(adminRows.data ?? []).toEqual([]);

    const stolen = await ownerB.client
      .from("post_ideas")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        set_id: setId,
        position: 2,
        title: "stolen idea",
        hook: "Nope.",
        reason: "Nope.",
        source: "From your note",
      })
      .select("id");
    expect(stolen.error?.code).toBe("42501");
    const edited = await ownerB.client.from("post_ideas").update({ title: "stolen" }).eq("id", idea.data?.id).select("id");
    expect(edited.data ?? []).toEqual([]);
    const still = await memberA.client.from("post_ideas").select("title").eq("id", idea.data?.id).single();
    expect(still.data?.title).toBe(title);

    const marked = await memberA.client
      .from("post_ideas")
      .update({ saved_at: "2026-12-05T12:00:00.000Z" })
      .eq("id", idea.data?.id)
      .select("saved_at")
      .single();
    expect(marked.error).toBeNull();
    expect(marked.data?.saved_at).toBeTruthy();
    const flipped = await ownerB.client
      .from("post_ideas")
      .update({ saved_at: null })
      .eq("id", idea.data?.id)
      .select("saved_at");
    expect(flipped.data ?? []).toEqual([]);
    const kept = await memberA.client.from("post_ideas").select("saved_at").eq("id", idea.data?.id).single();
    expect(kept.data?.saved_at).toBeTruthy();
    const cleared = await memberA.client
      .from("post_ideas")
      .update({ saved_at: null })
      .eq("id", idea.data?.id)
      .select("saved_at")
      .single();
    expect(cleared.error).toBeNull();
    expect(cleared.data?.saved_at).toBeNull();
  } finally {
    await admin.from("post_inputs").delete().eq("id", inputId);
  }
});

test("another workspace cannot read a shaped brief", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  const ownerB = sessions.ownerB;
  const appAdmin = sessions.appAdmin;
  if (!admin || !memberA || !ownerB || !appAdmin) throw new Error("brief setup missing");

  const created = await admin
    .from("post_inputs")
    .insert({ workspace_id: sessions.workspaceA, note: "workspace-a private thought", status: "open" })
    .select("id")
    .single();
  if (created.error || !created.data) throw new Error(created.error?.message ?? "post input");
  const inputId = created.data.id as string;
  const takeaway = "workspace-a private takeaway";

  try {
    const set = await memberA.client
      .from("post_idea_sets")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        mode: "shared",
        steer: "",
        notices: "",
        image_count: 0,
        link_count: 0,
      })
      .select("id")
      .single();
    expect(set.error).toBeNull();
    const idea = await memberA.client
      .from("post_ideas")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        set_id: set.data?.id,
        position: 1,
        title: "workspace-a private idea",
        hook: "A private hook.",
        reason: "Because it is theirs.",
        source: "From your note",
        picked: true,
      })
      .select("id")
      .single();
    expect(idea.error).toBeNull();
    const parked = await memberA.client.from("post_inputs").update({ status: "draft" }).eq("id", inputId).select("status").single();
    expect(parked.data?.status).toBe("draft");
    const whileParked = await memberA.client
      .from("post_briefs")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        post_idea_id: idea.data?.id,
        step: "handles",
        version: 0,
        answers: {},
      })
      .select("id");
    expect(whileParked.error?.message ?? "").toContain("open post");
    const reopened = await memberA.client.from("post_inputs").update({ status: "open" }).eq("id", inputId).select("status").single();
    expect(reopened.data?.status).toBe("open");

    const brief = await memberA.client
      .from("post_briefs")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        post_idea_id: idea.data?.id,
        step: "handles",
        version: 0,
        answers: {},
      })
      .select("id")
      .single();
    expect(brief.error).toBeNull();
    const version = await memberA.client
      .from("post_brief_versions")
      .insert({
        workspace_id: sessions.workspaceA,
        post_brief_id: brief.data?.id,
        post_input_id: inputId,
        post_idea_id: idea.data?.id,
        version: 1,
        body: { takeaway },
      })
      .select("id")
      .single();
    expect(version.error).toBeNull();

    const mine = await memberA.client.from("post_brief_versions").select("body").eq("id", version.data?.id).single();
    expect(JSON.stringify(mine.data?.body)).toContain(takeaway);
    const hidden = await ownerB.client.from("post_briefs").select("id");
    expect(hidden.data ?? []).toEqual([]);
    const hiddenVersions = await ownerB.client.from("post_brief_versions").select("body");
    expect(hiddenVersions.data ?? []).toEqual([]);
    expect(JSON.stringify(hiddenVersions.data ?? [])).not.toContain(takeaway);
    const adminRows = await appAdmin.client.from("post_brief_versions").select("body");
    expect(adminRows.data ?? []).toEqual([]);

    const stolen = await ownerB.client
      .from("post_briefs")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        post_idea_id: idea.data?.id,
        step: "tone",
        answers: {},
      })
      .select("id");
    expect(stolen.error?.code).toBe("42501");
    const edited = await ownerB.client.from("post_briefs").update({ step: "tone" }).eq("id", brief.data?.id).select("id");
    expect(edited.data ?? []).toEqual([]);
    const changed = await ownerB.client
      .from("post_brief_versions")
      .update({ body: { takeaway: "stolen" } })
      .eq("id", version.data?.id)
      .select("id");
    expect(changed.data ?? []).toEqual([]);
    const still = await memberA.client.from("post_brief_versions").select("body").eq("id", version.data?.id).single();
    expect(JSON.stringify(still.data?.body)).toContain(takeaway);
    expect(JSON.stringify(still.data?.body)).not.toContain("stolen");
  } finally {
    await admin.from("post_inputs").delete().eq("id", inputId);
  }
});

test("another workspace cannot read a generated draft or its picture", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  const ownerB = sessions.ownerB;
  const appAdmin = sessions.appAdmin;
  if (!admin || !memberA || !ownerB || !appAdmin) throw new Error("draft setup missing");

  const bucket = "post-draft-images";
  const caption = "workspace-a private caption";
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const created = await admin
    .from("post_inputs")
    .insert({ workspace_id: sessions.workspaceA, note: "workspace-a private thought", status: "open" })
    .select("id")
    .single();
  if (created.error || !created.data) throw new Error(created.error?.message ?? "post input");
  const inputId = created.data.id as string;
  let picturePath = "";
  let redoPath = "";
  let finishedPath = "";

  try {
    const info = await admin.storage.getBucket(bucket);
    expect(info.data?.public).toBe(false);
    expect(Number(info.data?.file_size_limit)).toBe(4 * 1024 * 1024);

    const set = await memberA.client
      .from("post_idea_sets")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        mode: "shared",
        steer: "",
        notices: "",
        image_count: 0,
        link_count: 0,
      })
      .select("id")
      .single();
    expect(set.error).toBeNull();
    const idea = await memberA.client
      .from("post_ideas")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        set_id: set.data?.id,
        position: 1,
        title: "workspace-a private idea",
        hook: "A private hook.",
        reason: "Because it is theirs.",
        source: "From your note",
        picked: true,
      })
      .select("id")
      .single();
    expect(idea.error).toBeNull();
    const brief = await memberA.client
      .from("post_briefs")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputId,
        post_idea_id: idea.data?.id,
        step: "saved",
        version: 1,
        answers: {},
      })
      .select("id")
      .single();
    expect(brief.error).toBeNull();
    const version = await memberA.client
      .from("post_brief_versions")
      .insert({
        workspace_id: sessions.workspaceA,
        post_brief_id: brief.data?.id,
        post_input_id: inputId,
        post_idea_id: idea.data?.id,
        version: 1,
        body: { hook: "A private hook." },
      })
      .select("id")
      .single();
    expect(version.error).toBeNull();

    const draft = await memberA.client
      .from("post_drafts")
      .insert({
        workspace_id: sessions.workspaceA,
        post_brief_id: brief.data?.id,
        post_input_id: inputId,
        brief_version: 1,
        variant: 1,
        status: "partial",
        notice: "",
      })
      .select("id")
      .single();
    expect(draft.error).toBeNull();
    const draftId = String(draft.data?.id ?? "");
    picturePath = `${sessions.workspaceA}/${draftId}/picture.png`;
    const savedCaption = await memberA.client
      .from("post_draft_captions")
      .insert({
        workspace_id: sessions.workspaceA,
        post_draft_id: draftId,
        handle_id: "22222222-2222-4222-8222-222222222222",
        handle_name: "@dave.grows",
        platform: "Instagram",
        caption,
        hashtags: ["#hotsauce"],
        alt_text: "A private jar.",
      })
      .select("id")
      .single();
    expect(savedCaption.error).toBeNull();
    const uploaded = await memberA.client.storage.from(bucket).upload(picturePath, png, {
      contentType: "image/png",
      upsert: false,
    });
    expect(uploaded.error).toBeNull();
    const marked = await memberA.client
      .from("post_drafts")
      .update({ image_path: picturePath, image_content_type: "image/png", status: "ready" })
      .eq("id", draftId)
      .select("image_path")
      .single();
    expect(marked.error).toBeNull();
    expect(marked.data?.image_path).toBe(picturePath);

    const mine = await memberA.client.from("post_draft_captions").select("caption").eq("post_draft_id", draftId);
    expect(mine.data?.map((row) => row.caption)).toEqual([caption]);
    const hiddenDrafts = await ownerB.client.from("post_drafts").select("id, notice, image_path");
    expect(hiddenDrafts.data ?? []).toEqual([]);
    const hiddenCaptions = await ownerB.client.from("post_draft_captions").select("caption, alt_text");
    expect(hiddenCaptions.data ?? []).toEqual([]);
    expect(JSON.stringify(hiddenCaptions.data ?? [])).not.toContain(caption);
    const adminRows = await appAdmin.client.from("post_draft_captions").select("caption");
    expect(adminRows.data ?? []).toEqual([]);
    const anonRows = await userClient().from("post_drafts").select("id");
    expect(anonRows.data ?? []).toEqual([]);

    const stolen = await ownerB.client
      .from("post_drafts")
      .insert({
        workspace_id: sessions.workspaceA,
        post_brief_id: brief.data?.id,
        post_input_id: inputId,
        brief_version: 1,
        variant: 2,
      })
      .select("id");
    expect(stolen.error?.code).toBe("42501");
    const edited = await ownerB.client.from("post_drafts").update({ notice: "stolen" }).eq("id", draftId).select("id");
    expect(edited.data ?? []).toEqual([]);
    const still = await memberA.client.from("post_drafts").select("notice").eq("id", draftId).single();
    expect(still.data?.notice).toBe("");

    const pictureId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const redoCaption = "workspace-a redone caption";
    redoPath = `${sessions.workspaceA}/${draftId}/${pictureId}.png`;
    const take = await memberA.client
      .from("post_draft_caption_takes")
      .insert({
        workspace_id: sessions.workspaceA,
        post_draft_id: draftId,
        handle_id: "22222222-2222-4222-8222-222222222222",
        handle_name: "@dave.grows",
        platform: "Instagram",
        caption: redoCaption,
        hashtags: ["#secondtake"],
        alt_text: "Seen again.",
      })
      .select("id")
      .single();
    expect(take.error).toBeNull();
    const laterPicture = await memberA.client
      .from("post_draft_pictures")
      .insert({
        id: pictureId,
        workspace_id: sessions.workspaceA,
        post_draft_id: draftId,
        image_path: redoPath,
        image_content_type: "image/png",
      })
      .select("id")
      .single();
    expect(laterPicture.error).toBeNull();
    const rewritten = await memberA.client
      .from("post_draft_pictures")
      .update({ alt_text: "A private blue jar.", alt_stale: false })
      .eq("id", pictureId)
      .select("alt_text");
    expect(rewritten.error).toBeNull();
    expect(rewritten.data?.[0]?.alt_text).toBe("A private blue jar.");
    const stolenAlt = await ownerB.client
      .from("post_draft_pictures")
      .update({ alt_text: "stolen" })
      .eq("id", pictureId)
      .select("alt_text");
    expect(stolenAlt.data ?? []).toEqual([]);
    const keptAlt = await memberA.client.from("post_draft_pictures").select("alt_text").eq("id", pictureId).single();
    expect(keptAlt.data?.alt_text).toBe("A private blue jar.");
    const moved = await memberA.client
      .from("post_draft_pictures")
      .update({ image_path: `${sessions.workspaceA}/${draftId}/picture.png` })
      .eq("id", pictureId);
    expect(moved.error).not.toBeNull();
    const finishedRedo = `${sessions.workspaceA}/${draftId}/${pictureId}-finished.png`;
    const finishedOriginal = `${sessions.workspaceA}/${draftId}/picture-finished.png`;
    const placement = [
      {
        source: "library",
        logoId: "11111111-1111-4111-8111-111111111111",
        photoId: "",
        name: "Garden mark",
        role: "main",
        filePath: `${sessions.workspaceA}/11111111-1111-4111-8111-111111111111/main.png`,
        corner: "bottom-right",
        sizePercent: 12,
        marginPercent: 3,
        x: 0.85,
        y: 0.8,
        width: 0.12,
        height: 0.08,
        lowContrast: false,
      },
    ];
    const drawn = await memberA.client
      .from("post_draft_pictures")
      .update({ finished_image_path: finishedRedo, logo_placements: placement, logo_overlay_failed: false })
      .eq("id", pictureId)
      .select("finished_image_path, logo_overlay_failed");
    expect(drawn.error).toBeNull();
    expect(drawn.data?.[0]?.finished_image_path).toBe(finishedRedo);
    const drawnOriginal = await memberA.client
      .from("post_drafts")
      .update({ finished_image_path: finishedOriginal, logo_placements: placement, logo_overlay_failed: false })
      .eq("id", draftId)
      .select("finished_image_path");
    expect(drawnOriginal.error).toBeNull();
    expect(drawnOriginal.data?.[0]?.finished_image_path).toBe(finishedOriginal);
    const hiddenFinished = await ownerB.client.from("post_drafts").select("finished_image_path, logo_placements");
    expect(hiddenFinished.data ?? []).toEqual([]);
    const hiddenPlacement = await ownerB.client.from("post_draft_pictures").select("finished_image_path, logo_placements");
    expect(hiddenPlacement.data ?? []).toEqual([]);
    const textLayers = [
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        text: "workspace-a private picture text",
        fontId: "atkinson",
        color: "#ffffff",
        outline: true,
        x: 0.12,
        y: 0.4,
        width: 0.7,
        fontSize: 0.08,
      },
    ];
    const wroteText = await memberA.client.from("post_drafts").update({ text_layers: textLayers }).eq("id", draftId).select("text_layers");
    expect(wroteText.error).toBeNull();
    expect(JSON.stringify(wroteText.data ?? [])).toContain("workspace-a private picture text");
    const wroteLater = await memberA.client
      .from("post_draft_pictures")
      .update({ text_layers: textLayers })
      .eq("id", pictureId)
      .select("text_layers");
    expect(wroteLater.error).toBeNull();
    const hiddenText = await ownerB.client.from("post_drafts").select("text_layers");
    expect(hiddenText.data ?? []).toEqual([]);
    expect(JSON.stringify(hiddenText.data ?? [])).not.toContain("workspace-a private picture text");
    const hiddenLaterText = await ownerB.client.from("post_draft_pictures").select("text_layers");
    expect(hiddenLaterText.data ?? []).toEqual([]);
    const stolenText = await ownerB.client.from("post_drafts").update({ text_layers: [] }).eq("id", draftId).select("id");
    expect(stolenText.data ?? []).toEqual([]);
    const stolenLater = await ownerB.client.from("post_draft_pictures").update({ text_layers: [] }).eq("id", pictureId).select("id");
    expect(stolenLater.data ?? []).toEqual([]);
    const keptText = await memberA.client.from("post_drafts").select("text_layers").eq("id", draftId).single();
    expect(JSON.stringify(keptText.data?.text_layers ?? [])).toContain("workspace-a private picture text");
    const keptLater = await memberA.client.from("post_draft_pictures").select("text_layers").eq("id", pictureId).single();
    expect(JSON.stringify(keptLater.data?.text_layers ?? [])).toContain("workspace-a private picture text");
    finishedPath = finishedOriginal;
    const finishedUpload = await memberA.client.storage.from(bucket).upload(finishedOriginal, png, {
      contentType: "image/png",
      upsert: false,
    });
    expect(finishedUpload.error).toBeNull();
    const hiddenFinishedFile = await ownerB.client.storage.from(bucket).download(finishedOriginal);
    expect(hiddenFinishedFile.data).toBeNull();
    const redoUpload = await memberA.client.storage.from(bucket).upload(redoPath, png, {
      contentType: "image/png",
      upsert: false,
    });
    expect(redoUpload.error).toBeNull();

    const original = await memberA.client.from("post_draft_captions").select("caption").eq("post_draft_id", draftId);
    expect(original.data?.map((row) => row.caption)).toEqual([caption]);
    const seenTake = await memberA.client.from("post_draft_caption_takes").select("caption").eq("post_draft_id", draftId);
    expect(seenTake.data?.map((row) => row.caption)).toEqual([redoCaption]);
    const hiddenTakes = await ownerB.client.from("post_draft_caption_takes").select("caption, alt_text");
    expect(hiddenTakes.data ?? []).toEqual([]);
    expect(JSON.stringify(hiddenTakes.data ?? [])).not.toContain(redoCaption);
    const hiddenPictures = await ownerB.client.from("post_draft_pictures").select("image_path");
    expect(hiddenPictures.data ?? []).toEqual([]);
    const adminTakes = await appAdmin.client.from("post_draft_caption_takes").select("caption");
    expect(adminTakes.data ?? []).toEqual([]);
    const anonTakes = await userClient().from("post_draft_caption_takes").select("caption");
    expect(anonTakes.data ?? []).toEqual([]);
    const editedTake = await memberA.client
      .from("post_draft_caption_takes")
      .update({ caption: "stolen" })
      .eq("id", take.data?.id)
      .select("id");
    expect(editedTake.data ?? []).toEqual([]);
    const takeStill = await memberA.client.from("post_draft_caption_takes").select("caption").eq("id", take.data?.id).single();
    expect(takeStill.data?.caption).toBe(redoCaption);
    const stolenTake = await ownerB.client
      .from("post_draft_caption_takes")
      .insert({
        workspace_id: sessions.workspaceA,
        post_draft_id: draftId,
        handle_id: "22222222-2222-4222-8222-222222222222",
        handle_name: "@dave.grows",
        platform: "Instagram",
        caption: "stolen",
        hashtags: [],
        alt_text: "",
      })
      .select("id");
    expect(stolenTake.error?.code).toBe("42501");
    const badPath = await memberA.client
      .from("post_draft_pictures")
      .insert({
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        workspace_id: sessions.workspaceA,
        post_draft_id: draftId,
        image_path: `${sessions.workspaceA}/${draftId}/picture.png`,
        image_content_type: "image/png",
      })
      .select("id");
    expect(badPath.error).not.toBeNull();
    const hiddenRedo = await ownerB.client.storage.from(bucket).download(redoPath);
    expect(hiddenRedo.data).toBeNull();
    const sneakyRedo = await ownerB.client.storage.from(bucket).upload(redoPath, png, { contentType: "image/png" });
    expect(sneakyRedo.error).not.toBeNull();

    const signed = await memberA.client.storage.from(bucket).createSignedUrl(picturePath, 60);
    expect(signed.data?.signedUrl ?? "").toContain("/object/sign/post-draft-images/");
    expect(signed.data?.signedUrl ?? "").toContain("token=");
    const hiddenFile = await ownerB.client.storage.from(bucket).download(picturePath);
    expect(hiddenFile.data).toBeNull();
    const sneaky = await ownerB.client.storage.from(bucket).upload(picturePath, png, { contentType: "image/png" });
    expect(sneaky.error).not.toBeNull();

    const chosen = await memberA.client
      .from("post_drafts")
      .update({ chosen_picture_kind: "picture", chosen_picture_id: pictureId })
      .eq("id", draftId)
      .select("chosen_picture_kind, chosen_picture_id")
      .single();
    expect(chosen.error).toBeNull();
    expect(chosen.data?.chosen_picture_kind).toBe("picture");
    expect(chosen.data?.chosen_picture_id).toBe(pictureId);
    const hiddenChoice = await ownerB.client.from("post_drafts").select("chosen_picture_kind, chosen_picture_id");
    expect(hiddenChoice.data ?? []).toEqual([]);
    const anonChoice = await userClient().from("post_drafts").select("chosen_picture_id");
    expect(anonChoice.data ?? []).toEqual([]);
    const stolenChoice = await ownerB.client
      .from("post_drafts")
      .update({ chosen_picture_kind: "original", chosen_picture_id: null })
      .eq("id", draftId)
      .select("id");
    expect(stolenChoice.data ?? []).toEqual([]);
    const stillChosen = await memberA.client.from("post_drafts").select("chosen_picture_kind, chosen_picture_id").eq("id", draftId).single();
    expect(stillChosen.data?.chosen_picture_kind).toBe("picture");
    expect(stillChosen.data?.chosen_picture_id).toBe(pictureId);

    const otherDraft = await memberA.client
      .from("post_drafts")
      .insert({
        workspace_id: sessions.workspaceA,
        post_brief_id: brief.data?.id,
        post_input_id: inputId,
        brief_version: 1,
        variant: 2,
        status: "partial",
        notice: "",
      })
      .select("id")
      .single();
    expect(otherDraft.error).toBeNull();
    const otherDraftId = String(otherDraft.data?.id ?? "");
    const otherPictureId = "abababab-abab-4aba-8aba-abababababab";
    const otherPicture = await memberA.client
      .from("post_draft_pictures")
      .insert({
        id: otherPictureId,
        workspace_id: sessions.workspaceA,
        post_draft_id: otherDraftId,
        image_path: `${sessions.workspaceA}/${otherDraftId}/${otherPictureId}.png`,
        image_content_type: "image/png",
      })
      .select("id")
      .single();
    expect(otherPicture.error).toBeNull();
    const refused = await memberA.client
      .from("post_drafts")
      .update({ chosen_picture_kind: "picture", chosen_picture_id: otherPictureId })
      .eq("id", draftId)
      .select("chosen_picture_id");
    expect(refused.error).not.toBeNull();
    expect(refused.data ?? []).toEqual([]);
    const keptChoice = await memberA.client.from("post_drafts").select("chosen_picture_id").eq("id", draftId).single();
    expect(keptChoice.data?.chosen_picture_id).toBe(pictureId);

    const otherChosen = await memberA.client
      .from("post_drafts")
      .update({ chosen_picture_kind: "picture", chosen_picture_id: otherPictureId })
      .eq("id", otherDraftId)
      .select("chosen_picture_id")
      .single();
    expect(otherChosen.error).toBeNull();
    const removedPicture = await admin.from("post_draft_pictures").delete().eq("id", otherPictureId);
    expect(removedPicture.error).toBeNull();
    const cleared = await memberA.client
      .from("post_drafts")
      .select("chosen_picture_kind, chosen_picture_id")
      .eq("id", otherDraftId)
      .single();
    expect(cleared.data?.chosen_picture_kind).toBe("unset");
    expect(cleared.data?.chosen_picture_id).toBeNull();
  } finally {
    if (picturePath || redoPath || finishedPath) {
      await admin.storage.from(bucket).remove([picturePath, redoPath, finishedPath].filter(Boolean));
    }
    await admin.from("post_inputs").delete().eq("id", inputId);
  }
});

test("only an app admin can change the picture tier, and members can read it", async () => {
  const memberA = sessions.memberA;
  const appAdmin = sessions.appAdmin;
  if (!memberA || !appAdmin) throw new Error("picture tier setup missing");

  const key = "make_post_image_tier";
  try {
    const seen = await memberA.client.from("app_settings").select("value").eq("key", key).single();
    expect(seen.error).toBeNull();
    expect(seen.data?.value).toBe("best");

    const blocked = await memberA.client.from("app_settings").update({ value: "standard" }).eq("key", key).select("value");
    expect(blocked.data ?? []).toEqual([]);
    const unchanged = await memberA.client.from("app_settings").select("value").eq("key", key).single();
    expect(unchanged.data?.value).toBe("best");

    const inserted = await memberA.client.from("app_settings").insert({ key: "other", value: "best" }).select("key");
    expect(inserted.error).not.toBeNull();

    const saved = await appAdmin.client.from("app_settings").update({ value: "standard" }).eq("key", key).select("value").single();
    expect(saved.error).toBeNull();
    expect(saved.data?.value).toBe("standard");
    const memberSees = await memberA.client.from("app_settings").select("value").eq("key", key).single();
    expect(memberSees.data?.value).toBe("standard");

    const anon = await userClient().from("app_settings").select("value");
    expect(anon.data ?? []).toEqual([]);
  } finally {
    await appAdmin.client.from("app_settings").update({ value: "best" }).eq("key", key);
  }
});

test("a logo stays in its workspace, and deleting it clears the handle and the file", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  const ownerB = sessions.ownerB;
  const appAdmin = sessions.appAdmin;
  if (!admin || !memberA || !ownerB || !appAdmin) throw new Error("logo setup missing");

  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const bucket = LOGO_BUCKET;
  let logoA = "";
  let logoB = "";
  let pathA = "";
  const anon = userClient();

  try {
    const created = await createWorkspaceLogo(memberA.client, {
      workspaceId: sessions.workspaceA,
      name: "Workspace A mark",
      bytes: new Uint8Array(png),
    });
    logoA = created.id;
    pathA = created.main?.path ?? "";
    expect(pathA).toBe(`${sessions.workspaceA}/${logoA}/main.png`);
    expect(created.main?.width).toBeGreaterThan(0);

    const other = await createWorkspaceLogo(ownerB.client, {
      workspaceId: sessions.workspaceB,
      name: "Workspace B mark",
      bytes: new Uint8Array(png),
    });
    logoB = other.id;

    const mine = await memberA.client.from("workspace_logos").select("name").eq("id", logoA);
    expect(mine.data?.map((row) => row.name)).toEqual(["Workspace A mark"]);
    const hiddenLogos = await ownerB.client.from("workspace_logos").select("id, name");
    expect(hiddenLogos.data?.map((row) => row.id)).toEqual([logoB]);
    expect(JSON.stringify(hiddenLogos.data ?? [])).not.toContain(logoA);
    const hiddenFiles = await ownerB.client.from("workspace_logo_files").select("path");
    expect(JSON.stringify(hiddenFiles.data ?? [])).not.toContain(pathA);
    const adminRows = await appAdmin.client.from("workspace_logos").select("name");
    expect(adminRows.data ?? []).toEqual([]);
    const anonRows = await anon.from("workspace_logos").select("name");
    expect(anonRows.data ?? []).toEqual([]);

    const signed = await memberA.client.storage.from(bucket).createSignedUrl(pathA, 60);
    expect(signed.error).toBeNull();
    expect(signed.data?.signedUrl ?? "").toContain(`/object/sign/${bucket}/`);
    expect(signed.data?.signedUrl ?? "").toContain("token=");
    expect(signed.data?.signedUrl ?? "").not.toContain(".svg");
    const hiddenSign = await ownerB.client.storage.from(bucket).createSignedUrl(pathA, 60);
    expect(hiddenSign.data?.signedUrl ?? null).toBeNull();
    const downloaded = await memberA.client.storage.from(bucket).download(pathA);
    expect(downloaded.data?.size).toBeGreaterThan(0);
    const hiddenFile = await ownerB.client.storage.from(bucket).download(pathA);
    expect(hiddenFile.data).toBeNull();
    const listed = await memberA.client.storage.from(bucket).list(`${sessions.workspaceA}/${logoA}`);
    expect(listed.data?.map((file) => file.name)).toContain("main.png");
    expect(listed.data?.map((file) => file.name).join(" ")).not.toContain(".svg");
    const hiddenList = await ownerB.client.storage.from(bucket).list(`${sessions.workspaceA}/${logoA}`);
    expect(JSON.stringify(hiddenList.data ?? [])).not.toContain("main.png");

    const sneaky = await ownerB.client.storage.from(bucket).upload(pathA, png, { contentType: "image/png" });
    expect(sneaky.error).not.toBeNull();
    const renamed = await ownerB.client.from("workspace_logos").update({ name: "Stolen" }).eq("id", logoA).select("id");
    expect(renamed.data ?? []).toEqual([]);
    const removedByOther = await ownerB.client.from("workspace_logos").delete().eq("id", logoA).select("id");
    expect(removedByOther.data ?? []).toEqual([]);
    const stillNamed = await memberA.client.from("workspace_logos").select("name").eq("id", logoA).single();
    expect(stillNamed.data?.name).toBe("Workspace A mark");
    const stolenInsert = await ownerB.client
      .from("workspace_logos")
      .insert({ workspace_id: sessions.workspaceA, name: "Sneaky mark" })
      .select("id");
    expect(stolenInsert.error?.code).toBe("42501");

    const svg = await memberA.client.storage.from(bucket).upload(`${sessions.workspaceA}/${logoA}/mark.svg`, Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), {
      contentType: "image/svg+xml",
    });
    expect(svg.error).not.toBeNull();
    const svgAsPng = await memberA.client.storage
      .from(bucket)
      .upload(`${sessions.workspaceA}/${logoA}/main.svg`, Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), {
        contentType: "image/png",
      });
    expect(svgAsPng.error).not.toBeNull();
    const jpeg = await memberA.client.storage.from(bucket).upload(`${sessions.workspaceA}/${logoA}/light.png`, Buffer.from([0xff, 0xd8, 0xff]), {
      contentType: "image/jpeg",
    });
    expect(jpeg.error).not.toBeNull();

    const fresh = await memberA.client
      .from("handles")
      .insert({ workspace_id: sessions.workspaceA, platform: "X", name: "@logo.defaults" })
      .select("default_logo_id, logo_corner, logo_size_percent, logo_margin_percent")
      .single();
    expect(fresh.error).toBeNull();
    expect(fresh.data?.default_logo_id).toBeNull();
    expect(fresh.data?.logo_corner).toBe("bottom-right");
    expect(Number(fresh.data?.logo_size_percent)).toBe(12);
    expect(Number(fresh.data?.logo_margin_percent)).toBe(3);
    await memberA.client.from("handles").delete().eq("name", "@logo.defaults");

    const crossed = await memberA.client.from("handles").update({ default_logo_id: logoB }).eq("id", sessions.handleA).select("id");
    expect(crossed.data ?? []).toEqual([]);
    const badCorner = await memberA.client.from("handles").update({ logo_corner: "middle" }).eq("id", sessions.handleA);
    expect(badCorner.error).not.toBeNull();
    const chosen = await memberA.client
      .from("handles")
      .update({
        default_logo_id: logoA,
        logo_corner: "top-left",
        logo_size_percent: 18,
        logo_margin_percent: 5,
      })
      .eq("id", sessions.handleA)
      .select("default_logo_id, logo_corner, logo_size_percent, logo_margin_percent")
      .single();
    expect(chosen.error).toBeNull();
    expect(chosen.data?.default_logo_id).toBe(logoA);
    expect(chosen.data?.logo_corner).toBe("top-left");
    expect(Number(chosen.data?.logo_size_percent)).toBe(18);
    expect(Number(chosen.data?.logo_margin_percent)).toBe(5);

    await deleteWorkspaceLogo(memberA.client, logoA);
    logoA = "";
    const cleared = await memberA.client.from("handles").select("default_logo_id, logo_corner").eq("id", sessions.handleA).single();
    expect(cleared.data?.default_logo_id).toBeNull();
    expect(cleared.data?.logo_corner).toBe("top-left");
    const gone = await admin.storage.from(bucket).download(pathA);
    expect(gone.data).toBeNull();
    const rowGone = await admin.from("workspace_logos").select("id").eq("id", created.id);
    expect(rowGone.data ?? []).toEqual([]);
    const filesGone = await admin.from("workspace_logo_files").select("path").eq("path", pathA);
    expect(filesGone.data ?? []).toEqual([]);
  } finally {
    if (logoA) await deleteWorkspaceLogo(memberA.client, logoA).catch(() => undefined);
    if (logoB) await deleteWorkspaceLogo(ownerB.client, logoB).catch(() => undefined);
    if (pathA) await admin.storage.from(bucket).remove([pathA]);
    await admin.from("handles").delete().eq("name", "@logo.defaults");
    await admin
      .from("handles")
      .update({
        default_logo_id: null,
        logo_corner: "bottom-right",
        logo_size_percent: 12,
        logo_margin_percent: 3,
      })
      .eq("id", sessions.handleA);
  }
});

test("another workspace cannot read or use a photo original or a reference photo", async () => {
  const admin = sessions.admin;
  const memberA = sessions.memberA;
  const ownerB = sessions.ownerB;
  if (!admin || !memberA || !ownerB) throw new Error("photo setup missing");
  const db = admin;

  const bucket = "post-photo-originals";
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  async function openInput(workspaceId: string, note: string) {
    const existing = await db
      .from("post_inputs")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("status", "open")
      .maybeSingle();
    if (existing.data?.id) return { id: String(existing.data.id), created: false };
    const created = await db.from("post_inputs").insert({ workspace_id: workspaceId, note, status: "open" }).select("id").single();
    if (created.error || !created.data) throw new Error(created.error?.message ?? "post input");
    return { id: String(created.data.id), created: true };
  }
  const inputA = await openInput(sessions.workspaceA, "photo a");
  const inputB = await openInput(sessions.workspaceB, "photo b");
  const inputAId = inputA.id;
  const inputBId = inputB.id;
  const originalPath = `${sessions.workspaceA}/${inputAId}/kept.png`;
  const foreignInspiration = `${sessions.workspaceB}/${inputBId}/theirs.jpg`;
  const ownInspiration = `${sessions.workspaceA}/${inputAId}/mine.jpg`;
  let inspirationB = "";
  let inspirationA = "";

  try {
    const info = await admin.storage.getBucket(bucket);
    expect(info.data?.public).toBe(false);
    expect(Number(info.data?.file_size_limit)).toBe(25 * 1024 * 1024);

    const uploaded = await memberA.client.storage.from(bucket).upload(originalPath, png, {
      contentType: "image/png",
      upsert: false,
    });
    expect(uploaded.error).toBeNull();
    const row = await memberA.client
      .from("post_photo_originals")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputAId,
        path: originalPath,
        content_type: "image/png",
        size_bytes: png.byteLength,
        file_name: "kept.png",
      })
      .select("id")
      .single();
    expect(row.error).toBeNull();

    const hiddenRows = await ownerB.client.from("post_photo_originals").select("path, file_name");
    expect(hiddenRows.data ?? []).toEqual([]);
    const hiddenFile = await ownerB.client.storage.from(bucket).download(originalPath);
    expect(hiddenFile.data).toBeNull();
    const sneaky = await ownerB.client.storage.from(bucket).upload(`${sessions.workspaceA}/${inputAId}/sneak.png`, png, {
      contentType: "image/png",
      upsert: false,
    });
    expect(sneaky.error).not.toBeNull();
    const crossed = await ownerB.client.from("post_photo_originals").insert({
      workspace_id: sessions.workspaceA,
      post_input_id: inputAId,
      path: originalPath,
      content_type: "image/png",
      size_bytes: png.byteLength,
      file_name: "kept.png",
    });
    expect(crossed.error).not.toBeNull();
    const tooBig = await memberA.client.storage.from(bucket).upload(`${sessions.workspaceA}/${inputAId}/big.png`, Buffer.alloc(25 * 1024 * 1024 + 1), {
      contentType: "image/png",
      upsert: false,
    });
    expect(tooBig.error).not.toBeNull();

    const photoB = await admin
      .from("post_inspirations")
      .insert({
        workspace_id: sessions.workspaceB,
        post_input_id: inputBId,
        kind: "image",
        path: foreignInspiration,
        size_bytes: png.byteLength,
        content_type: "image/jpeg",
        file_name: "theirs.jpg",
      })
      .select("id")
      .single();
    const photoA = await admin
      .from("post_inspirations")
      .insert({
        workspace_id: sessions.workspaceA,
        post_input_id: inputAId,
        kind: "image",
        path: ownInspiration,
        size_bytes: png.byteLength,
        content_type: "image/jpeg",
        file_name: "mine.jpg",
      })
      .select("id")
      .single();
    expect(photoB.error).toBeNull();
    expect(photoA.error).toBeNull();
    inspirationB = String(photoB.data?.id ?? "");
    inspirationA = String(photoA.data?.id ?? "");
    const refused = await referenceChoiceForWorkspace(memberA.client, sessions.workspaceA, inspirationB);
    expect("error" in refused && refused.error).toBe(PHOTO_NOT_IN_WORKSPACE);
    const allowed = await referenceChoiceForWorkspace(memberA.client, sessions.workspaceA, inspirationA);
    expect("photo" in allowed && allowed.photo.shrunkPath).toBe(ownInspiration);
    const hiddenInspiration = await ownerB.client.from("post_inspirations").select("file_name").eq("id", inspirationA);
    expect(hiddenInspiration.data ?? []).toEqual([]);
    const stolenChoice = await loadUserPhotoBytes(memberA.client, sessions.workspaceA, "user_photo", {
      kind: "reference",
      fileName: "theirs.jpg",
      shrunkPath: foreignInspiration,
      originalPath: foreignInspiration,
      originalBucket: "post-inspiration-images",
      inspirationId: inspirationB,
    });
    expect(stolenChoice).toEqual({ error: PHOTO_NOT_IN_WORKSPACE });
    const stolenVersion = await loadVersionOnePhoto(
      memberA.client,
      sessions.workspaceA,
      "user_photo",
      `${sessions.workspaceB}/${inputBId}/picture.jpg`,
    );
    expect(stolenVersion).toEqual({ error: PHOTO_NOT_IN_WORKSPACE });
  } finally {
    await admin.storage.from(bucket).remove([originalPath, `${sessions.workspaceA}/${inputAId}/big.png`, `${sessions.workspaceA}/${inputAId}/sneak.png`]);
    if (inspirationA) await admin.from("post_inspirations").delete().eq("id", inspirationA);
    if (inspirationB) await admin.from("post_inspirations").delete().eq("id", inspirationB);
    await admin.from("post_photo_originals").delete().eq("path", originalPath);
    const createdInputs = [inputA.created ? inputAId : "", inputB.created ? inputBId : ""].filter(Boolean);
    if (createdInputs.length > 0) await admin.from("post_inputs").delete().in("id", createdInputs);
  }
});
