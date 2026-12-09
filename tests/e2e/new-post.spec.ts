import { randomFillSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import sharp from "sharp";

test.use({ video: "on" });

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("a signed-out visit to New post returns to sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("fill, validate, and save what's on your mind", async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  const email = `playwright-mind-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright mind ${stamp}`]);

  await page.goto("/sign-in");
  const requestedAt = Date.now();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await magicLink(email, requestedAt));

  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New post", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Show me ideas" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "I've got nothing, inspire me" })).toBeEnabled();
  await expect(page.getByText("Ideas come in the next update.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "History" })).toHaveAttribute("href", "/history");

  await page.getByRole("link", { name: "Handles" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Handles" })).toBeVisible();
  await page.getByRole("button", { name: "New post", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();

  const mind = page.getByLabel("What's on your mind");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Paste a link first." })).toBeVisible();

  await page.getByLabel("Paste a link").fill("hello");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That doesn't look like a web link." })).toBeVisible();

  await page.getByLabel("Paste a link").fill("https://www.instagram.com/p/abc");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(
    page.getByText("This site usually can't be read automatically. Add a screenshot of the post instead."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove www.instagram.com/p/abc" })).toBeVisible();

  await page.getByLabel("Paste a link").fill("seriouseats.com/hot-sauce-guide");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Link added. The page will be read and summarized for ideas." }),
  ).toBeVisible();
  await expect(page.getByText("seriouseats.com/hot-sauce-guide")).toBeVisible();

  await mind.fill("a".repeat(2001));
  await mind.blur();
  await expect(page.getByRole("alert").filter({ hasText: "Keep this to 2000 characters or fewer." })).toBeVisible();

  const thought = "Finally used the last of the garden peppers.";
  await mind.fill(thought);
  await mind.blur();
  await expect(page.getByRole("status").filter({ hasText: /^Saved\.$/ })).toBeVisible({ timeout: 20_000 });

  await page.getByLabel("Add photos or screenshots").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a picture"),
  });
  await expect(page.getByText("Use a PNG, JPEG, or WebP image.")).toBeVisible();

  await page.getByLabel("Add photos or screenshots").setInputFiles({
    name: "big.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.alloc(4 * 1024 * 1024 + 1, 1),
  });
  await expect(page.getByText("Each photo must be 4 MB or smaller.")).toBeVisible();

  await page.getByLabel("Add photos or screenshots").setInputFiles({
    name: "kitchen-peppers.png",
    mimeType: "image/png",
    buffer: png,
  });
  const shot = page.locator('img[title="kitchen-peppers.jpg"]');
  await expect(shot).toBeVisible();
  await expect(shot).toHaveAttribute("alt", "Selected photo");
  await expect(page.getByText("kitchen-peppers.jpg")).toHaveCount(0);
  await expect(shot).toHaveAttribute("src", /\/object\/sign\/post-inspiration-images\//);
  await expect(shot).not.toHaveAttribute("src", /\/object\/public\//);
  await expect.poll(async () => shot.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);

  await page.reload();
  await expect(mind).toHaveValue(thought);
  await expect(page.locator('img[title="kitchen-peppers.jpg"]')).toBeVisible();
  await expect(page.getByText("seriouseats.com/hot-sauce-guide")).toBeVisible();
  await expect(
    page.getByText("This site usually can't be read automatically. Add a screenshot of the post instead."),
  ).toBeVisible();
  const kept = page.locator("main img").first();
  await expect(kept).toHaveAttribute("src", /\/object\/sign\/post-inspiration-images\//);

  await page.getByLabel("Add photos or screenshots").setInputFiles({
    name: "shot.heic",
    mimeType: "image/heic",
    buffer: Buffer.from("not a heic"),
  });
  await expect(page.getByText("Please save this photo as a PNG or JPEG and try again.")).toBeVisible();

  const large = await oversizedPng();
  expect(large.byteLength).toBeGreaterThan(4 * 1024 * 1024);
  await page.getByLabel("Add photos or screenshots").setInputFiles({
    name: "iphone.png",
    mimeType: "image/png",
    buffer: large,
  });
  await expect(page.locator('img[title="iphone.jpg"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Please save this photo as a PNG or JPEG and try again.")).toHaveCount(0);
  await expect(page.getByText("Each photo must be 4 MB or smaller.")).toHaveCount(0);
  const shrunk = page.getByRole("listitem").filter({ has: page.locator('img[title="iphone.jpg"]') }).locator("img");
  await expect(shrunk).toBeVisible();
  const src = await shrunk.getAttribute("src");
  expect(src).toMatch(/\.jpg(\?|$)/);
  const downloaded = await page.request.get(src ?? "");
  expect(downloaded.ok()).toBeTruthy();
  expect(downloaded.headers()["content-type"] ?? "").toContain("image/jpeg");
  const body = Buffer.from(await downloaded.body());
  expect(body.byteLength).toBeGreaterThan(100);
  expect(body.byteLength).toBeLessThanOrEqual(4 * 1024 * 1024);
  expect(body[0]).toBe(0xff);
  expect(body[1]).toBe(0xd8);
  const meta = await sharp(body).metadata();
  expect(meta.format).toBe("jpeg");
  expect(meta.width).toBe(1600);
  expect(meta.height).toBe(1200);
  await page.getByRole("listitem").filter({ has: page.locator('img[title="iphone.jpg"]') }).getByRole("button", { name: "Remove photo" }).click();
  await expect(page.locator('img[title="iphone.jpg"]')).toHaveCount(0);

  await page.getByRole("listitem").filter({ has: page.locator('img[title="kitchen-peppers.jpg"]') }).getByRole("button", { name: "Remove photo" }).click();
  await expect(page.locator('img[title="kitchen-peppers.jpg"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Remove www.instagram.com/p/abc" }).click();
  await page.getByRole("button", { name: "Remove seriouseats.com/hot-sauce-guide" }).click();
  await expect(page.getByText("seriouseats.com/hot-sauce-guide")).toHaveCount(0);

  await page.reload();
  await expect(mind).toHaveValue(thought);
  await expect(page.locator("main img")).toHaveCount(0);
  await expect(page.getByText("seriouseats.com/hot-sauce-guide")).toHaveCount(0);
});

test("starts blank, keeps the last draft, and restores it only when asked", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync("/opt/cursor/artifacts", { recursive: true });
  const stamp = Date.now();
  const email = `playwright-draft-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright draft ${stamp}`]);

  await page.goto("/sign-in");
  const requestedAt = Date.now();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await magicLink(email, requestedAt));

  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue your last draft" })).toHaveCount(0);

  const thought = "Finally used the last of the garden peppers.";
  const mind = page.getByLabel("What's on your mind");
  await mind.fill(thought);
  await mind.blur();
  await expect(page.getByRole("status").filter({ hasText: /^Saved\.$/ })).toBeVisible();
  await page.getByLabel("Paste a link").fill("seriouseats.com/hot-sauce-guide");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(page.getByText("seriouseats.com/hot-sauce-guide")).toBeVisible();

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await expect(mind).toHaveValue("");
  await expect(page.getByText("seriouseats.com/hot-sauce-guide")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue your last draft" })).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/new-post-blank.png", fullPage: true });

  await page.reload();
  await expect(mind).toHaveValue("");
  await expect(page.getByRole("button", { name: "Continue your last draft" })).toBeVisible();
  await page.getByRole("button", { name: "New post", exact: true }).click();
  await expect(mind).toHaveValue("");
  await expect(page.getByRole("button", { name: "Continue your last draft" })).toBeVisible();

  await page.getByRole("button", { name: "Continue your last draft" }).click();
  await expect(mind).toHaveValue(thought);
  await expect(page.getByText("seriouseats.com/hot-sauce-guide")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue your last draft" })).toHaveCount(0);
  await page.screenshot({ path: "/opt/cursor/artifacts/new-post-continued.png", fullPage: true });

  await page.getByRole("button", { name: "Show me ideas" }).click();
  await expect(page.getByText("12 peppers, 1 blender, 0 regrets.")).toBeVisible();
  await page.getByRole("button", { name: "Use this" }).first().click();
  await expect(page.getByRole("heading", { name: "Which accounts is this for?" })).toBeVisible();

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await expect(mind).toHaveValue("");
  await expect(page.getByText("seriouseats.com/hot-sauce-guide")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue your last draft" })).toBeVisible();

  await page.goto("/ideas");
  await expect(page.getByRole("heading", { name: "Pick an idea" })).toBeVisible();
  await expect(page.getByText("12 peppers, 1 blender, 0 regrets.")).toHaveCount(0);
  await page.goto("/shape");
  await expect(page.getByText("Pick an idea first.")).toBeVisible();
  await page.goto("/");
  await expect(mind).toHaveValue("");
  await expect(page.getByRole("button", { name: "Continue your last draft" })).toBeVisible();

  await page.getByRole("button", { name: "Continue your last draft" }).click();
  await expect(mind).toHaveValue(thought);
  await expect(page.getByText("seriouseats.com/hot-sauce-guide")).toBeVisible();
  await page.goto("/ideas");
  await expect(page.getByText("12 peppers, 1 blender, 0 regrets.")).toBeVisible();
  await page.goto("/shape");
  await expect(page.getByRole("heading", { name: "Which accounts is this for?" })).toBeVisible();

  const video = page.video();
  await page.close();
  if (video) await video.saveAs("/opt/cursor/artifacts/new-post-draft.webm");
});

async function oversizedPng(): Promise<Buffer> {
  const width = 4000;
  const height = 3000;
  const raw = Buffer.allocUnsafe(width * height * 3);
  randomFillSync(raw);
  return sharp(raw, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
}

function invite(email: string, args: string[]) {
  const output = execFileSync(process.execPath, ["scripts/invite.mjs", email, ...args], {
    encoding: "utf8",
    env: process.env,
  });
  const found = output.match(/Workspace ([0-9a-f-]{36})/i);
  if (!found) throw new Error(output);
  return found[1];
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
