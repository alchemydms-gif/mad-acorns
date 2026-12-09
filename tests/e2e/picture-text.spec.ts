import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, devices, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";

const artifacts = "/opt/cursor/artifacts";

test.use({ video: "on" });

test("add text on a photo, drag it, and keep it off the clean picture", async ({ page, browser }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-text-photo-${stamp}@example.com`;
  const workspace = `Playwright text photo ${stamp}`;
  invite(email, ["--workspace", workspace]);
  const workspaceId = raiseCap(workspace);
  const photo = await sharp({
    create: { width: 1400, height: 1600, channels: 3, background: { r: 176, g: 32, b: 28 } },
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
  await page.getByLabel("Upload a photo").setInputFiles({ name: "backyard.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(page.locator('img[alt="Selected photo"][title="backyard.jpg"]')).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const before = generationCount(workspaceId);
  await expect(page.getByText("Version 1 of 1 · Your photo")).toBeVisible();
  await page.getByRole("button", { name: "Add text" }).click();
  await expect(page.getByRole("button", { name: "Text: Your text" })).toBeVisible();
  await page.getByLabel("Words").fill("HELLO");
  await expect(page.getByRole("button", { name: "Text: HELLO" })).toBeVisible();
  await expect(page.getByLabel("Font")).toBeVisible();
  await page.getByLabel("Font").selectOption("Oswald");
  await page.getByRole("button", { name: "White", exact: true }).click();
  const stage = page.locator("[data-text-stage]");
  await expect(stage).toHaveCSS("touch-action", "none");
  const handle = page.getByRole("button", { name: "Resize text from the bottom right" });
  await expect(handle).toBeVisible();
  const handleBox = await handle.boundingBox();
  expect(handleBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(handleBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: `${artifacts}/picture-text-desktop.png`, fullPage: true });

  const textBox = page.getByRole("button", { name: "Text: HELLO" });
  const beforeBox = await textBox.boundingBox();
  expect(beforeBox).not.toBeNull();
  if (!beforeBox) return;
  const startX = beforeBox.x + beforeBox.width / 2;
  const startY = beforeBox.y + beforeBox.height / 2;
  await textBox.dispatchEvent("pointerdown", pointer("mouse", 3, startX, startY, 1));
  await textBox.dispatchEvent("pointermove", pointer("mouse", 3, startX - 90, startY - 40, 1));
  await textBox.dispatchEvent("pointerup", pointer("mouse", 3, startX - 90, startY - 40, 0));
  await expect(stage).toHaveAttribute("data-last-pointer-type", "mouse");
  const afterMouse = await textBox.boundingBox();
  expect(afterMouse).not.toBeNull();
  if (!afterMouse) return;
  expect(afterMouse.x).toBeLessThan(beforeBox.x - 15);
  const widthBefore = afterMouse.width;
  const resizeFrom = await handle.boundingBox();
  expect(resizeFrom).not.toBeNull();
  if (!resizeFrom) return;
  const resizeX = resizeFrom.x + resizeFrom.width / 2;
  const resizeY = resizeFrom.y + resizeFrom.height / 2;
  await handle.dispatchEvent("pointerdown", pointer("mouse", 4, resizeX, resizeY, 1));
  await handle.dispatchEvent("pointermove", pointer("mouse", 4, resizeX + 70, resizeY + 24, 1));
  await handle.dispatchEvent("pointerup", pointer("mouse", 4, resizeX + 70, resizeY + 24, 0));
  const widthAfter = (await textBox.boundingBox())?.width ?? 0;
  expect(widthAfter).toBeGreaterThan(widthBefore + 8);

  const draftUrl = page.url();
  const iphone = await openIphone(browser, page);
  await iphone.goto(draftUrl);
  await expect(iphone.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await iphone.getByRole("button", { name: "Add text" }).click();
  await iphone.getByLabel("Words").fill("HELLO");
  await iphone.getByLabel("Font").selectOption("Oswald");
  const phoneText = iphone.getByRole("button", { name: "Text: HELLO" });
  const phoneHandle = iphone.getByRole("button", { name: "Resize text from the bottom right" });
  await expect(phoneText).toBeVisible();
  await expect(phoneHandle).toBeVisible();
  await iphone.screenshot({ path: `${artifacts}/picture-text-iphone.png`, fullPage: true });
  const phoneStage = iphone.locator("[data-text-stage]");
  await expect(phoneStage).toHaveCSS("touch-action", "none");
  const phoneBefore = await phoneText.boundingBox();
  expect(phoneBefore).not.toBeNull();
  if (!phoneBefore) return;
  const touchX = phoneBefore.x + phoneBefore.width / 2;
  const touchY = phoneBefore.y + Math.min(20, phoneBefore.height / 2);
  await phoneText.dispatchEvent("pointerdown", pointer("touch", 8, touchX, touchY, 1));
  await phoneText.dispatchEvent("pointermove", pointer("touch", 8, touchX + 40, touchY + 30, 1));
  await phoneText.dispatchEvent("pointerup", pointer("touch", 8, touchX + 40, touchY + 30, 0));
  await expect(phoneStage).toHaveAttribute("data-last-pointer-type", "touch");
  const phoneAfter = await phoneText.boundingBox();
  expect(phoneAfter).not.toBeNull();
  if (!phoneAfter) return;
  expect(phoneAfter.x).toBeGreaterThan(phoneBefore.x + 10);
  const phoneWidth = phoneAfter.width;
  const phoneResize = await phoneHandle.boundingBox();
  expect(phoneResize).not.toBeNull();
  if (!phoneResize) return;
  const rx = phoneResize.x + phoneResize.width / 2;
  const ry = phoneResize.y + phoneResize.height / 2;
  await phoneHandle.dispatchEvent("pointerdown", pointer("touch", 9, rx, ry, 1));
  await phoneHandle.dispatchEvent("pointermove", pointer("touch", 9, rx + 36, ry + 16, 1));
  await phoneHandle.dispatchEvent("pointerup", pointer("touch", 9, rx + 36, ry + 16, 0));
  expect((await phoneText.boundingBox())?.width ?? 0).toBeGreaterThan(phoneWidth + 6);
  const placedX = await phoneText.getAttribute("data-text-x");

  await iphone.getByRole("button", { name: "Save text" }).click();
  await expect(iphone.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(iphone.getByRole("button", { name: "Edit text" })).toBeVisible();
  expect(generationCount(workspaceId)).toBe(before);
  const savedCount = generationCount(workspaceId);
  const finishedSrc = await iphone.getByRole("img", { name: "A glass jar of hot sauce on a wooden table, seen up close." }).getAttribute("src");
  expect(finishedSrc ?? "").toMatch(/picture-finished\.jpg/);
  const finished = Buffer.from(await (await iphone.request.get(finishedSrc ?? "")).body());
  writeFileSync(`${artifacts}/picture-text-finished.jpg`, finished);
  expect(await lightPixels(finished)).toBeGreaterThan(30);
  await iphone.screenshot({ path: `${artifacts}/picture-text-finished-screen.png`, fullPage: true });

  await iphone.getByRole("button", { name: "Edit text" }).click();
  const cleanSrc = await iphone.locator("[data-clean-picture]").getAttribute("src");
  expect(cleanSrc ?? "").toMatch(/picture\.jpg/);
  expect(cleanSrc).not.toContain("finished");
  const clean = Buffer.from(await (await iphone.request.get(cleanSrc ?? "")).body());
  expect(await lightPixels(clean)).toBeLessThan(15);
  expect(finished.equals(clean)).toBe(false);
  await expect(iphone.getByRole("button", { name: "Text: HELLO" })).toHaveAttribute("data-text-x", placedX ?? "");
  expect(generationCount(workspaceId)).toBe(savedCount);
  await iphone.close();
});

test("add text on an AI picture and keep the position on the next version", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-text-ai-${stamp}@example.com`;
  const workspace = `Playwright text ai ${stamp}`;
  invite(email, ["--workspace", workspace]);
  const workspaceId = raiseCap(workspace);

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
  await expect(page.getByRole("radio", { name: "Make an AI picture" })).toBeChecked();
  await setPostFixture(page, "ok");
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add text" })).toBeVisible();
  const beforeText = generationCount(workspaceId);
  await page.getByRole("button", { name: "Add text" }).click();
  await page.getByLabel("Words").fill("HELLO");
  const textBox = page.getByRole("button", { name: "Text: HELLO" });
  const origin = await textBox.boundingBox();
  expect(origin).not.toBeNull();
  if (!origin) return;
  const ox = origin.x + origin.width / 2;
  const oy = origin.y + Math.min(20, origin.height / 2);
  await page.mouse.move(ox, oy);
  await page.mouse.down();
  await page.mouse.move(ox + 60, oy + 30, { steps: 6 });
  await page.mouse.up();
  const placedX = await textBox.getAttribute("data-text-x");
  const placedY = await textBox.getAttribute("data-text-y");
  expect(placedX).toBeTruthy();
  await page.getByRole("button", { name: "Save text" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  expect(generationCount(workspaceId)).toBe(beforeText);
  const finishedSrc = await page.getByRole("img", { name: "A jar of red sauce on a wooden table." }).getAttribute("src");
  await page.getByRole("button", { name: "Edit text" }).click();
  await expect(page.getByRole("button", { name: "Text: HELLO" })).toHaveAttribute("data-text-x", placedX ?? "");
  const cleanSrc = await page.locator("[data-clean-picture]").getAttribute("src");
  const finished = Buffer.from(await (await page.request.get(finishedSrc ?? "")).body());
  const clean = Buffer.from(await (await page.request.get(cleanSrc ?? "")).body());
  expect(finished.equals(clean)).toBe(false);
  await page.getByRole("button", { name: "Cancel" }).click();

  await setPostFixture(page, "redo");
  await page.getByRole("button", { name: /Redo image/ }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByText("Version 2 of 2")).toBeVisible();
  await page.getByRole("button", { name: "Edit text" }).click();
  const kept = page.getByRole("button", { name: "Text: HELLO" });
  await expect(kept).toHaveAttribute("data-text-x", placedX ?? "");
  await expect(kept).toHaveAttribute("data-text-y", placedY ?? "");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(await picturePrompt(page)).toContainText("no words or lettering on the image");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByText("Version 1 of 2")).toBeVisible();
  await expect(await picturePrompt(page)).not.toContainText("no words or lettering on the image");
  const stored = query(
    `select 'TEXT=' || coalesce(text_layers->0->>'x', 'none') from public.post_draft_pictures where workspace_id = '${workspaceId}' order by created_at desc limit 1`,
  );
  expect(stored).toContain(`TEXT=${placedX}`);
});

async function picturePrompt(page: Page) {
  const block = page.locator("details").filter({ hasText: "Prompt sent for the picture" }).first();
  const pre = block.locator("pre").first();
  if (!(await pre.isVisible())) await block.locator("summary").click();
  return pre;
}

function pointer(pointerType: string, pointerId: number, clientX: number, clientY: number, buttons: number) {
  return { pointerType, pointerId, isPrimary: true, buttons, clientX, clientY, bubbles: true, cancelable: true };
}

async function lightPixels(bytes: Buffer) {
  const raw = await sharp(bytes).raw().toBuffer();
  let light = 0;
  for (let index = 0; index < raw.length; index += 3) {
    if ((raw[index] ?? 0) > 230 && (raw[index + 1] ?? 0) > 230 && (raw[index + 2] ?? 0) > 230) light += 1;
  }
  return light;
}

async function openIphone(browser: Browser, page: Page) {
  const context = await browser.newContext({ ...devices["iPhone 13"] });
  await context.addCookies(await page.context().cookies());
  return context.newPage();
}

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
