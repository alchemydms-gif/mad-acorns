import { randomFillSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import sharp from "sharp";

const artifacts = "/opt/cursor/artifacts";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("a signed-out visit to Handles returns to sign in", async ({ page }) => {
  await page.goto("/handles");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("add, edit, delete, a duplicate handle, and screenshot checks", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-handles-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright handles ${stamp}`]);

  await page.goto("/sign-in");
  const requestedAt = Date.now();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.goto(await magicLink(email, requestedAt));
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();

  const continueHit = page.waitForRequest(
    (request) =>
      request.url().includes("/workspaces/continue?next=/handles") ||
      request.url().includes("/workspaces/continue?next=%2Fhandles"),
  );
  await page.context().clearCookies({ name: "mad_acorns_workspace" });
  await page.goto("/handles");
  await continueHit;
  await expect(page.getByRole("heading", { level: 1, name: "Handles" })).toBeVisible();

  await expect(page.getByRole("link", { name: "History" })).toHaveAttribute("href", "/history");
  await expect(page.getByRole("button", { name: "Settings" })).toBeDisabled();
  await page.getByRole("link", { name: "Handles" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Handles" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Handles" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Learn from these" })).toHaveCount(0);
  await expect(page.getByText("Logo or profile picture")).toHaveCount(0);

  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(add.getByRole("alert")).toHaveText("Type the handle or page name first.");

  await add.getByLabel("Handle or page name").fill("a".repeat(81));
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(add.getByRole("alert")).toHaveText("Handle name must be 1 to 80 characters on one line.");

  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("@acorn.test");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@acorn.test" })).toBeVisible();

  await page.getByRole("button", { name: "Edit" }).click();
  const change = page.getByRole("form", { name: "Change this handle" });
  await change.getByLabel("Platform").selectOption("Threads");
  await change.getByLabel("Handle or page name").fill("@acorn.edited");
  await change.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@acorn.edited" })).toBeVisible();
  await expect(page.getByText("Threads", { exact: true }).first()).toBeVisible();

  const profile = page.getByRole("form", { name: "Handle profile" });
  await page.getByText("More (optional): who it's for, words to avoid").click();
  await page.getByLabel("Who it's for").fill("friends and gardeners");
  await page.getByLabel("Words to avoid").fill("a".repeat(41));
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Each word to avoid must be 1 to 40 characters on one line.")).toBeVisible();
  await page.getByLabel("Words to avoid").fill("mild");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Funny" }).click();
  await profile.getByRole("button", { name: "Save" }).click();
  await expect(profile.getByRole("status")).toHaveText("Saved.");

  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "@acorn.edited" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Funny" })).toHaveAttribute("aria-pressed", "true");
  await page.getByText("More (optional): who it's for, words to avoid").click();
  await expect(page.getByLabel("Who it's for")).toHaveValue("friends and gardeners");
  await expect(page.getByRole("button", { name: "Remove mild" })).toBeVisible();

  await add.getByLabel("Platform").selectOption("Threads");
  await add.getByLabel("Handle or page name").fill("@Acorn.Edited");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(add.getByRole("alert")).toHaveText(
    "This workspace already has that handle on this platform.",
  );

  await page.getByLabel("Add screenshots").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a picture"),
  });
  await expect(page.getByText("Use a PNG, JPEG, or WebP image.")).toBeVisible();

  await page.getByLabel("Add screenshots").setInputFiles({
    name: "big.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.alloc(4 * 1024 * 1024 + 1, 1),
  });
  await expect(page.getByText("Each screenshot must be 4 MB or smaller.")).toBeVisible();

  await page.getByLabel("Add screenshots").setInputFiles({
    name: "dot.png",
    mimeType: "image/png",
    buffer: png,
  });
  const shot = page.getByRole("img", { name: "Screenshot 1 for @acorn.edited" });
  await expect(shot).toBeVisible();
  await expect(shot).toHaveAttribute("src", /\/object\/sign\/handle-example-screenshots\//);
  await expect(shot).not.toHaveAttribute("src", /\/object\/public\//);
  await expect
    .poll(async () => shot.evaluate((node: HTMLImageElement) => node.naturalWidth))
    .toBeGreaterThan(0);
  await page.getByRole("button", { name: "Remove screenshot 1" }).click();
  await expect(shot).toHaveCount(0);

  await page.getByLabel("Add screenshots").setInputFiles({
    name: "shot.heic",
    mimeType: "image/heic",
    buffer: Buffer.from("not a heic"),
  });
  await expect(page.getByText("Please save this screenshot as a PNG or JPEG and try again.")).toBeVisible();

  const large = await oversizedPng();
  expect(large.byteLength).toBeGreaterThan(4 * 1024 * 1024);
  await page.getByLabel("Add screenshots").setInputFiles({
    name: "iphone.png",
    mimeType: "image/png",
    buffer: large,
  });
  const shrunk = page.getByRole("img", { name: "Screenshot 1 for @acorn.edited" });
  await expect(shrunk).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Please save this screenshot as a PNG or JPEG and try again.")).toHaveCount(0);
  await expect(page.getByText("Each screenshot must be 4 MB or smaller.")).toHaveCount(0);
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
  await page.screenshot({ path: `${artifacts}/screenshot-shrunk.png`, fullPage: true });
  await page.getByRole("button", { name: "Remove screenshot 1" }).click();
  await expect(shrunk).toHaveCount(0);

  await expect(page.getByRole("heading", { name: "Logos" })).toBeVisible();
  await expect(page.getByText("No logos yet.")).toBeVisible();
  await expect(page.getByText("Logo or profile picture")).toHaveCount(0);
  const addLogo = page.getByRole("form", { name: "Add a logo" });
  await addLogo.getByRole("button", { name: "Add logo" }).click();
  await expect(page.getByText("Type a name for this logo first.")).toBeVisible();
  await addLogo.getByLabel("Logo name").fill("Notes");
  await addLogo.getByLabel("PNG or SVG file").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a picture"),
  });
  await addLogo.getByRole("button", { name: "Add logo" }).click();
  await expect(page.getByText("Use a PNG or an SVG.")).toBeVisible();

  await addLogo.getByLabel("Logo name").fill("Garden mark");
  await addLogo.getByLabel("PNG or SVG file").setInputFiles({
    name: "garden.png",
    mimeType: "image/png",
    buffer: png,
  });
  await addLogo.getByRole("button", { name: "Add logo" }).click();
  const logo = page.getByRole("img", { name: "Garden mark" });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute("src", /\/object\/sign\/workspace-logos\/.*\/main\.png/);
  await expect(logo).not.toHaveAttribute("src", /\/object\/public\//);
  await expect(logo).not.toHaveAttribute("src", /\.svg/);
  await expect.poll(async () => logo.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);

  const usual = page.getByRole("form", { name: "Usual logo" });
  await usual.getByLabel("Logo", { exact: true }).selectOption("Garden mark");
  await usual.getByLabel("Corner").selectOption("Top left");
  await usual.getByLabel("Size").fill("18");
  await usual.getByLabel("Gap from the edge").fill("5");
  await usual.getByRole("button", { name: "Save logo choice" }).click();
  await expect(usual.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await expect(page.getByRole("form", { name: "Usual logo" }).getByLabel("Logo", { exact: true })).toHaveValue(/.+/);
  await expect(page.getByRole("form", { name: "Usual logo" }).getByLabel("Corner")).toHaveValue("top-left");
  await expect(page.getByRole("form", { name: "Usual logo" }).getByLabel("Size")).toHaveValue("18");
  await expect(page.getByRole("form", { name: "Usual logo" }).getByLabel("Gap from the edge")).toHaveValue("5");

  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="20" height="20" fill="#2f6b4f"/><script>MADACORNS_SCRIPT_SENTINEL</script></svg>`,
  );
  await page.getByLabel("Logo name").fill("Script mark");
  await page.getByLabel("PNG or SVG file").setInputFiles({
    name: "mark.svg",
    mimeType: "image/svg+xml",
    buffer: svg,
  });
  await page.getByRole("button", { name: "Add logo" }).click();
  const scriptLogo = page.getByRole("img", { name: "Script mark" });
  await expect(scriptLogo).toBeVisible();
  await expect(scriptLogo).toHaveAttribute("src", /\/main\.png/);
  await expect(scriptLogo).not.toHaveAttribute("src", /\.svg/);
  await expect.poll(async () => scriptLogo.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByText("MADACORNS_SCRIPT_SENTINEL")).toHaveCount(0);

  await page.getByRole("heading", { name: "Logos" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${artifacts}/logos-handles.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${artifacts}/logos-handles-mobile.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByRole("button", { name: "Remove Garden mark" }).click();
  const logoDialog = page.getByRole("dialog", { name: "Remove Garden mark?" });
  await expect(logoDialog).toContainText("usual logo for @acorn.edited");
  await logoDialog.getByRole("button", { name: "Remove logo" }).click();
  await expect(page.getByRole("img", { name: "Garden mark" })).toHaveCount(0);
  await expect(page.getByRole("form", { name: "Usual logo" }).getByLabel("Logo", { exact: true })).toHaveValue("");

  await page.getByRole("button", { name: "Remove", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Remove @acorn.edited?");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@acorn.edited" })).toBeVisible();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@acorn.edited" })).toHaveCount(0);
  await expect(page.getByText("None yet.")).toBeVisible();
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
