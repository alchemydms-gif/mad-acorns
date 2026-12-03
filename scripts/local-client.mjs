import { createClient } from "@supabase/supabase-js";
import ws from "ws";

if (typeof globalThis.WebSocket === "undefined") {
  globalThis.WebSocket = ws;
}

export function requireLocalAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.API_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.error("Set API_URL and SERVICE_ROLE_KEY from `npx supabase status --env`.");
    process.exit(1);
  }
  const host = new URL(url).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") {
    console.error(`Refusing to use the service role against ${host}. Use the local stack.`);
    process.exit(1);
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function normalizeEmail(value) {
  const email = value?.trim().toLowerCase() ?? "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 320) return null;
  return email;
}

export async function findOrCreateUser(admin, email) {
  for (let page = 1; page <= 5; page += 1) {
    const listed = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (listed.error) throw new Error(listed.error.message);
    const found = listed.data.users.find((user) => user.email?.toLowerCase() === email);
    if (found) return found.id;
    if (listed.data.users.length < 200) break;
  }
  const created = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (created.error || !created.data.user) {
    throw new Error(created.error?.message ?? "Could not create the user.");
  }
  return created.data.user.id;
}
