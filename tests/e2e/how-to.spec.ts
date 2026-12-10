import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { HOW_TO_TOPICS } from "../../src/lib/how-to";

const artifacts = "/opt/cursor/artifacts";

test.use({ viewport: { width: 390, height: 844 } });

test("a signed-out visit to How-to returns to sign in", async ({ page }) => {
  await page.goto("/how-to");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("a signed-in member can open every how-to topic", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-howto-${stamp}@example.com`;
  const workspace = `Playwright how-to ${stamp}`;
  invite(email, ["--workspace", workspace]);
  raiseCap(workspace);
  await signIn(page, email);

  const nav = page.getByRole("navigation", { name: "Main" });
  const tab = nav.getByRole("link", { name: "How-to" });
  await tab.scrollIntoViewIfNeeded();
  await expect(tab).toBeVisible();
  await expect(nav.getByRole("link", { name: "Admin" })).toHaveCount(0);
  await tab.click();
  await expect(page.getByRole("heading", { level: 1, name: "How-to" })).toBeVisible();
  await expect(tab).toHaveAttribute("aria-current", "page");

  const main = page.getByRole("main");
  const levels = await main.locator("h1, h2, h3, h4, h5, h6").evaluateAll((nodes) =>
    nodes.map((node) => Number(node.tagName.slice(1))),
  );
  expect(levels[0]).toBe(1);
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  for (let index = 1; index < levels.length; index += 1) {
    expect(levels[index]).toBeLessThanOrEqual((levels[index - 1] ?? 1) + 1);
  }

  for (const topic of HOW_TO_TOPICS) {
    await expect(main.getByRole("heading", { level: 2, name: topic.title })).toBeVisible();
    await expect(page.locator(`#${topic.id}`)).toBeAttached();
  }

  const topics = page.getByRole("navigation", { name: "Topics" });
  await topics.getByRole("link", { name: "4. The picture" }).click();
  await expect(page).toHaveURL(/#the-picture$/);
  await expect(page.locator("#the-picture")).toBeInViewport();

  const images = main.locator("img");
  const count = await images.count();
  expect(count).toBe(HOW_TO_TOPICS.reduce((sum, topic) => sum + topic.images.length, 0));
  for (let index = 0; index < count; index += 1) {
    const image = images.nth(index);
    await image.scrollIntoViewIfNeeded();
    const alt = await image.getAttribute("alt");
    expect(alt?.trim().length ?? 0).toBeGreaterThan(12);
    const src = await image.getAttribute("src");
    expect(src).toBeTruthy();
    const response = await page.request.get(src ?? "");
    expect(response.ok()).toBeTruthy();
    await expect.poll(async () => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  }

  const started = page.locator("#getting-started");
  await expect(started).toContainText(
    "Your words and photos are sent to AI services to write captions and make or edit pictures. Only upload photos of people who are OK with that.",
  );
  await started
    .getByText("Your words and photos are sent to AI services to write captions and make or edit pictures.")
    .scrollIntoViewIfNeeded();
  await page.addStyleTag({
    content: "nextjs-portal, [data-nextjs-toast], [data-next-badge-root] { display: none !important; }",
  });
  await page.screenshot({ path: `${artifacts}/how-to-getting-started.png` });
  const practice = page.locator('#the-picture img[src="/how-to/draft.webp"]');
  await practice.scrollIntoViewIfNeeded();
  await expect(practice).toBeVisible();
  await page.screenshot({ path: `${artifacts}/how-to-picture.png` });
});

function invite(email: string, args: string[]) {
  execFileSync(process.execPath, ["scripts/invite.mjs", email, ...args], {
    encoding: "utf8",
    env: process.env,
  });
}

function raiseCap(name: string) {
  const literal = `'${name.replaceAll("'", "''")}'`;
  const sql = `update public.workspaces set monthly_spend_cap_usd = 5 where name = ${literal} returning id`;
  const out = execFileSync("npx", ["supabase", "db", "query", "--output-format", "json", sql], {
    encoding: "utf8",
    env: process.env,
  });
  if (!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(out)) {
    throw new Error("Could not raise the cap.");
  }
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
