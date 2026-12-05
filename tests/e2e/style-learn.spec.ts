import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("learn a style from examples, learn again, and show each error", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-style-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright style ${stamp}`]);
  await signIn(page, email);

  await page.getByRole("link", { name: "Handles" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Handles" })).toBeVisible();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("@acorn.style");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@acorn.style" })).toBeVisible();
  await expect(page.getByText("Nothing yet, and that's fine.")).toBeVisible();
  await expect(page.getByText("One learn reads up to 6 posts and the 2 newest screenshots.")).toBeVisible();
  await page.screenshot({ path: `${artifacts}/style-before.png`, fullPage: true });

  await page.getByRole("button", { name: "Learn from these" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Paste a post or link, or add a screenshot, first." })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/style-no-examples.png`, fullPage: true });

  await page.getByLabel("Examples").fill("Wear gloves. Trust me.\nhttps://instagram.com/p/garden");
  await page.getByRole("button", { name: "Learn from these" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Learned from your examples." })).toBeVisible();
  const summary = page.getByLabel("Learned style");
  await expect(summary).toHaveValue(/Short and jokey, a little self-deprecating/);
  await expect(summary).toHaveValue(/trust me/);
  await expect(summary).toHaveValue(/long lectures/);
  await page.screenshot({ path: `${artifacts}/style-after.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${artifacts}/style-after-mobile.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.getByLabel("Add screenshots").setInputFiles({
    name: "garden.png",
    mimeType: "image/png",
    buffer: png,
  });
  const shot = page.getByRole("img", { name: "Screenshot 1 for @acorn.style" });
  await expect(shot).toBeVisible();
  await expect(shot).toHaveAttribute("src", /\/object\/sign\/handle-example-screenshots\//);
  await expect(shot).not.toHaveAttribute("src", /\/object\/public\//);
  await expect(page.getByText("These examples changed since MadAcorns last learned this style.")).toBeVisible();

  await page.getByLabel("Examples").fill("SECOND batch of peppers");
  await expect(page.getByText("Learn again to update the summary.")).toBeVisible();
  await page.screenshot({ path: `${artifacts}/style-examples-changed.png`, fullPage: true });
  await page.getByRole("button", { name: "Learn from these" }).click();
  await expect(page.getByLabel("Learned style")).toHaveValue(/Chattier, one thought per post/);
  await expect(page.getByLabel("Learned style")).not.toHaveValue(/Short and jokey/);
  await expect(page.getByText("These examples changed since MadAcorns last learned this style.")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Learned from your examples." })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/style-rerun.png`, fullPage: true });

  await page.reload();
  await expect(page.getByLabel("Learned style")).toHaveValue(/Chattier, one thought per post/);

  await setFixture(page, "cap");
  await expect(async () => {
    await page.getByRole("button", { name: "Learn from these" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "That's too much for one style pass." })).toBeVisible({
      timeout: 2_000,
    });
  }).toPass();
  await expect(page.getByLabel("Learned style")).toHaveValue(/Chattier, one thought per post/);
  await page.screenshot({ path: `${artifacts}/style-ceiling.png`, fullPage: true });

  await setFixture(page, "moderation");
  await page.getByRole("button", { name: "Learn from these" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The model declined these examples." })).toBeVisible();
  await expect(page.getByText("anthropic")).toHaveCount(0);
  await expect(page.getByLabel("Learned style")).toHaveValue(/Chattier, one thought per post/);

  await setFixture(page, "provider");
  await page.getByRole("button", { name: "Learn from these" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The style didn't come back." })).toBeVisible();
  await expect(page.getByLabel("Learned style")).toHaveValue(/Chattier, one thought per post/);

  await setFixture(page, "bad");
  await page.getByRole("button", { name: "Learn from these" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The model didn't return a style summary." })).toBeVisible();
  await expect(page.getByLabel("Learned style")).toHaveValue(/Chattier, one thought per post/);
});

async function setFixture(page: Page, value: string) {
  const urls = ["http://localhost:3000", "http://127.0.0.1:3000"];
  await page.context().addCookies(urls.map((url) => ({ name: "mad_acorns_style_fixture", value, url })));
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
