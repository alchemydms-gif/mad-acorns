import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test.use({ video: "on" });

test("a signed-out visit to shaping returns to sign in", async ({ page }) => {
  await page.goto("/shape");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("use this walks the five screens and saves a brief", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-shape-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright shape ${stamp}`]);
  await signIn(page, email);

  await page.getByRole("link", { name: "Handles" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Handles" })).toBeVisible();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("@dave.grows");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@dave.grows" })).toBeVisible();
  await page.getByRole("button", { name: "Funny" }).click();
  const profile = page.getByRole("form", { name: "Handle profile" });
  await profile.getByRole("button", { name: "Save" }).click();
  await expect(profile.getByRole("status")).toHaveText("Saved.");

  await page.getByRole("link", { name: "New post" }).click();
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await expect(page.getByRole("heading", { name: "A few ideas to get you going" })).toBeVisible();
  await page.getByRole("button", { name: "Use this" }).first().click();

  await expect(page.getByRole("heading", { name: "Which accounts is this for?" })).toBeVisible();
  await expect(page.getByText("Shape the post · 1 of 5")).toBeVisible();
  await expect(page.getByRole("link", { name: "New post" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "@dave.grows" }).click();
  await page.screenshot({ path: `${artifacts}/shape-handles.png`, fullPage: true });
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "What tone?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Funny" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Funny" })).toContainText("Default");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "What kind of post?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Short video" })).toBeDisabled();
  await page.getByRole("button", { name: "Suggest for me" }).click();
  await expect(page.getByText("Suggested from your idea and past posts.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Single image" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Single image" })).toContainText("Suggested");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "What should it look like?" })).toBeVisible();
  await page.getByRole("button", { name: "Suggest for me" }).click();
  await expect(page.getByRole("button", { name: "Phone-camera style" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Anything else?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Suggest for me" })).toHaveCount(0);
  await expect(page.getByText("Each version costs about $0.05")).toBeVisible();
  await page.getByRole("button", { name: "Just for fun" }).click();
  await page.getByLabel("The one thing people should take away").fill("Wear gloves.");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByLabel("Use your own photo").setInputFiles({ name: "kitchen.png", mimeType: "image/png", buffer: png });
  await expect(page.getByText("Using kitchen.png")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${artifacts}/shape-details-mobile.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "See the brief" }).click();

  await expect(page.getByRole("heading", { name: "Brief saved" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Anything else?" })).toHaveCount(0);
  await expect(page.getByText("Checking the brief comes in the next update. This brief stays saved.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check the brief" })).toBeDisabled();
  await expect(page.locator("dd", { hasText: "This year everyone's getting hot sauce." })).toBeVisible();
  await expect(page.getByText("Funny", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Single image")).toBeVisible();
  await expect(page.getByText("Phone-camera style")).toBeVisible();
  await expect(page.getByText("Just for fun")).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: /^Wear gloves\.$/ })).toBeVisible();
  await expect(page.getByText("Habaneros from the garden.")).toBeVisible();
  await expect(page.getByText("Ask a question")).toBeVisible();
  await expect(page.getByText("this weekend")).toBeVisible();
  await expect(page.getByText("kitchen.png")).toBeVisible();
  await expect(page.getByText("2 versions")).toBeVisible();
  await expect(page.getByText("Nothing learned yet. Uses a plain, friendly style.")).toBeVisible();
  await expect(page.getByText("Carousel")).toHaveCount(0);
  await expect(page.getByText("Calm")).toHaveCount(0);
  await page.screenshot({ path: `${artifacts}/shape-brief-saved.png`, fullPage: true });

  await page.getByRole("button", { name: "Back to the questions" }).click();
  await expect(page.getByRole("heading", { name: "Anything else?" })).toBeVisible();
  await expect(page.getByLabel("The one thing people should take away")).toHaveValue("Wear gloves.");

  const video = page.video();
  await page.close();
  if (video) await video.saveAs(`${artifacts}/shape-the-post.webm`);
});

test("the cap, a refusal, a provider error, and a bad reply each get a plain message", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-shape-errors-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright shape errors ${stamp}`]);
  await signIn(page, email);
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await page.getByRole("button", { name: "Use this" }).first().click();
  await expect(page.getByRole("heading", { name: "Which accounts is this for?" })).toBeVisible();

  await setFixture(page, "cap");
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This would go over the monthly budget." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Which accounts is this for?" })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/shape-cap.png`, fullPage: true });

  await setFixture(page, "moderation");
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The model declined this." })).toBeVisible();
  await expect(page.getByText("Azure")).toHaveCount(0);
  await expect(page.getByText("claude")).toHaveCount(0);

  await setFixture(page, "provider");
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The brief didn't come back." })).toBeVisible();
  await expect(page.getByText("OpenRouter")).toHaveCount(0);

  await setFixture(page, "bad");
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The model didn't return a brief we could use." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Brief saved" })).toHaveCount(0);
  await expect(page.getByText("nope")).toHaveCount(0);
});

async function setFixture(page: Page, value: string) {
  const urls = ["http://localhost:3000", "http://127.0.0.1:3000"];
  await page.context().addCookies(urls.map((url) => ({ name: "mad_acorns_shape_fixture", value, url })));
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
