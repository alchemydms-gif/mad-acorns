import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

const artifacts = "/opt/cursor/artifacts";

test.use({ video: "on" });

test("Use my photo from a new upload is version 1, with no picture call", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-photo-${stamp}@example.com`;
  const workspace = `Playwright photo ${stamp}`;
  invite(email, ["--workspace", workspace]);
  const workspaceId = raiseCap(workspace);
  const large = await sharp({
    create: { width: 2400, height: 1800, channels: 3, background: { r: 220, g: 40, b: 36 } },
  })
    .png()
    .toBuffer();
  const logo = await sharp({
    create: { width: 64, height: 64, channels: 4, background: { r: 20, g: 90, b: 40, alpha: 1 } },
  })
    .png()
    .toBuffer();

  await signIn(page, email);
  await page.getByRole("link", { name: "Handles" }).click();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("@dave.grows");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@dave.grows" })).toBeVisible();
  const addLogo = page.getByRole("form", { name: "Add a logo" });
  await addLogo.getByLabel("Logo name").fill("Garden mark");
  await addLogo.getByLabel("PNG or SVG file").setInputFiles({ name: "garden.png", mimeType: "image/png", buffer: logo });
  await addLogo.getByRole("button", { name: "Add logo" }).click();
  await expect(page.getByRole("img", { name: "Garden mark" })).toBeVisible();
  const usual = page.getByRole("form", { name: "Usual logo" });
  await usual.getByLabel("Logo", { exact: true }).selectOption("Garden mark");
  await usual.getByRole("button", { name: "Save logo choice" }).click();
  await expect(usual.getByRole("status")).toHaveText("Saved.");

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await page.getByRole("button", { name: "Use this" }).first().click();
  await page.getByRole("button", { name: "@dave.grows" }).click();
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Make an AI picture" })).toBeChecked();
  await page.getByRole("radio", { name: "Use my photo" }).click();
  await expect(page.getByText("No picture cost. The caption is still charged.")).toBeVisible();
  await expect(page.getByText("The caption and alt text are written from your photo. That call counts toward the monthly cap.")).toBeVisible();
  await expect(page.getByText("Up to $0.05 per version")).toBeVisible();
  await page.screenshot({ path: `${artifacts}/use-my-photo-brief.png`, fullPage: true });

  await setPostFixture(page, "ok");
  await page.getByLabel("Upload a photo").setInputFiles({
    name: "backyard.png",
    mimeType: "image/png",
    buffer: large,
  });
  await expect(page.locator('img[alt="Selected photo"][title="backyard.png"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Make the post" })).toBeEnabled();
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByText("Version 1 of 1 · Your photo")).toBeVisible();
  await expect(page.getByRole("button", { name: /Redo image/ })).toHaveCount(0);
  await expect(page.getByLabel("Change with my notes")).toBeVisible();
  await expect(page.getByRole("button", { name: /Precise edit/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to my original photo" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Move logo" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open picture" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy caption" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "The backyard tomatoes are ready to bottle.",
  );
  await expect(page.getByText("#fromthephoto")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A glass jar of hot sauce on a wooden table, seen up close.",
  );
  await expect(page.getByRole("button", { name: "Redo caption · up to $0.05" })).toBeVisible();
  await expect(page.getByText("$0.02 of $5.00")).toBeVisible();
  const picture = page.getByRole("img", { name: "A glass jar of hot sauce on a wooden table, seen up close." });
  await expect(picture).toBeVisible();
  const src = await picture.getAttribute("src");
  expect(src ?? "").toMatch(/picture(-finished)?\.jpg/);
  const downloaded = await page.request.get(src ?? "");
  expect(downloaded.ok()).toBeTruthy();
  const body = Buffer.from(await downloaded.body());
  expect(body[0]).toBe(0xff);
  expect(body[1]).toBe(0xd8);
  const meta = await sharp(body).metadata();
  expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1600);
  await page.screenshot({ path: `${artifacts}/use-my-photo-draft.png`, fullPage: true });
  const pictureSrc = src ?? "";

  await setPostFixture(page, "redo");
  await page.getByRole("button", { name: "Redo caption · up to $0.05" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "A second look at those backyard tomatoes.",
  );
  await expect(page.getByText("#secondlook")).toBeVisible();
  await expect(page.getByText("Your photo stays. Redo both rewrites the caption only.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Redo both · caption only · up to $0.05" })).toBeVisible();
  const afterCaption = page.getByRole("img", { name: "A glass jar of hot sauce on a wooden table, seen up close." });
  await expect(afterCaption).toBeVisible();
  const captionSrc = (await afterCaption.getAttribute("src")) ?? "";
  expect(captionSrc).toMatch(/picture(-finished)?\.jpg/);

  await page.getByRole("button", { name: "Redo both · caption only · up to $0.05" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByText("Version 1 of 1 · Your photo")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "A second look at those backyard tomatoes.",
  );
  await expect(page.getByRole("button", { name: /Redo image/ })).toHaveCount(0);
  const kept = page.getByRole("img", { name: "A glass jar of hot sauce on a wooden table, seen up close." });
  await expect(kept).toBeVisible();
  const keptSrc = (await kept.getAttribute("src")) ?? "";
  expect(keptSrc).toMatch(/picture(-finished)?\.jpg/);
  expect(keptSrc.split("?")[0]).toBe(pictureSrc.split("?")[0]);
  const keptFile = await page.request.get(keptSrc);
  expect(keptFile.ok()).toBeTruthy();
  const keptBody = Buffer.from(await keptFile.body());
  expect(keptBody[0]).toBe(0xff);
  expect(keptBody[1]).toBe(0xd8);
  await page.screenshot({ path: `${artifacts}/use-my-photo-redo-both.png`, fullPage: true });

  const calls = query(
    `select 'PHOTO_CALLS image=' || count(*) filter (where image_count is not null) || ' vision=' || count(*) filter (where model_id = 'anthropic/claude-sonnet-5.5') || ' alt=' || count(*) filter (where model_id = 'anthropic/claude-haiku-5.5') || ' cost=' || coalesce(sum(cost_usd), 0) from public.generations where workspace_id = '${workspaceId}'`,
  );
  expect(calls).toContain("PHOTO_CALLS image=0");
  expect(calls).toContain("vision=3");
  expect(calls).toContain("alt=3");
  expect(calls).toContain("cost=0.066");
  const source = query(
    `select 'PHOTO_SOURCE=' || picture_source from public.post_drafts where workspace_id = '${workspaceId}' order by created_at desc limit 1`,
  );
  expect(source).toContain("PHOTO_SOURCE=user_photo");
  const originals = query(
    `select 'ORIGINALS=' || count(*) from public.post_photo_originals where workspace_id = '${workspaceId}'`,
  );
  expect(originals).toContain("ORIGINALS=1");

  await page.getByRole("link", { name: "History" }).click();
  const history = page.locator("main").filter({ has: page.getByRole("heading", { name: "History" }) });
  await expect(history.getByRole("heading", { name: "History" })).toBeVisible();
  await history.getByRole("button").filter({ hasText: "Homemade gift" }).first().click();
  await expect(history.getByText("Version 1 of 1 · Your photo").first()).toBeVisible();
  await expect(history.getByRole("img", { name: "A glass jar of hot sauce on a wooden table, seen up close." }).first()).toBeVisible();
  await expect(history.getByText("$0.07").first()).toBeVisible();
  await page.screenshot({ path: `${artifacts}/use-my-photo-history.png`, fullPage: true });
});

test("Use my photo can be an existing reference photo", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-photo-ref-${stamp}@example.com`;
  const workspace = `Playwright photo ref ${stamp}`;
  invite(email, ["--workspace", workspace]);
  const workspaceId = raiseCap(workspace);
  const photo = await sharp({
    create: { width: 900, height: 700, channels: 3, background: { r: 40, g: 120, b: 200 } },
  })
    .png()
    .toBuffer();

  await signIn(page, email);
  await page.getByRole("link", { name: "Handles" }).click();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("@dave.grows");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@dave.grows" })).toBeVisible();

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await page.getByLabel("Add photos or screenshots").setInputFiles({
    name: "garden-reference.png",
    mimeType: "image/png",
    buffer: photo,
  });
  await expect(page.locator('img[title="garden-reference.jpg"]')).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await page.getByRole("button", { name: "Use this" }).first().click();
  await page.getByRole("button", { name: "@dave.grows" }).click();
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();
  await page.getByRole("radio", { name: "Use my photo" }).click();
  await page.getByRole("radio", { name: "garden-reference.jpg" }).click();
  await expect(
    page.getByRole("group", { name: "Picture" }).locator('img[alt="Selected photo"][title="garden-reference.jpg"]'),
  ).toBeVisible();
  await page.screenshot({ path: `${artifacts}/use-my-photo-reference-brief.png`, fullPage: true });

  await setPostFixture(page, "ok");
  await expect(page.getByRole("button", { name: "Make the post" })).toBeEnabled();
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByText("Version 1 of 1 · Your photo")).toBeVisible();
  await expect(page.getByRole("button", { name: /Redo image/ })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "The backyard tomatoes are ready to bottle.",
  );
  await expect(page.getByRole("button", { name: "Redo caption · up to $0.05" })).toBeVisible();
  const picture = page.getByRole("img", { name: "A glass jar of hot sauce on a wooden table, seen up close." });
  await expect(picture).toBeVisible();
  const src = await picture.getAttribute("src");
  const downloaded = await page.request.get(src ?? "");
  expect(downloaded.ok()).toBeTruthy();
  const body = Buffer.from(await downloaded.body());
  expect(body[0]).toBe(0xff);
  const meta = await sharp(body).metadata();
  expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1600);
  await page.screenshot({ path: `${artifacts}/use-my-photo-reference-draft.png`, fullPage: true });

  const calls = query(
    `select 'PHOTO_CALLS image=' || count(*) filter (where image_count is not null) from public.generations where workspace_id = '${workspaceId}'`,
  );
  expect(calls).toContain("PHOTO_CALLS image=0");
  const bucket = query(
    `select 'BUCKET=' || coalesce(original_bucket, 'none') from public.post_drafts where workspace_id = '${workspaceId}'`,
  );
  expect(bucket).toContain("BUCKET=post-inspiration-images");
  const originals = query(
    `select 'ORIGINALS=' || count(*) from public.post_photo_originals where workspace_id = '${workspaceId}'`,
  );
  expect(originals).toContain("ORIGINALS=0");
});

test("a mismatched photo warns, then Write from the photo rewrites the caption", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const stamp = Date.now();
  const email = `playwright-fit-${stamp}@example.com`;
  const workspace = `Playwright fit ${stamp}`;
  invite(email, ["--workspace", workspace]);
  raiseCap(workspace);
  const photo = await sharp({
    create: { width: 900, height: 700, channels: 3, background: { r: 70, g: 110, b: 170 } },
  })
    .png()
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
  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();
  await page.getByRole("radio", { name: "Use my photo" }).click();
  await setPostFixture(page, "mismatch");
  await page.getByLabel("Upload a photo").setInputFiles({
    name: "couch.png",
    mimeType: "image/png",
    buffer: photo,
  });
  await expect(page.locator('img[alt="Selected photo"][title="couch.png"]')).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const warning = page.getByRole("region", { name: "Your photo doesn't match this idea. Write from the photo instead?" });
  await expect(warning).toBeVisible();
  await expect(warning.getByText("Up to $0.05 per version")).toBeVisible();
  const note = page.getByLabel("One-line note");
  await expect(note).toBeVisible();
  await note.fill("Cute little puppy I saw this morning.");
  await page.screenshot({ path: `${artifacts}/photo-fit-warning.png`, fullPage: true });

  await page.getByRole("button", { name: "Write from the photo" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByText("Your photo doesn't match this idea. Write from the photo instead?")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "The backyard tomatoes are ready to bottle.",
  );
  await expect(page.getByText("#fromthephoto")).toBeVisible();
  await page.screenshot({ path: `${artifacts}/photo-fit-from-photo.png`, fullPage: true });
});

function query(sql: string) {
  return execFileSync("npx", ["supabase", "db", "query", "--output-format", "json", sql], {
    encoding: "utf8",
    env: process.env,
  });
}

function raiseCap(name: string) {
  const literal = `'${name.replaceAll("'", "''")}'`;
  const sql = `update public.workspaces set monthly_spend_cap_usd = 5 where name = ${literal} returning id`;
  const out = query(sql);
  const ids = out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
  if (ids.length < 1) throw new Error("Could not raise the cap.");
  return ids[0] ?? "";
}

async function setPostFixture(page: Page, value: string) {
  const urls = ["http://localhost:3000", "http://127.0.0.1:3000"];
  await page.context().addCookies(urls.map((url) => ({ name: "mad_acorns_post_fixture", value, url })));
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
