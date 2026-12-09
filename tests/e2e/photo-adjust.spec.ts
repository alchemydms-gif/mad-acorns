import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, devices, type Browser, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";

test.use({ video: "on" });

test("crop, rotate, and brighten with a mouse and a finger", async ({ page, browser }) => {
  test.setTimeout(90_000);
  mkdirSync(artifacts, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/adjust-preview");
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Square 1:1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Portrait 4:5" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Story 9:16" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Landscape 16:9" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rotate left" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rotate right" })).toBeVisible();
  await expect(page.getByLabel("Brightness")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset adjustments" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save adjustments" })).toBeVisible();
  const stage = page.locator("[data-adjust-stage]");
  await expect(stage).toHaveCSS("touch-action", "none");
  const crop = page.getByRole("button", { name: "Crop", exact: true });
  const handle = page.getByRole("button", { name: "Resize crop from the bottom right" });
  await expect(crop).toBeVisible();
  await expect(handle).toBeVisible();
  const handleBox = await handle.boundingBox();
  expect(handleBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(handleBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect.poll(async () => (await stage.boundingBox())?.width ?? 0).toBeGreaterThan(200);

  await page.getByRole("button", { name: "Square 1:1" }).click();
  await expect(page.getByRole("button", { name: "Square 1:1" })).toHaveAttribute("aria-pressed", "true");
  const squareWidth = Number(await crop.getAttribute("data-crop-width"));
  expect(squareWidth).toBeGreaterThan(0.5);
  expect(squareWidth).toBeLessThan(0.95);

  const before = await crop.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;
  const startX = before.x + before.width / 2;
  const startY = before.y + before.height / 2;
  await crop.dispatchEvent("pointerdown", pointer("mouse", 3, startX, startY, 1));
  await crop.dispatchEvent("pointermove", pointer("mouse", 3, startX - 40, startY - 24, 1));
  await crop.dispatchEvent("pointerup", pointer("mouse", 3, startX - 40, startY - 24, 0));
  await expect(stage).toHaveAttribute("data-last-pointer-type", "mouse");
  const afterMouse = await crop.boundingBox();
  expect(afterMouse).not.toBeNull();
  if (!afterMouse) return;
  expect(afterMouse.x).toBeLessThan(before.x - 8);
  await page.getByRole("button", { name: "Rotate right" }).click();
  await expect(stage).toHaveAttribute("data-rotation", "90");
  await page.getByLabel("Brightness").fill("30");
  await expect(stage).toHaveAttribute("data-brightness", "30");
  await page.getByRole("button", { name: "Reset brightness" }).click();
  await expect(stage).toHaveAttribute("data-brightness", "0");
  await page.getByLabel("Brightness").fill("20");
  await page.screenshot({ path: `${artifacts}/photo-adjust-desktop.png`, fullPage: true });

  const iphone = await openIphone(browser, page);
  await iphone.goto("/adjust-preview");
  await expect(iphone.getByRole("button", { name: "Crop", exact: true })).toBeVisible();
  const phoneStage = iphone.locator("[data-adjust-stage]");
  await expect(phoneStage).toHaveCSS("touch-action", "none");
  const phoneHandle = iphone.getByRole("button", { name: "Resize crop from the bottom right" });
  const phoneHandleBox = await phoneHandle.boundingBox();
  expect(phoneHandleBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  await iphone.screenshot({ path: `${artifacts}/photo-adjust-phone.png`, fullPage: true });
  const phoneCrop = iphone.getByRole("button", { name: "Crop", exact: true });
  const phoneBefore = await phoneCrop.boundingBox();
  expect(phoneBefore).not.toBeNull();
  if (!phoneBefore) return;
  const touchX = phoneBefore.x + phoneBefore.width / 2;
  const touchY = phoneBefore.y + phoneBefore.height / 2;
  await phoneCrop.dispatchEvent("pointerdown", pointer("touch", 8, touchX, touchY, 1));
  await phoneCrop.dispatchEvent("pointermove", pointer("touch", 8, touchX + 28, touchY + 20, 1));
  await phoneCrop.dispatchEvent("pointerup", pointer("touch", 8, touchX + 28, touchY + 20, 0));
  await expect(phoneStage).toHaveAttribute("data-last-pointer-type", "touch");
  const phoneAfter = await phoneCrop.boundingBox();
  expect(phoneAfter).not.toBeNull();
  if (!phoneAfter) return;
  expect(phoneAfter.x).toBeGreaterThan(phoneBefore.x + 6);
  await iphone.close();
});

test("the saved adjustment is the picture on the draft", async ({ page, browser }) => {
  test.setTimeout(90_000);
  mkdirSync(artifacts, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/adjust-preview?view=saved");
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit adjustments" })).toBeVisible();
  await expect(page.getByText("Version 1 of 1 · Your photo")).toBeVisible();
  const picture = page.getByRole("img", { name: "Ripe red tomatoes in a backyard garden bed." });
  await expect(picture).toBeVisible();
  const src = await picture.getAttribute("src");
  expect(src ?? "").toMatch(/^data:image\/jpeg/);
  const body = Buffer.from((src ?? "").split(",")[1] ?? "", "base64");
  writeFileSync(`${artifacts}/photo-adjust-finished.jpg`, body);
  expect(body[0]).toBe(0xff);
  expect(body[1]).toBe(0xd8);
  await page.screenshot({ path: `${artifacts}/photo-adjust-finished-desktop.png`, fullPage: true });
  const iphone = await openIphone(browser, page);
  await iphone.setViewportSize({ width: 390, height: 844 });
  await iphone.goto("/adjust-preview?view=saved");
  await expect(iphone.getByRole("button", { name: "Edit adjustments" })).toBeVisible();
  await iphone.screenshot({ path: `${artifacts}/photo-adjust-finished-phone.png`, fullPage: true });
  await iphone.close();
});

function pointer(pointerType: string, pointerId: number, clientX: number, clientY: number, buttons: number) {
  return { pointerType, pointerId, isPrimary: true, buttons, clientX, clientY, bubbles: true, cancelable: true };
}

async function openIphone(browser: Browser, page: Page) {
  const context = await browser.newContext({ ...devices["iPhone 13"] });
  await context.addCookies(await page.context().cookies());
  return context.newPage();
}
