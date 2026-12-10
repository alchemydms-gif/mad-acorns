import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const signedIn = request.cookies.getAll().some((cookie) => cookie.name.includes("auth-token"));
  const path = request.nextUrl.pathname;
  const needsAuth =
    path === "/" ||
    path === "/handles" ||
    path.startsWith("/handles/") ||
    path === "/history" ||
    path.startsWith("/history/") ||
    path === "/how-to" ||
    path.startsWith("/how-to/") ||
    path === "/draft" ||
    path.startsWith("/draft/") ||
    path === "/ideas" ||
    path.startsWith("/ideas/") ||
    path === "/shape" ||
    path.startsWith("/shape/") ||
    path === "/admin" ||
    path.startsWith("/admin/") ||
    path === "/workspaces" ||
    path.startsWith("/workspaces/");
  if (!signedIn && needsAuth) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/sign-in", "/workspaces", "/workspaces/:path*", "/handles", "/handles/:path*", "/history", "/history/:path*", "/how-to", "/how-to/:path*", "/draft", "/draft/:path*", "/ideas", "/ideas/:path*", "/shape", "/shape/:path*", "/admin", "/admin/:path*"],
};
