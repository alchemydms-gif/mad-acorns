"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  callbackUrl,
  magicLinkOptions,
  normalizeEmail,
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

  if (email && redirectTo) {
    const supabase = await createClient();
    try {
      // Account creation stays off. Auth emails a link only when this address
      // is already a user. The result is ignored so both outcomes share a screen.
      await supabase.auth.signInWithOtp({
        email,
        options: magicLinkOptions(redirectTo),
      });
    } catch {
      // A missing account, a rate limit, and a delivery problem use the same screen.
    }
    await pause(signInDelayMs(started, Date.now()));
  }

  const status = visibleSignInStatus({
    email,
    siteConfigured: Boolean(redirectTo),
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
