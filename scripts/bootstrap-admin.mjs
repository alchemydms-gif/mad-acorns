import { createClient } from "@supabase/supabase-js";
import ws from "ws";

// supabase-js opens a realtime socket. Node 20 has no global WebSocket.
if (typeof globalThis.WebSocket === "undefined") {
  globalThis.WebSocket = ws;
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.API_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY;
const email = process.argv[2]?.trim().toLowerCase();
const workspaceName = (process.argv[3] || "Home").trim();

if (!url || !serviceKey || !email) {
  console.error("Usage: node scripts/bootstrap-admin.mjs <email> [workspace name]");
  console.error("Read API_URL and SERVICE_ROLE_KEY from `npx supabase status --env`.");
  process.exit(1);
}

const host = new URL(url).hostname;
if (host !== "127.0.0.1" && host !== "localhost") {
  console.error(`Refusing to bootstrap an admin against ${host}. Use the local stack.`);
  process.exit(1);
}

if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || workspaceName.length < 1 || workspaceName.length > 80) {
  console.error("Need a normal email and a workspace name of 1 to 80 characters.");
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
if (listed.error) throw new Error(listed.error.message);

let userId = listed.data.users.find((user) => user.email?.toLowerCase() === email)?.id;
if (!userId) {
  const created = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (created.error || !created.data.user) {
    throw new Error(created.error?.message ?? "Could not create the admin user.");
  }
  userId = created.data.user.id;
}

const adminRow = await admin.from("app_admins").upsert({ user_id: userId }, { onConflict: "user_id" });
if (adminRow.error) throw new Error(adminRow.error.message);

const existing = await admin
  .from("workspaces")
  .select("id")
  .eq("created_by", userId)
  .eq("name", workspaceName)
  .maybeSingle();
if (existing.error) throw new Error(existing.error.message);

let workspaceId = existing.data?.id;
if (!workspaceId) {
  const created = await admin
    .from("workspaces")
    .insert({ name: workspaceName, created_by: userId, monthly_spend_cap_usd: 0 })
    .select("id")
    .single();
  if (created.error || !created.data) throw new Error(created.error?.message ?? "Could not create the workspace.");
  workspaceId = created.data.id;
}

const member = await admin.from("workspace_members").upsert(
  { workspace_id: workspaceId, user_id: userId, role: "owner" },
  { onConflict: "workspace_id,user_id" },
);
if (member.error) throw new Error(member.error.message);

console.log(`App admin ${email} owns workspace ${workspaceId}.`);
