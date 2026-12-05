import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";

test("a signed-out visit to ideas returns to sign in", async ({ page }) => {
  await page.goto("/ideas");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("idea buttons pitch five ideas and Use this opens shaping", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-ideas-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright ideas ${stamp}`]);
  await signIn(page, email);

  await expect(page.getByRole("button", { name: "Show me ideas" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "I've got nothing, inspire me" })).toBeEnabled();
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();

  await expect(page.getByRole("heading", { name: "A few ideas to get you going" })).toBeVisible();
  await expect(page.getByText("Based on the season, upcoming dates and your past posts.")).toBeVisible();
  await expect(page.getByRole("button", { name: "New post", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("article")).toHaveCount(5);
  await expect(page.getByText("This year everyone's getting hot sauce.")).toBeVisible();
  await expect(page.getByText("From the season").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Use this" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Remix" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "More like this" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Show different ideas" })).toBeVisible();
  await expect(page.getByLabel("Steer the ideas")).toBeVisible();

  await page.screenshot({ path: `${artifacts}/ideas-results.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${artifacts}/ideas-results-mobile.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByRole("button", { name: "Use this" }).first().click();
  await expect(page.getByRole("heading", { name: "Which accounts is this for?" })).toBeVisible();
  await page.getByRole("button", { name: "Change" }).click();
  await expect(page.getByRole("heading", { name: "A few ideas to get you going" })).toBeVisible();

  const first = page.getByRole("article").first();
  await first.getByRole("button", { name: "Remix", exact: true }).click();
  await first.getByRole("button", { name: "Remix", exact: true }).last().click();
  await expect(page.getByText("Say what you would change first.")).toBeVisible();
  await page.getByLabel("What would you change?").fill("make it about my dad's recipe");
  await first.getByRole("button", { name: "Remix", exact: true }).last().click();
  await expect(page.getByText("Remixed:")).toBeVisible();
  await expect(page.getByText("Remade: make it about my dad's recipe")).toBeVisible();

  await page.getByRole("button", { name: "More like this" }).first().click();
  await expect(page.getByRole("heading", { name: "Ideas from what you shared" })).toBeVisible();
  await expect(page.getByText("More like the first")).toBeVisible();

  await page.getByLabel("Steer the ideas").fill("funnier, no recipes");
  await page.getByRole("button", { name: "Show different ideas" }).click();
  await expect(page.getByText("A different batch")).toBeVisible();
  await expect(page.getByText("More like the first")).toHaveCount(0);

  await page.getByRole("link", { name: "Change what I shared" }).click();
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
});

test("save for later, unsave, and clear saved ideas", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-ideas-save-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright save ideas ${stamp}`]);
  await signIn(page, email);

  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await expect(page.getByRole("heading", { name: "A few ideas to get you going" })).toBeVisible();
  const card = page.getByRole("article").filter({ hasText: "This year everyone's getting hot sauce." });
  await expect(card.getByRole("button", { name: "Save for later" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Clear saved ideas" })).toHaveCount(0);

  await card.getByRole("button", { name: "Save for later" }).click();
  await expect(card.getByRole("button", { name: "Unsave" })).toBeVisible();
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Clear saved ideas" })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/ideas-save-for-later.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(card.getByRole("button", { name: "Unsave" })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/ideas-save-for-later-mobile.png`, fullPage: true });
  await card.getByRole("button", { name: "Unsave" }).click();
  await expect(card.getByRole("button", { name: "Save for later" })).toBeVisible();
  await expect(card.getByText("Saved", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Clear saved ideas" })).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 800 });
  await card.getByRole("button", { name: "Save for later" }).click();
  await expect(card.getByRole("button", { name: "Unsave" })).toBeVisible();
  await page.getByRole("button", { name: "Clear saved ideas" }).click();
  await expect(page.getByText("Clear every idea you saved for later?")).toBeVisible();
  await page.screenshot({ path: `${artifacts}/ideas-clear-saved-confirm.png`, fullPage: true });
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(card.getByRole("button", { name: "Unsave" })).toBeVisible();

  await page.getByRole("button", { name: "Clear saved ideas" }).click();
  await page.getByRole("button", { name: "Clear them" }).click();
  await expect(card.getByRole("button", { name: "Save for later" })).toBeVisible();
  await expect(card.getByText("Saved", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Clear saved ideas" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "A few ideas to get you going" })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/ideas-saved-cleared.png`, fullPage: true });
});

test("shared ideas count the note, photos, and links, and say when a page cannot be read", async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const email = `playwright-ideas-shared-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright shared ${stamp}`]);
  await signIn(page, email);

  await page.getByLabel("What's on your mind").fill("Finally used the last of the garden peppers.");
  await page.getByLabel("What's on your mind").blur();
  await expect(page.getByRole("status").filter({ hasText: /^Saved\.$/ })).toBeVisible();
  await page.getByLabel("Paste a link").fill("https://www.instagram.com/p/abc");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(page.getByText("This site usually can't be read automatically.")).toBeVisible();
  await page.getByLabel("Paste a link").fill("seriouseats.com/hot-sauce-guide");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Link added." })).toBeVisible();
  await page.getByRole("button", { name: "Show me ideas" }).click();

  await expect(page.getByRole("heading", { name: "Ideas from what you shared" })).toBeVisible();
  await expect(page.getByText("Based on your note, 0 images and 2 links.")).toBeVisible();
  await expect(page.getByText("Left unread: www.instagram.com/p/abc.")).toBeVisible();
  await expect(page.getByText("Couldn't read seriouseats.com/hot-sauce-guide.")).toHaveCount(0);
  await expect(page.getByText("12 peppers, 1 blender, 0 regrets.")).toBeVisible();

  await setFixture(page, "unread");
  await page.getByRole("button", { name: "Show different ideas" }).click();
  await expect(page.getByText("Couldn't read seriouseats.com/hot-sauce-guide. The link is still saved.")).toBeVisible();
  await expect(page.getByText("A different batch")).toBeVisible();
});

test("the monthly cap, a refusal, and a provider error each get a plain message", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-ideas-errors-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright idea errors ${stamp}`]);
  await signIn(page, email);

  await setFixture(page, "cap");
  await page.getByRole("button", { name: "Show me ideas" }).click();
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "This would go over the monthly budget." })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/ideas-cap.png`, fullPage: true });

  await setFixture(page, "moderation");
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The model declined this." })).toBeVisible();
  await expect(page.getByText("Azure")).toHaveCount(0);

  await setFixture(page, "provider");
  await page.getByRole("button", { name: "Show me ideas" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Ideas didn't come back." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
});

async function setFixture(page: Page, value: string) {
  const urls = ["http://localhost:3000", "http://127.0.0.1:3000"];
  await page.context().addCookies(urls.map((url) => ({ name: "mad_acorns_ideas_fixture", value, url })));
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
