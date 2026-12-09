import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

test("saving adjustments redraws the photo and leaves the caption alone", async ({ page }) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const email = `playwright-adjust-${stamp}@example.com`;
  const workspace = `Playwright adjust ${stamp}`;
  invite(email, ["--workspace", workspace]);
  const workspaceId = raiseCap(workspace);
  const photo = await sharp({
    create: { width: 1200, height: 800, channels: 3, background: { r: 90, g: 140, b: 70 } },
  })
    .jpeg()
    .toBuffer();

  await signIn(page, email);
  await page.getByRole("link", { name: "Handles" }).click();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("@dave.grows");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@dave.grows" })).toBeVisible();

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await page.getByRole("button", { name: "Use this" }).first().click();
  await page.getByRole("button", { name: "@dave.grows" }).click();
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await page.getByRole("radio", { name: "Use my photo" }).click();
  await setPostFixture(page, "ok");
  await page.getByLabel("Upload a photo").setInputFiles({ name: "garden.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(page.getByText("Using garden.jpg")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByText("Version 1 of 1 · Your photo")).toBeVisible();
  const before = generationCount(workspaceId);
  const captionBox = page.getByRole("textbox", { name: /^Caption/ });
  const caption = await captionBox.inputValue();

  await page.getByRole("button", { name: "Adjust photo" }).click();
  await expect(page.getByRole("button", { name: "Square 1:1" })).toBeVisible();
  await page.getByRole("button", { name: "Square 1:1" }).click();
  await page.getByRole("button", { name: "Rotate right" }).click();
  await page.getByLabel("Brightness").fill("25");
  await page.getByRole("button", { name: "Save adjustments" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit adjustments" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Caption/ })).toHaveValue(caption);
  expect(generationCount(workspaceId)).toBe(before);

  const alt = await page.getByRole("textbox", { name: "Alt text", exact: true }).inputValue();
  const picture = page.getByRole("img", { name: alt });
  await expect(picture).toBeVisible();
  const src = await picture.getAttribute("src");
  expect(src ?? "").toMatch(/picture(-finished)?\.jpg/);
  const body = Buffer.from(await (await page.request.get(src ?? "")).body());
  const meta = await sharp(body).metadata();
  expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1600);
  expect(Math.abs((meta.width ?? 0) - (meta.height ?? 0))).toBeLessThanOrEqual(2);
  const stored = query(
    `select 'ADJ=' || coalesce(photo_adjustments->>'rotation', '') || ',' || coalesce(photo_adjustments->>'brightness', '') from public.post_drafts where workspace_id = '${workspaceId}'`,
  );
  expect(stored).toContain("ADJ=90,25");

  await page.getByRole("button", { name: "Edit adjustments" }).click();
  await expect(page.locator("[data-adjust-stage]")).toHaveAttribute("data-rotation", "90");
  await page.getByRole("button", { name: "Cancel" }).click();
  await setPostFixture(page, "redo");
  await page.getByRole("button", { name: /Redo caption/ }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await page.getByRole("button", { name: "Edit adjustments" }).click();
  await expect(page.locator("[data-adjust-stage]")).toHaveAttribute("data-rotation", "90");
  await expect(page.locator("[data-adjust-stage]")).toHaveAttribute("data-brightness", "25");
});

function generationCount(workspaceId: string) {
  const out = query(`select 'GENS=' || count(*) from public.generations where workspace_id = '${workspaceId}'`);
  const match = out.match(/GENS=(\d+)/);
  if (!match) throw new Error(out);
  return Number(match[1]);
}

function query(sql: string) {
  return execFileSync("npx", ["supabase", "db", "query", "--output-format", "json", sql], {
    encoding: "utf8",
    env: process.env,
  });
}

function raiseCap(name: string) {
  const literal = `'${name.replaceAll("'", "''")}'`;
  const out = query(`update public.workspaces set monthly_spend_cap_usd = 5 where name = ${literal} returning id`);
  const ids = out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
  if (ids.length < 1) throw new Error("Could not raise the cap.");
  return ids[0] ?? "";
}

async function setPostFixture(page: Page, value: string) {
  const urls = ["http://localhost:3000", "http://127.0.0.1:3000"];
  await page.context().addCookies(urls.map((url) => ({ name: "mad_acorns_post_fixture", value, url })));
}

function invite(email: string, args: string[]) {
  execFileSync(process.execPath, ["scripts/invite.mjs", email, ...args], { encoding: "utf8", env: process.env });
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
