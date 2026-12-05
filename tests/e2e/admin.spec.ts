import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

test("a signed-out visit to Admin returns to sign in", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Try a generation" })).toHaveCount(0);
});

test("a non-admin cannot see Admin, open the page, or call the route", async ({ page }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const email = `playwright-member-${stamp}@example.com`;
  const workspaceId = invite(email, ["--workspace", `Playwright member ${stamp}`]);

  await signIn(page, email);
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Admin/ })).toHaveCount(0);
  await expect(page.getByText("Dave only")).toHaveCount(0);

  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await expect(page.getByText("This page isn't available.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Try a generation" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Admin/ })).toHaveCount(0);

  const refused = await page.request.post("/api/generate", {
    data: {
      workspaceId,
      assetType: "image",
      qualityTier: "standard",
      prompt: "a red maple leaf",
    },
  });
  expect(refused.status()).toBe(403);
  expect(await refused.json()).toEqual({ ok: false, error: "Not allowed." });
});

test("an app admin can open Try a generation and see a mocked image result", async ({ page }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const email = `playwright-admin-${stamp}@example.com`;
  bootstrap(email, `Playwright admin ${stamp}`);

  await signIn(page, email);
  await expect(page.getByRole("link", { name: /^Admin/ })).toBeVisible();
  await expect(page.getByText("Dave only")).toBeVisible();

  await page.getByRole("link", { name: /^Admin/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Admin" })).toBeVisible();
  await expect(page.getByText("Only you see this.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Try a generation" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Admin/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "History" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Settings" })).toBeDisabled();

  let sent: { assetType?: string; qualityTier?: string; prompt?: string } = {};
  await page.route("**/api/generate", async (route) => {
    sent = route.request().postDataJSON() as typeof sent;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        reply: "Image ready.",
        modelId: "openai/gpt-image-2.6-sunburst",
        costUsd: 0.0412,
        inputTokens: 12,
        outputTokens: 4,
        imageCount: 1,
        images: [png],
        fallbackNote:
          "Made by openai/gpt-image-2.6-sunburst because microsoft/mai-image-2.7 declined this prompt.",
      }),
    });
  });

  await page.getByLabel("Asset type").selectOption("image");
  await page.getByLabel("Quality tier").selectOption("standard");
  await page.getByLabel("Ask a model").fill("a red maple leaf");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByRole("img", { name: "Generated image" })).toBeVisible();
  await expect(
    page.getByText(
      "Made by openai/gpt-image-2.6-sunburst because microsoft/mai-image-2.7 declined this prompt.",
    ),
  ).toBeVisible();
  await expect(page.getByText("openai/gpt-image-2.6-sunburst · $0.041200 · 12 in / 4 out · 1 image")).toBeVisible();
  expect(sent).toMatchObject({
    assetType: "image",
    qualityTier: "standard",
    prompt: "a red maple leaf",
  });
});

function invite(email: string, args: string[]) {
  const output = execFileSync(process.execPath, ["scripts/invite.mjs", email, ...args], {
    encoding: "utf8",
    env: process.env,
  });
  const found = output.match(/Workspace ([0-9a-f-]{36})/i);
  if (!found?.[1]) throw new Error(output);
  return found[1];
}

function bootstrap(email: string, workspaceName: string) {
  const output = execFileSync(process.execPath, ["scripts/bootstrap-admin.mjs", email, workspaceName], {
    encoding: "utf8",
    env: process.env,
  });
  if (!output.includes(email)) throw new Error(output);
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  const requestedAt = Date.now();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await magicLink(email, requestedAt));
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
        if (found?.[0]) return found[0].replace(/&amp;/g, "&");
      }
      last = `inbox ${messages.length}`;
    } else {
      last = `${response.status}`;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`No magic link for ${email} (${last}).`);
}
