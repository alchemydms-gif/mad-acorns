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
  const supabase = await createClient();
  if (code) {
    const exchanged = await supabase.auth.exchangeCodeForSession(code);
    if (!exchanged.error) {
      return NextResponse.redirect(new URL("/", origin));
    }
  }
  // A link can be opened twice (a browser or mail app loads it again). The
  // first open signs the person in and uses up the code, so the second one
  // fails. If they are already signed in, send them in instead of showing
  // "That sign-in link didn't work".
  const { data } = await supabase.auth.getUser();
  if (data.user) {
    return NextResponse.redirect(new URL("/", origin));
  }
  return NextResponse.redirect(new URL("/sign-in?status=link", origin));
}
