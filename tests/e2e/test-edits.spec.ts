import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("a signed-out visit to test picture editing returns to sign in", async ({ page }) => {
  await page.goto("/settings/test-edits");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("a family member cannot open test picture editing", async ({ page }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const email = `playwright-edit-member-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright edit member ${stamp}`]);
  await signIn(page, email);

  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Test edits" })).toHaveCount(0);
  try {
    await page.goto("/settings/test-edits");
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!message.includes("ERR_ABORTED")) throw error;
    await page.goto("/settings/test-edits");
  }
  await expect(page.getByRole("heading", { name: "Not allowed" })).toBeVisible();
  await expect(page.getByText("This page is only for the app admin.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Test picture editing" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Run the two edits" })).toHaveCount(0);
});

test("the app admin sees the two editors side by side", async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const email = `playwright-edit-admin-${stamp}@example.com`;
  bootstrapAdmin(email, `Playwright edit admin ${stamp}`);
  await signIn(page, email);

  await page.getByRole("link", { name: "Test edits" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Test picture editing" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Test edits" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText(/Both editors, up to/)).toBeVisible();
  await expect(page.getByText("MAI is not an editor.")).toBeVisible();
  await expect(page.getByText("No pictures in History yet. Upload one above.")).toBeVisible();

  await page.getByLabel("Upload a picture").setInputFiles({
    name: "jar.png",
    mimeType: "image/png",
    buffer: png,
  });
  await page.getByLabel("Note").fill("make the jar blue");
  await page.getByRole("button", { name: "Run the two edits" }).click();

  const results = page.getByRole("region", { name: "Edit results" });
  await expect(results).toBeVisible();
  await expect(results.getByRole("img", { name: "Original picture" })).toBeVisible();
  for (const name of ["FLUX 3.1 Image", "GPT Image 2.6 Sunburst"]) {
    const picture = results.getByRole("img", { name: `Edit by ${name}` });
    await expect(picture).toBeVisible();
    await expect(picture).toHaveAttribute("src", /^data:image\/png;base64,/);
    await expect(results.getByText(name)).toBeVisible();
  }
  await expect(results.getByText("MAI-Image 2.7")).toHaveCount(0);
  await expect(results.getByText("$0.0412")).toBeVisible();
  await expect(results.getByText("$0.0075")).toBeVisible();
  await expect(results.getByText("$0.0349")).toHaveCount(0);
  await expect(results.getByText("2.4 seconds")).toBeVisible();
  await expect(results.getByText("Same model. No switch.")).toHaveCount(0);
  await expect(page.getByText("They are not posted, and they are not added to History.")).toBeVisible();

  mkdirSync("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/test-edits.png", fullPage: true });
});

function invite(email: string, args: string[]) {
  execFileSync(process.execPath, ["scripts/invite.mjs", email, ...args], {
    encoding: "utf8",
    env: process.env,
  });
}

function bootstrapAdmin(email: string, workspace: string) {
  execFileSync(process.execPath, ["scripts/bootstrap-admin.mjs", email, workspace], {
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
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`No sign-in email for ${email} (${last}).`);
}
