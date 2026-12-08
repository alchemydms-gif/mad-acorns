import { normalizeEmail, requireLocalAdmin } from "./local-client.mjs";

const email = normalizeEmail(process.argv[2]);

if (!email) {
  console.error("Usage: node scripts/revoke-invite.mjs <email>");
  console.error("Read API_URL and SERVICE_ROLE_KEY from `npx supabase status --env`.");
  process.exit(1);
}

const admin = requireLocalAdmin();
const result = await admin.rpc("revoke_invite", { target_email: email });
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

const report = result.data;
const message =
  report && typeof report === "object" && typeof report.message === "string"
    ? report.message
    : "";
if (!message) {
  console.error("Revoke did not report what happened.");
  process.exit(1);
}

console.log(message);
