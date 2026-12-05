import { NextRequest } from "next/server";
import { expect, test } from "vitest";
import { proxy } from "./proxy";

test("a signed-out visit to Admin goes to sign in", () => {
  const response = proxy(new NextRequest("http://localhost:3000/admin"));
  expect(response.headers.get("location")).toBe("http://localhost:3000/sign-in");
});

test("a signed-in visit to Admin is left for the page to allow or refuse", () => {
  const request = new NextRequest("http://localhost:3000/admin", {
    headers: { cookie: "sb-example-auth-token=session" },
  });
  const response = proxy(request);
  expect(response.headers.get("location")).toBeNull();
});
