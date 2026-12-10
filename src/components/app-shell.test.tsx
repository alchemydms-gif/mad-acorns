import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { AppShell } from "./app-shell";

const workspace = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "Dave",
  spendUsd: 4.2,
  capUsd: 20,
};

test("Handles and History open their screens and Settings stays inert", () => {
  const html = renderToStaticMarkup(
    <AppShell workspace={workspace} workspaceCount={1} isAdmin current="handles" />,
  );
  expect(html).toContain('href="/handles"');
  expect(html).toContain('aria-current="page"');
  expect(html).toContain(">Handles<");
  expect(html).toContain('href="/"');
  expect(html).toContain('alt="MadAcorns"');
  expect(html).toContain("madacorns-header.webp");
  expect(html).toContain('name="workspaceId"');
  expect(html).toContain(`value="${workspace.id}"`);
  expect(html).toContain(">New post<");
  expect(html).not.toMatch(/<button[^>]*aria-current="page"[^>]*>\s*New post\s*<\/button>/);
  expect(html).toContain('href="/admin"');
  expect(html).toContain("disabled");
  expect(html).toContain('href="/history"');
  expect(html).toContain(">History<");
  expect(html).toContain('href="/how-to"');
  expect(html).toContain(">How-to<");
  expect(html).toContain(">Settings<");
  expect(html).toContain("Dave only");
  expect(html).not.toContain('href="/settings"');

  const history = renderToStaticMarkup(
    <AppShell workspace={workspace} workspaceCount={1} isAdmin={false} current="history" />,
  );
  expect(history).toContain('href="/history"');
  expect(history).toMatch(/<a[^>]*aria-current="page"[^>]*>\s*History\s*<\/a>/);
  expect(history).not.toMatch(/<button[^>]*aria-current="page"[^>]*>\s*New post\s*<\/button>/);
});

test("Admin opens its page for the app admin and is missing for everyone else", () => {
  const admin = renderToStaticMarkup(
    <AppShell workspace={workspace} workspaceCount={1} isAdmin current="admin" />,
  );
  expect(admin).toContain('href="/admin"');
  expect(admin).toContain('href="/settings/test-edits"');
  expect(admin).toContain(">Test edits<");
  expect(admin).toContain('aria-current="page"');
  expect(admin).toContain("Dave only");

  const member = renderToStaticMarkup(
    <AppShell workspace={workspace} workspaceCount={1} isAdmin={false} current="home" />,
  );
  expect(member).not.toContain('href="/admin"');
  expect(member).not.toContain("/settings/test-edits");
  expect(member).not.toContain(">Test edits<");
  expect(member).not.toContain("Dave only");
  expect(member).not.toContain(">Admin");
  expect(member).toContain('href="/how-to"');
  expect(member).toMatch(/<button[^>]*aria-current="page"[^>]*>\s*New post\s*<\/button>/);

  const guide = renderToStaticMarkup(
    <AppShell workspace={workspace} workspaceCount={1} isAdmin={false} current="how-to" />,
  );
  expect(guide).toMatch(/<a[^>]*aria-current="page"[^>]*>\s*How-to\s*<\/a>/);
});
