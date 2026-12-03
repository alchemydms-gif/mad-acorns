"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { callbackUrl, magicLinkOptions, normalizeEmail } from "@/lib/sign-in";
import { createClient } from "@/lib/supabase/server";

export async function requestMagicLink(formData: FormData) {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  if (!email) redirect("/sign-in?status=invalid");

  const supabase = await createClient();
  const invited = await supabase.rpc("email_is_invited", { target_email: email });
  if (invited.error || invited.data !== true) redirect("/sign-in?status=refused");

  const redirectTo = callbackUrl(
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NODE_ENV,
    (await headers()).get("host"),
  );
  if (!redirectTo) redirect("/sign-in?status=failed");

  const sent = await supabase.auth.signInWithOtp({
    email,
    options: magicLinkOptions(redirectTo),
  });
  redirect(sent.error ? "/sign-in?status=failed" : "/sign-in?status=sent");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/sign-in");
}
