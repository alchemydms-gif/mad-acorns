import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const signedIn = request.cookies.getAll().some((cookie) => cookie.name.includes("auth-token"));
  if (!signedIn && request.nextUrl.pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/sign-in"],
};
