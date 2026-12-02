import { findOrCreateUser, normalizeEmail, requireLocalAdmin } from "./local-client.mjs";

const email = normalizeEmail(process.argv[2]);
const workspaceName = (process.argv[3] || "Home").trim();

if (!email) {
  console.error("Usage: node scripts/bootstrap-admin.mjs <email> [workspace name]");
  console.error("Read API_URL and SERVICE_ROLE_KEY from `npx supabase status --env`.");
  process.exit(1);
}
if (workspaceName.length < 1 || workspaceName.length > 80) {
  console.error("Need a workspace name of 1 to 80 characters.");
  process.exit(1);
}

const admin = requireLocalAdmin();
const userId = await findOrCreateUser(admin, email);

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

const invite = await admin.from("invites").upsert(
  { email, workspace_id: workspaceId, workspace_name: null, role: "owner" },
  { onConflict: "email" },
);
if (invite.error) throw new Error(invite.error.message);

console.log(`App admin ${email} owns workspace ${workspaceId}.`);
