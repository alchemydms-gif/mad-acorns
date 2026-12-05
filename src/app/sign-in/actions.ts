"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  callbackUrl,
  magicLinkOptions,
  normalizeEmail,
  shouldSendMagicLink,
  signInDelayMs,
  visibleSignInStatus,
} from "@/lib/sign-in";
import { WORKSPACE_COOKIE, workspaceCookieOptions } from "@/lib/workspace-choice";
import { createClient } from "@/lib/supabase/server";

function pause(ms: number) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function requestMagicLink(formData: FormData) {
  const started = Date.now();
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const redirectTo = email
    ? callbackUrl(process.env.NEXT_PUBLIC_SITE_URL, process.env.NODE_ENV, (await headers()).get("host"))
    : null;

  let lookupFailed = false;
  if (email && redirectTo) {
    const supabase = await createClient();
    const lookup = await supabase.rpc("email_is_invited", { target_email: email });
    lookupFailed = Boolean(lookup.error);
    const status = visibleSignInStatus({ email, siteConfigured: true, lookupFailed });
    if (shouldSendMagicLink({ status, invited: lookup.data === true })) {
      try {
        await supabase.auth.signInWithOtp({
          email,
          options: magicLinkOptions(redirectTo),
        });
      } catch {
        // Delivery problems use the same screen as a successful send.
      }
    }
    await pause(signInDelayMs(started, Date.now()));
  }

  const status = visibleSignInStatus({
    email,
    siteConfigured: Boolean(redirectTo),
    lookupFailed,
  });
  if (status === "sent" && email) {
    redirect(`/sign-in?status=sent&email=${encodeURIComponent(email)}`);
  }
  redirect(`/sign-in?status=${status}`);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const jar = await cookies();
  jar.set(WORKSPACE_COOKIE, "", { ...workspaceCookieOptions(process.env.NODE_ENV), maxAge: 0 });
  redirect("/sign-in");
}
