import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";

test("drag and resize a logo with a mouse and with a touch pointer", async ({ page }) => {
  test.setTimeout(60_000);
  mkdirSync(artifacts, { recursive: true });
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") posts.push(request.url());
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/placement-preview");
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const logo = page.getByRole("button", { name: "Garden mark, Bottom right" });
  const handle = page.getByRole("button", { name: "Resize Garden mark from the bottom right" });
  await expect(logo).toBeVisible();
  await expect(handle).toBeVisible();
  await expect(page.getByRole("button", { name: "Save placement" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset to corner" })).toBeVisible();
  const slider = page.getByRole("slider", { name: "Size" });
  await expect(slider).toBeEnabled();
  const stage = page.locator("[data-logo-stage]");
  await expect(stage).toHaveCSS("touch-action", "none");
  const bodyTouch = await page.locator("body").evaluate((node) => getComputedStyle(node).touchAction);
  expect(bodyTouch).not.toBe("none");
  await expect.poll(async () => (await stage.boundingBox())?.height ?? 0).toBeGreaterThan(200);
  const handleBox = await handle.boundingBox();
  expect(handleBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(handleBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  await page.screenshot({ path: `${artifacts}/logo-placement-desktop.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(handle).toBeVisible();
  await page.screenshot({ path: `${artifacts}/logo-placement-iphone.png`, fullPage: true });
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(handle).toBeVisible();
  await page.screenshot({ path: `${artifacts}/logo-placement-ipad.png`, fullPage: true });

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => (await stage.boundingBox())?.height ?? 0).toBeGreaterThan(200);
  const beforePosts = posts.length;
  const before = await logo.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;
  const startX = before.x + before.width / 2;
  const startY = before.y + before.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 80, startY - 40, { steps: 8 });
  await page.mouse.up();
  await expect(stage).toHaveAttribute("data-last-pointer-type", "mouse");
  const afterMouse = await logo.boundingBox();
  expect(afterMouse).not.toBeNull();
  if (!afterMouse) return;
  expect(afterMouse.x).toBeLessThan(before.x - 20);
  expect(posts.length).toBe(beforePosts);

  const touchFrom = await logo.boundingBox();
  expect(touchFrom).not.toBeNull();
  if (!touchFrom) return;
  const touchX = touchFrom.x + touchFrom.width / 2;
  const touchY = touchFrom.y + touchFrom.height / 2;
  await logo.dispatchEvent("pointerdown", {
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    buttons: 1,
    clientX: touchX,
    clientY: touchY,
    bubbles: true,
    cancelable: true,
  });
  await logo.dispatchEvent("pointermove", {
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    buttons: 1,
    clientX: touchX + 70,
    clientY: touchY + 30,
    bubbles: true,
    cancelable: true,
  });
  await logo.dispatchEvent("pointerup", {
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    buttons: 0,
    clientX: touchX + 70,
    clientY: touchY + 30,
    bubbles: true,
    cancelable: true,
  });
  await expect(stage).toHaveAttribute("data-last-pointer-type", "touch");
  const afterTouch = await logo.boundingBox();
  expect(afterTouch).not.toBeNull();
  if (!afterTouch) return;
  expect(afterTouch.x).toBeGreaterThan(afterMouse.x + 20);
  expect(posts.length).toBe(beforePosts);

  const resizeFrom = await handle.boundingBox();
  expect(resizeFrom).not.toBeNull();
  if (!resizeFrom) return;
  const widthBefore = (await logo.boundingBox())?.width ?? 0;
  await page.mouse.move(resizeFrom.x + resizeFrom.width / 2, resizeFrom.y + resizeFrom.height / 2);
  await page.mouse.down();
  await page.mouse.move(resizeFrom.x + resizeFrom.width / 2 + 50, resizeFrom.y + resizeFrom.height / 2 + 20, { steps: 6 });
  await page.mouse.up();
  const widthAfter = (await logo.boundingBox())?.width ?? 0;
  expect(widthAfter).toBeGreaterThan(widthBefore + 10);
  expect(posts.length).toBe(beforePosts);

  await page.getByRole("button", { name: "Reset to corner", exact: true }).click();
  await page.getByRole("button", { name: "Top left", exact: true }).click();
  const cornered = await logo.boundingBox();
  const frame = await stage.boundingBox();
  expect(cornered && frame ? cornered.x - frame.x : 999).toBeLessThan(80);
  await logo.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  const nudged = await logo.boundingBox();
  expect(nudged && cornered ? nudged.x : 0).toBeGreaterThan((cornered?.x ?? 0) + 1);
  await slider.fill("28");
  expect(posts.length).toBe(beforePosts);
  await expect(page.getByRole("button", { name: "Save placement" })).toBeEnabled();
});
