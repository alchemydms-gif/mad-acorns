import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { AppShell } from "./app-shell";

const workspace = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  name: "Dave",
  spendUsd: 4.2,
  capUsd: 20,
};

test("Handles opens its screen and the other sections stay inert", () => {
  const html = renderToStaticMarkup(
    <AppShell workspace={workspace} workspaceCount={1} isAdmin current="handles" />,
  );
  expect(html).toContain('href="/handles"');
  expect(html).toContain('aria-current="page"');
  expect(html).toContain(">Handles<");
  expect(html).toContain('href="/"');
  expect(html).toContain("disabled");
  expect(html).toContain(">History<");
  expect(html).toContain(">Settings<");
  expect(html).toContain('href="/admin"');
  expect(html).toContain("Dave only");
  expect(html).not.toContain('href="/history"');
  expect(html).not.toContain('href="/settings"');
});

test("Admin is a link only for an app admin", () => {
  const hidden = renderToStaticMarkup(
    <AppShell workspace={workspace} workspaceCount={1} isAdmin={false} current="home" />,
  );
  expect(hidden).not.toContain('href="/admin"');
  expect(hidden).not.toContain("Dave only");
  expect(hidden).not.toContain(">Admin");

  const current = renderToStaticMarkup(
    <AppShell workspace={workspace} workspaceCount={1} isAdmin current="admin" />,
  );
  expect(current).toContain('href="/admin"');
  expect(current).toContain('aria-current="page"');
  expect(current).toContain("Dave only");
});
