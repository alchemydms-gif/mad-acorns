import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";

test.use({ video: "on" });

test("history opens an older post in the draft screen and redo stays on that post", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-reopen-${stamp}@example.com`;
  const workspace = `Playwright reopen ${stamp}`;
  invite(email, ["--workspace", workspace]);
  raiseCap(workspace);

  await signIn(page, email);
  await page.getByRole("link", { name: "Handles" }).click();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("@dave.grows");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@dave.grows" })).toBeVisible();

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await makeOnePost(page);
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  const firstLink = page.getByRole("link", { name: "Open in draft" });
  await expect(firstLink).toHaveCount(1);
  const href = await firstLink.getAttribute("href");
  expect(href).toMatch(/^\/draft\/[0-9a-f-]{36}$/i);
  const olderId = href?.slice("/draft/".length) ?? "";

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await makeOnePost(page);
  const openBefore = openInputId(workspace);

  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("link", { name: "Open in draft" })).toHaveCount(2);
  await page.locator(`a[href="/draft/${olderId}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/draft/${olderId}$`));
  const reopened = page.locator("main:visible");
  await expect(reopened.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(reopened.getByText("This is a saved post.")).toBeVisible();
  await expect(reopened.locator("#cap")).toHaveValue("Wear gloves when you bottle the hot sauce.");
  await expect(reopened.getByRole("button", { name: "Finish the post" })).toHaveCount(0);

  await reopened.getByText("Prompt sent for the picture").click();
  await expect(reopened.getByText("A glass jar of red sauce on a wooden table, window light")).toBeVisible();
  await reopened.getByText("Prompt sent for the caption").click();
  await expect(reopened.getByText("Follow this brief:")).toBeVisible();
  await page.screenshot({ path: `${artifacts}/reopen-draft.png`, fullPage: true });

  await setPostFixture(page, "ok");
  await reopened.getByRole("button", { name: "Redo image · up to $0.152" }).click();
  await expect(page).toHaveURL(new RegExp(`/draft/${olderId}$`));
  const after = page.locator("main:visible");
  await expect(after.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(after.locator("#cap")).toHaveValue("Wear gloves when you bottle the hot sauce.");
  await expect(after.getByRole("alert")).toHaveCount(0);
  await after.getByText("Prompt sent for the picture").click();
  await expect(after.locator("pre", { hasText: "stone ledge" }).first()).toBeVisible();
  await expect(after.getByText("Aspect ratio: 4:5")).toHaveCount(1);
  await expect(after.locator("#alt")).toHaveValue("A glass jar of red sauce on a stone ledge.");
  await page.screenshot({ path: `${artifacts}/reopen-draft-redo.png`, fullPage: true });

  const proof = dbQuery(
    `select 'old=' || (select count(*) from public.post_draft_pictures where post_draft_id = '${olderId}')::text` +
      ` || ' open=' || (select count(*) from public.post_draft_pictures p join public.post_drafts d on d.id = p.post_draft_id join public.post_inputs i on i.id = d.post_input_id where i.status = 'open' and d.workspace_id = (select id from public.workspaces where name = '${workspace.replaceAll("'", "''")}'))::text` +
      ` || ' same=' || case when (select i.id from public.post_inputs i join public.workspaces w on w.id = i.workspace_id where w.name = '${workspace.replaceAll("'", "''")}' and i.status = 'open') = '${openBefore}' then 'yes' else 'no' end` +
      ` || ' parked=' || (select i.status from public.post_inputs i join public.post_drafts d on d.post_input_id = i.id where d.id = '${olderId}') as proof`,
  );
  expect(proof).toContain("old=1");
  expect(proof).toContain("open=0");
  expect(proof).toContain("same=yes");
  expect(proof).toContain("parked=draft");

  await page.goto("/draft");
  await expect(page).toHaveURL(/\/draft$/);
  const latest = page.locator("main:visible");
  await expect(latest.getByText("This is a saved post.")).toHaveCount(0);
  await expect(latest.locator("#cap")).toHaveValue("Wear gloves when you bottle the hot sauce.");

  const video = page.video();
  await page.close();
  if (video) await video.saveAs(`${artifacts}/reopen-draft.webm`);
});

async function makeOnePost(page: Page) {
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await page.getByRole("button", { name: "Use this" }).first().click();
  await page.getByRole("button", { name: "@dave.grows" }).click();
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();
  await setPostFixture(page, "ok");
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
}

function raiseCap(name: string) {
  const literal = `'${name.replaceAll("'", "''")}'`;
  const sql = `update public.workspaces set monthly_spend_cap_usd = 5 where name = ${literal} returning id`;
  const out = dbQuery(sql);
  const ids = out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
  if (ids.length < 1) throw new Error("Could not raise the cap.");
}

function openInputId(name: string) {
  const literal = `'${name.replaceAll("'", "''")}'`;
  const out = dbQuery(
    `select i.id::text as open_id from public.post_inputs i join public.workspaces w on w.id = i.workspace_id where w.name = ${literal} and i.status = 'open'`,
  );
  const ids = out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
  if (ids.length !== 1) throw new Error(`Expected one open post, saw ${ids.length}. ${out}`);
  return ids[0];
}

function dbQuery(sql: string) {
  return execFileSync("npx", ["supabase", "db", "query", "--output-format", "json", sql], {
    encoding: "utf8",
    env: process.env,
  });
}

async function setPostFixture(page: Page, value: string) {
  const urls = ["http://localhost:3000", "http://127.0.0.1:3000"];
  await page.context().addCookies(urls.map((url) => ({ name: "mad_acorns_post_fixture", value, url })));
}

function invite(email: string, args: string[]) {
  execFileSync(process.execPath, ["scripts/invite.mjs", email, ...args], {
    encoding: "utf8",
    env: process.env,
  });
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  const requestedAt = Date.now();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await magicLink(email, requestedAt));
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
}

async function magicLink(email: string, requestedAt: number) {
  const inbox = process.env.MAILPIT_URL;
  if (!inbox) throw new Error("Set MAILPIT_URL from `npx supabase status --env`.");
  const deadline = Date.now() + 20_000;
  let last = "";
  while (Date.now() < deadline) {
    const response = await fetch(`${inbox}/api/v1/messages`);
    if (response.ok) {
      const payload = (await response.json()) as {
        messages?: { ID: string; Created: string; To?: { Address: string }[] }[];
      };
      const messages = payload.messages ?? [];
      const mine = messages
        .filter(
          (message) =>
            Date.parse(message.Created) >= requestedAt - 5_000 &&
            message.To?.some((to) => to.Address.toLowerCase() === email),
        )
        .sort((a, b) => Date.parse(b.Created) - Date.parse(a.Created))[0];
      if (mine) {
        const detail = await fetch(`${inbox}/api/v1/message/${mine.ID}`);
        const body = (await detail.json()) as { Text?: string; HTML?: string };
        const found = (body.Text || body.HTML || "").match(/https?:\/\/[^\s"'<>]+/);
        if (found) return found[0].replace(/&amp;/g, "&");
      }
      last = `inbox ${messages.length}`;
    } else {
      last = `${response.status}`;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`No magic link for ${email} (${last}).`);
}
