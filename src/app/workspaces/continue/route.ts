import { cookies } from "next/headers";
import { connection, NextResponse } from "next/server";
import { redirectOrigin } from "@/lib/sign-in";
import { createClient } from "@/lib/supabase/server";
import {
  continueDestination,
  parseWorkspaceId,
  routeAfterSignIn,
  WORKSPACE_COOKIE,
  workspaceCookieOptions,
} from "@/lib/workspace-choice";
import { listMyWorkspaces } from "@/lib/workspaces";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const origin = redirectOrigin({
    host: request.headers.get("host"),
    requestOrigin: url.origin,
    configured: process.env.NEXT_PUBLIC_SITE_URL,
    nodeEnv: process.env.NODE_ENV,
  });
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.redirect(new URL("/sign-in", origin));

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) {
    return NextResponse.redirect(new URL("/?load=failed", origin));
  }

  const jar = await cookies();
  const decision = routeAfterSignIn(
    loaded.workspaces,
    parseWorkspaceId(jar.get(WORKSPACE_COOKIE)?.value),
  );
  const nextPath = continueDestination(decision, url.searchParams.get("next"));
  const response = NextResponse.redirect(new URL(nextPath, origin));
  const options = workspaceCookieOptions(process.env.NODE_ENV);
  if (decision.destination === "enter" && decision.setCookie) {
    response.cookies.set(WORKSPACE_COOKIE, decision.workspaceId, options);
  }
  if (decision.destination === "empty") {
    response.cookies.set(WORKSPACE_COOKIE, "", { ...options, maxAge: 0 });
  }
  return response;
}
