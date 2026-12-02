import { planInvite } from "../src/lib/invite-plan.mjs";
import { findOrCreateUser, normalizeEmail, requireLocalAdmin } from "./local-client.mjs";

const email = normalizeEmail(process.argv[2]);
const args = process.argv.slice(3);
const workspaceFlag = args.indexOf("--workspace");
const joinFlag = args.indexOf("--join");
const roleFlag = args.indexOf("--role");

if (!email || (workspaceFlag === -1 && joinFlag === -1)) {
  console.error("Usage: node scripts/invite.mjs <email> --workspace \"Name\"");
  console.error("       node scripts/invite.mjs <email> --join <workspace-id> [--role member|owner]");
  process.exit(1);
}

const plan = planInvite({
  workspaceName: workspaceFlag === -1 ? undefined : args[workspaceFlag + 1],
  workspaceId: joinFlag === -1 ? undefined : args[joinFlag + 1],
  role: roleFlag === -1 ? undefined : args[roleFlag + 1],
});
if (!plan.ok) {
  console.error(plan.error);
  process.exit(1);
}

const admin = requireLocalAdmin();
const saved = await admin.from("invites").upsert(
  {
    email,
    workspace_id: plan.workspaceId,
    workspace_name: plan.workspaceName,
    role: plan.role,
  },
  { onConflict: "email" },
);
if (saved.error) throw new Error(saved.error.message);

const userId = await findOrCreateUser(admin, email);
const placed = await admin.rpc("provision_invited_user", { target_user: userId });
if (placed.error || !placed.data) {
  throw new Error(placed.error?.message ?? "Could not place the invited user.");
}

console.log(`${email} can sign in. Workspace ${placed.data}.`);
