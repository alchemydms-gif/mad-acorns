import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

const artifacts = "/opt/cursor/artifacts";

test.use({ video: "on" });

test("Start from my photo writes captions from the photo and skips ideas", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-photo-start-${stamp}@example.com`;
  const workspace = `Playwright photo start ${stamp}`;
  invite(email, ["--workspace", workspace]);
  const workspaceId = raiseCap(workspace);
  const large = await sharp({
    create: { width: 1800, height: 1200, channels: 3, background: { r: 30, g: 90, b: 160 } },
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
  await expect(page.getByRole("button", { name: "Start from my photo" })).toBeVisible();
  await page.getByRole("button", { name: "Start from my photo" }).click();
  await expect(page.getByRole("region", { name: "Start from my photo" })).toBeVisible();
  await expect(page.getByPlaceholder("Giants tailgate with my daughter")).toBeVisible();
  await expect(page.getByText("Up to $0.05 per version")).toBeVisible();
  await page.getByLabel("Note (optional)").fill("Cute little puppy I saw this morning.");
  await page.getByRole("button", { name: "@dave.grows Instagram" }).click();
  await setPostFixture(page, "ok");
  await page.getByLabel("Upload a photo").setInputFiles({
    name: "tailgate.png",
    mimeType: "image/png",
    buffer: large,
  });
  const uploaded = page.locator('img[alt="Selected photo"][title="tailgate.png"]');
  await expect(uploaded).toBeVisible({ timeout: 60_000 });
  await expect(uploaded).toHaveAttribute("src", /\/object\/sign\//);
  await expect(page.getByText("Using tailgate.png")).toHaveCount(0);
  await expect(page.getByText("tailgate.png")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Make the post" })).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${artifacts}/start-from-photo-phone.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: `${artifacts}/start-from-photo-desktop.png`, fullPage: true });
  await page.getByRole("button", { name: "Make the post" }).click();

  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByText("Version 1 of 1 · Your photo")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "The backyard tomatoes are ready to bottle.",
  );
  const posted = "The backyard tomatoes are ready to bottle.\n\n#fromthephoto";
  await expect(page.getByText(`${[...posted].length.toLocaleString()} / 2,200 characters`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Redo caption · up to $0.05" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add text" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Redo image/ })).toHaveCount(0);
  const picture = page.getByRole("img", { name: "A small puppy on a wooden desk." });
  await expect(picture).toBeVisible();
  const src = await picture.getAttribute("src");
  const downloaded = await page.request.get(src ?? "");
  expect(downloaded.ok()).toBeTruthy();
  const body = Buffer.from(await downloaded.body());
  expect(body[0]).toBe(0xff);
  const meta = await sharp(body).metadata();
  expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1600);
  await page.screenshot({ path: `${artifacts}/start-from-photo-draft.png`, fullPage: true });

  const calls = query(
    `select 'PHOTO_CALLS image=' || count(*) filter (where image_count is not null) || ' vision=' || count(*) filter (where model_id = 'anthropic/claude-sonnet-5.5') from public.generations where workspace_id = '${workspaceId}'`,
  );
  expect(calls).toContain("PHOTO_CALLS image=0");
  expect(calls).toContain("vision=1");
  const prompt = query(
    `select prompt from public.generations where workspace_id = '${workspaceId}' and model_id = 'anthropic/claude-sonnet-5.5' limit 1`,
  );
  expect(prompt).toContain("Cute little puppy I saw this morning.");
  expect(prompt).not.toContain("Giants tailgate with my daughter");
  const source = query(
    `select 'PHOTO_SOURCE=' || picture_source from public.post_drafts where workspace_id = '${workspaceId}' order by created_at desc limit 1`,
  );
  expect(source).toContain("PHOTO_SOURCE=user_photo");
});

test("two Start from my photo posts in a row each send their own picture and note", async ({ page }) => {
  test.setTimeout(300_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-photo-two-${stamp}@example.com`;
  const workspace = `Playwright photo two ${stamp}`;
  invite(email, ["--workspace", workspace]);
  const workspaceId = raiseCap(workspace);
  const firstNote = "Cute little puppy I saw this morning.";
  const secondNote = "A red canoe beside the dock.";
  const oldIdea = "Tailgating with my daughter beside the bridge and the boat.";

  await signIn(page, email);
  await page.getByRole("link", { name: "Handles" }).click();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("fantastic_nature-now");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "fantastic_nature-now" })).toBeVisible();

  await page.getByRole("button", { name: "New post", exact: true }).click();
  const mind = page.getByLabel("What's on your mind");
  await mind.fill(oldIdea);
  await mind.blur();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await setPostFixture(page, "ok");

  const blue = await sharp({
    create: { width: 1400, height: 900, channels: 3, background: { r: 20, g: 70, b: 180 } },
  })
    .png()
    .toBuffer();
  const red = await sharp({
    create: { width: 1200, height: 1500, channels: 3, background: { r: 190, g: 30, b: 40 } },
  })
    .png()
    .toBuffer();

  const first = await photoStart(page, { note: firstNote, fileName: "puppy-desk.png", buffer: blue });
  await page.getByRole("button", { name: "New post", exact: true }).click();
  const second = await photoStart(page, { note: secondNote, fileName: "red-canoe.png", buffer: red });
  expect(first.digest).not.toBe(second.digest);

  const puppy = loggedPrompts(workspaceId, firstNote);
  const canoe = loggedPrompts(workspaceId, secondNote);
  expect(puppy).toContain("Look at the attached photo");
  expect(puppy).toContain("Look at the attached picture");
  expect(puppy).toContain(`Attached image: ${first.digest}`);
  expect(puppy).not.toContain(`Attached image: ${second.digest}`);
  expect(puppy).not.toContain(secondNote);
  expect(puppy).not.toContain(oldIdea);
  expect(puppy).not.toContain("bridge");
  expect(puppy).not.toContain("boat");
  expect(canoe).toContain("Look at the attached photo");
  expect(canoe).toContain("Look at the attached picture");
  expect(canoe).toContain(`Attached image: ${second.digest}`);
  expect(canoe).not.toContain(`Attached image: ${first.digest}`);
  expect(canoe).not.toContain(firstNote);
  expect(canoe).not.toContain(oldIdea);
  expect(canoe).not.toContain("Tailgating");
  expect(canoe).not.toContain("bridge");
  expect(canoe).not.toContain("boat");
  expect(canoe).toContain("Photo file: red-canoe.png");
  expect(puppy).toContain("Photo file: puppy-desk.png");

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await expect(mind).toHaveValue("");
  await expect(page.getByRole("button", { name: "Continue your last draft" })).toBeVisible();
  await page.getByRole("button", { name: "Continue your last draft" }).click();
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue your last draft" })).toHaveCount(0);
  const restored = await mind.inputValue();
  if (restored !== oldIdea) {
    await page.goto("/shape");
    await expect(page.getByLabel("Key message")).toHaveValue(secondNote);
  }
  const openRow = query(
    `select 'OPEN note=' || coalesce(i.note, '') || ' briefs=' || (select count(*) from public.post_briefs b where b.post_input_id = i.id) || ' drafts=' || (select count(*) from public.post_drafts d where d.post_input_id = i.id) from public.post_inputs i where i.workspace_id = '${workspaceId}' and i.status = 'open'`,
  );
  const realOpen = openRow.includes(oldIdea) || /briefs=[1-9]/.test(openRow);
  expect(realOpen).toBe(true);
  const kept = query(
    `select note from public.post_inputs where workspace_id = '${workspaceId}' and note like '%Tailgating with my daughter%'`,
  );
  expect(kept).toContain(oldIdea);
});

test("removing a photo keeps the library copy and the next upload is the one sent", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-photo-thumb-${stamp}@example.com`;
  const workspace = `Playwright photo thumb ${stamp}`;
  invite(email, ["--workspace", workspace]);
  const workspaceId = raiseCap(workspace);
  const stored = await sharp({
    create: { width: 640, height: 480, channels: 3, background: { r: 20, g: 140, b: 80 } },
  })
    .png()
    .toBuffer();
  const blue = await sharp({
    create: { width: 720, height: 540, channels: 3, background: { r: 20, g: 70, b: 180 } },
  })
    .png()
    .toBuffer();
  const red = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 190, g: 30, b: 40 } },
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
    name: "library-leaf.png",
    mimeType: "image/png",
    buffer: stored,
  });
  await expect(page.locator('img[title="library-leaf.jpg"]')).toBeVisible({ timeout: 60_000 });
  const libraryCount = query(
    `select 'INS=' || count(*) from public.post_inspirations where workspace_id = '${workspaceId}'`,
  );

  await page.getByRole("button", { name: "Start from my photo" }).click();
  const panel = page.getByRole("region", { name: "Start from my photo" });
  const library = panel.getByRole("radiogroup", { name: "Previous photos" });
  const libraryThumb = library.locator("img");
  await expect(libraryThumb).toBeVisible();
  await expect(libraryThumb).toHaveAttribute("src", /\/object\/sign\//);
  await expect(libraryThumb).not.toHaveAttribute("src", /\/object\/public\//);
  await panel.getByRole("radio", { name: "library-leaf.jpg" }).click();
  const picked = panel.locator('img[alt="Selected photo"][title="library-leaf.jpg"]');
  await expect(picked).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${artifacts}/photo-thumbnails-phone.png`, fullPage: true });
  await panel.getByRole("button", { name: "Remove photo" }).click();
  await expect(picked).toHaveCount(0);
  await expect(libraryThumb).toBeVisible();
  expect(
    query(`select 'INS=' || count(*) from public.post_inspirations where workspace_id = '${workspaceId}'`),
  ).toContain("INS=1");
  expect(libraryCount).toContain("INS=1");
  await page.setViewportSize({ width: 1280, height: 900 });

  await panel.getByLabel("Upload a photo").setInputFiles({
    name: "blue-puppy.png",
    mimeType: "image/png",
    buffer: blue,
  });
  const firstPhoto = panel.locator('img[alt="Selected photo"][title="blue-puppy.png"]');
  await expect(firstPhoto).toHaveAttribute("src", /\/object\/sign\//, { timeout: 60_000 });
  const firstSrc = await firstPhoto.getAttribute("src");
  const firstDownload = await page.request.get(firstSrc ?? "");
  expect(firstDownload.ok()).toBeTruthy();
  const firstDigest = createHash("sha256").update(Buffer.from(await firstDownload.body()).toString("base64")).digest("hex").slice(0, 16);
  await panel.getByRole("button", { name: "Remove photo" }).click();
  await expect(firstPhoto).toHaveCount(0);
  expect(
    query(`select 'ORIGINALS=' || count(*) from public.post_photo_originals where workspace_id = '${workspaceId}'`),
  ).toContain("ORIGINALS=1");

  await panel.getByLabel("Note (optional)").fill("A red canoe beside the dock.");
  await panel.getByRole("button", { name: "@dave.grows Instagram" }).click();
  await setPostFixture(page, "ok");
  await panel.getByLabel("Upload a photo").setInputFiles({
    name: "red-canoe.png",
    mimeType: "image/png",
    buffer: red,
  });
  const secondPhoto = panel.locator('img[alt="Selected photo"][title="red-canoe.png"]');
  await expect(secondPhoto).toBeVisible({ timeout: 60_000 });
  await expect(secondPhoto).toHaveAttribute("src", /\/object\/sign\//);
  await expect(panel.getByText("red-canoe.png")).toHaveCount(0);
  await expect(panel.getByText("blue-puppy.png")).toHaveCount(0);
  await panel.getByRole("button", { name: "Make the post" }).click();

  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const alt = await page.getByRole("textbox", { name: "Alt text", exact: true }).inputValue();
  const picture = page.getByRole("img", { name: alt });
  await expect(picture).toBeVisible();
  const pictureSrc = await picture.getAttribute("src");
  const pictureDownload = await page.request.get(pictureSrc ?? "");
  expect(pictureDownload.ok()).toBeTruthy();
  const sent = createHash("sha256").update(Buffer.from(await pictureDownload.body()).toString("base64")).digest("hex").slice(0, 16);
  expect(sent).not.toBe(firstDigest);
  const prompt = loggedPrompts(workspaceId, "A red canoe beside the dock.");
  expect(prompt).toContain(`Attached image: ${sent}`);
  expect(prompt).not.toContain(`Attached image: ${firstDigest}`);
  expect(prompt).toContain("Photo file: red-canoe.png");
  expect(prompt).not.toContain("blue-puppy.png");
  expect(prompt).not.toContain("library-leaf");
});

async function photoStart(
  page: Page,
  input: { note: string; fileName: string; buffer: Buffer },
): Promise<{ digest: string }> {
  await page.getByRole("button", { name: "Start from my photo" }).click();
  await expect(page.getByRole("region", { name: "Start from my photo" })).toBeVisible();
  await page.getByLabel("Note (optional)").fill(input.note);
  await page.getByRole("button", { name: /fantastic_nature-now|@dave\.grows/ }).click();
  await page.getByLabel("Upload a photo").setInputFiles({
    name: input.fileName,
    mimeType: "image/png",
    buffer: input.buffer,
  });
  const uploaded = page.locator(`img[alt="Selected photo"][title="${input.fileName}"]`);
  await expect(uploaded).toBeVisible({ timeout: 60_000 });
  await expect(uploaded).toHaveAttribute("src", /\/object\/sign\//);
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const alt = await page.getByRole("textbox", { name: "Alt text", exact: true }).inputValue();
  const picture = page.getByRole("img", { name: alt });
  await expect(picture).toBeVisible();
  const src = await picture.getAttribute("src");
  const downloaded = await page.request.get(src ?? "");
  expect(downloaded.ok()).toBeTruthy();
  const body = Buffer.from(await downloaded.body());
  expect(body[0]).toBe(0xff);
  return { digest: createHash("sha256").update(body.toString("base64")).digest("hex").slice(0, 16) };
}

function loggedPrompts(workspaceId: string, note: string) {
  const literal = note.replaceAll("'", "''");
  return query(
    `select prompt from public.generations where workspace_id = '${workspaceId}' and prompt like '%${literal}%' order by created_at`,
  );
}

function query(sql: string) {
  const args = ["supabase", "db", "query", "--output-format", "json"];
  if (process.env.SUPABASE_STACK) args.push("--stack", process.env.SUPABASE_STACK);
  args.push(sql);
  return execFileSync("npx", args, {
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
