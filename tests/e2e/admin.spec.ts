import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("a signed-out visit to Admin returns to sign in", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("a family member cannot see Admin, open it, or call the route", async ({ page }) => {
  test.setTimeout(90_000);
  const stamp = Date.now();
  const email = `playwright-member-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright member ${stamp}`]);
  await signIn(page, email);

  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Admin/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Admin/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Try a generation" })).toHaveCount(0);

  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Not allowed" })).toBeVisible();
  await expect(page.getByText("This page is only for the app admin.")).toBeVisible();
  await expect(page.getByText("Make the post picture tier")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Try a generation" })).toHaveCount(0);

  const refused = await page.evaluate(async () => {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        assetType: "image",
        qualityTier: "standard",
        prompt: "a red maple leaf",
      }),
    });
    const payload = (await response.json()) as { ok?: boolean; error?: string };
    return { status: response.status, ok: payload.ok, error: payload.error };
  });
  expect(refused).toEqual({
    status: 403,
    ok: false,
    error: "Only the app admin can try a generation.",
  });
});

test("the app admin can open Try a generation and see a mocked result", async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const email = `playwright-admin-${stamp}@example.com`;
  const workspace = `Playwright admin ${stamp}`;
  bootstrapAdmin(email, workspace);
  await signIn(page, email);

  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Try a generation" })).toHaveCount(0);
  const adminLink = page.getByRole("link", { name: /^Admin/ });
  await expect(adminLink).toBeVisible();
  await expect(adminLink).toContainText("Dave only");

  await page.context().clearCookies({ name: "mad_acorns_workspace" });
  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1, name: "Admin" })).toBeVisible();
  await expect(page.getByText("Only you see this.")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Admin/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Try a generation" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Make the post picture tier" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Best" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Standard" })).toHaveAttribute("aria-pressed", "false");

  await page.route("**/api/generate", async (route) => {
    const body = route.request().postDataJSON() as {
      assetType?: string;
      qualityTier?: string;
      prompt?: string;
    };
    expect(body).toMatchObject({
      assetType: "image",
      qualityTier: "standard",
      prompt: "a red maple leaf",
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        reply: "Image ready.",
        modelId: "openai/gpt-image-2.6-sunburst",
        costUsd: 0.0412,
        inputTokens: 12,
        outputTokens: 34,
        imageCount: 1,
        images: [`data:image/png;base64,${png.toString("base64")}`],
        fallbackNote:
          "Made by openai/gpt-image-2.6-sunburst because microsoft/mai-image-2.7 declined this prompt.",
      }),
    });
  });

  await page.getByLabel("Asset type").selectOption("image");
  await page.getByLabel("Quality tier").selectOption("standard");
  await page.getByLabel("Ask a model").fill("a red maple leaf");
  await page.getByRole("button", { name: "Send" }).click();

  const picture = page.getByRole("img", { name: "Generated image" });
  await expect(picture).toBeVisible();
  await expect(picture).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(
    page.getByText(
      "Made by openai/gpt-image-2.6-sunburst because microsoft/mai-image-2.7 declined this prompt.",
    ),
  ).toBeVisible();
  await expect(page.getByText("openai/gpt-image-2.6-sunburst · $0.041200 · 12 in / 34 out · 1 image")).toBeVisible();

  await page.unroute("**/api/generate");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "This workspace's monthly cap is $0, so generation is turned off." }),
  ).toBeVisible();
  await expect(picture).toHaveCount(0);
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
