import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { SignInCard } from "./sign-in-card";

function screen(email: string) {
  return renderToStaticMarkup(
    <SignInCard status="sent" email={email} action="/sign-in" />,
  );
}

test("an invited address and a stranger see the same check-your-email screen", () => {
  const stranger = "stranger@example.com";
  const invited = "sister@example.com";
  const strangerHtml = screen(stranger);
  const invitedHtml = screen(invited);

  expect(strangerHtml.replaceAll(stranger, "EMAIL")).toBe(invitedHtml.replaceAll(invited, "EMAIL"));
  expect(strangerHtml).toContain("Check your email");
  expect(strangerHtml).toContain("<strong>stranger@example.com</strong>");
  expect(strangerHtml).toContain("is on the invite list, a sign-in link is on its way. It works once and expires in an hour.");
  expect(strangerHtml).not.toContain("isn't on the invite list");
  expect(strangerHtml).not.toContain("type=\"password\"");
  expect(strangerHtml).not.toContain("sign-up");
  expect(strangerHtml).not.toContain("Open the link");
  expect(strangerHtml).toContain("Use a different email");
});

test("the sign-in form has no password and no sign-up link", () => {
  const html = renderToStaticMarkup(<SignInCard status={null} email={null} action="/sign-in" />);
  expect(html).toContain("Sign in");
  expect(html).toContain("We&#x27;ll email you a link. No password needed.");
  expect(html).toContain("Email me a sign-in link");
  expect(html).toContain("MadAcorns is invite-only. Ask Dave if you need access.");
  expect(html).toContain('alt="MadAcorns"');
  expect(html).toContain("madacorns-logo.webp");
  expect(html).not.toContain("type=\"password\"");
  expect(html).not.toContain("sign-up");
  expect(html).not.toContain("Create an account");
});
