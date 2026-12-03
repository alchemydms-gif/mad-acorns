import { NextResponse } from "next/server";
import { redirectOrigin } from "@/lib/sign-in";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  // Stay on the local host the browser used. Next can report a different origin,
  // and a hop between localhost and 127.0.0.1 drops the session cookie. On a
  // real domain the configured site URL is the origin, not the internal one.
  const origin = redirectOrigin({
    host: request.headers.get("host"),
    requestOrigin: url.origin,
    configured: process.env.NEXT_PUBLIC_SITE_URL,
    nodeEnv: process.env.NODE_ENV,
  });
  const code = url.searchParams.get("code");
  if (code) {
    const supabase = await createClient();
    const exchanged = await supabase.auth.exchangeCodeForSession(code);
    if (!exchanged.error) {
      return NextResponse.redirect(new URL("/", origin));
    }
  }
  return NextResponse.redirect(new URL("/sign-in?status=link", origin));
}
