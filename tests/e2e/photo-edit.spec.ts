import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

const artifacts = "/opt/cursor/artifacts";

test.use({ video: "on" });

test("Start from my photo can be edited, then put back, with no new caption", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-photo-edit-${stamp}@example.com`;
  const workspace = `Playwright photo edit ${stamp}`;
  invite(email, ["--workspace", workspace]);
  const workspaceId = raiseCap(workspace);
  const large = await sharp({
    create: { width: 1800, height: 1200, channels: 3, background: { r: 30, g: 140, b: 70 } },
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
  await page.getByRole("button", { name: "Start from my photo" }).click();
  await expect(page.getByRole("region", { name: "Start from my photo" })).toBeVisible();
  await page.getByLabel("Note (optional)").fill("Cute little puppy I saw this morning.");
  await page.getByRole("button", { name: "@dave.grows Instagram" }).click();
  await setPostFixture(page, "ok");
  await page.getByLabel("Upload a photo").setInputFiles({
    name: "garden.jpg",
    mimeType: "image/jpeg",
    buffer: large,
  });
  await expect(page.locator('img[alt="Selected photo"][title="garden.jpg"]')).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Make the post" }).click();

  const draft = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(draft.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(draft.getByText("Version 1 of 1 · Your photo")).toBeVisible();
  await expect(draft.getByRole("button", { name: /Redo image/ })).toHaveCount(0);
  await expect(draft.getByRole("button", { name: "Back to my original photo" })).toHaveCount(0);
  await expect(draft.getByLabel("Change with my notes")).toBeVisible();
  await expect(draft.getByRole("button", { name: "Change with my notes · up to $0.180" })).toBeVisible();
  await expect(draft.getByRole("button", { name: "Precise edit · up to $0.167" })).toBeVisible();
  const caption = "The backyard tomatoes are ready to bottle.";
  await expect(draft.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(caption);
  await expect(draft.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue("A small puppy on a wooden desk.");
  const before = draft.getByRole("img", { name: "A small puppy on a wooden desk." });
  await expect(before).toBeVisible();
  const beforeSrc = (await before.getAttribute("src")) ?? "";
  const beforeFile = await page.request.get(beforeSrc);
  expect(beforeFile.ok()).toBeTruthy();
  const beforeBody = Buffer.from(await beforeFile.body());
  expect(beforeBody[0]).toBe(0xff);
  expect(beforeBody[1]).toBe(0xd8);

  await draft.getByLabel("Change with my notes").fill("make the jar blue");
  await draft.getByRole("button", { name: "Change with my notes · up to $0.180" }).click();
  await expect(draft.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(draft.getByText("Version 2 of 2")).toBeVisible();
  await expect(draft.getByText("Edited with FLUX.")).toBeVisible();
  await expect(draft.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(caption);
  await expect(draft.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A blue glass jar of hot sauce on a wooden table.",
  );
  await expect(draft.getByRole("button", { name: "Back to my original photo" })).toBeVisible();
  await expect(draft.getByRole("button", { name: /Redo image/ })).toHaveCount(0);
  await expect(draft.getByRole("button", { name: "Change with my notes · up to $0.180" })).toBeVisible();
  await expect(draft.getByRole("button", { name: "Precise edit · up to $0.167" })).toBeVisible();
  const edited = draft.getByRole("img", { name: "A blue glass jar of hot sauce on a wooden table." });
  await expect(edited).toBeVisible();
  const editedSrc = (await edited.getAttribute("src")) ?? "";
  expect(editedSrc.split("?")[0]).not.toBe(beforeSrc.split("?")[0]);

  await page.setViewportSize({ width: 390, height: 844 });
  await draft.getByRole("button", { name: "Back to my original photo" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${artifacts}/photo-edit-phone.png`, fullPage: true });

  await draft.getByRole("button", { name: "Back to my original photo" }).click();
  await expect(draft.getByText("Version 1 of 2 · Your photo")).toBeVisible();
  await expect(draft.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(caption);
  await expect(draft.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue("A small puppy on a wooden desk.");
  await expect(draft.getByRole("button", { name: "Back to my original photo" })).toBeVisible();
  const restored = draft.getByRole("img", { name: "A small puppy on a wooden desk." });
  await expect(restored).toBeVisible();
  const restoredSrc = (await restored.getAttribute("src")) ?? "";
  expect(restoredSrc.split("?")[0]).toBe(beforeSrc.split("?")[0]);
  const restoredFile = await page.request.get(restoredSrc);
  expect(restoredFile.ok()).toBeTruthy();
  const restoredBody = Buffer.from(await restoredFile.body());
  expect(restoredBody[0]).toBe(0xff);
  expect(restoredBody[1]).toBe(0xd8);
  await page.screenshot({ path: `${artifacts}/photo-edit-restored-phone.png`, fullPage: true });

  const calls = query(
    `select 'PHOTO_EDIT image=' || count(*) filter (where image_count is not null) || ' vision=' || count(*) filter (where model_id = 'anthropic/claude-sonnet-5.5') || ' flux=' || count(*) filter (where model_id = 'black-forest-labs/flux-3-1-image') from public.generations where workspace_id = '${workspaceId}'`,
  );
  expect(calls).toContain("PHOTO_EDIT image=1");
  expect(calls).toContain("vision=1");
  expect(calls).toContain("flux=1");
  const originals = query(
    `select 'ORIGINALS=' || count(*) from public.post_photo_originals where workspace_id = '${workspaceId}'`,
  );
  expect(originals).toContain("ORIGINALS=1");
  const choice = query(
    `select 'CHOICE=' || chosen_picture_kind || ' PICTURES=' || (select count(*) from public.post_draft_pictures where post_draft_id = post_drafts.id) from public.post_drafts where workspace_id = '${workspaceId}'`,
  );
  expect(choice).toContain("CHOICE=original");
  expect(choice).toContain("PICTURES=1");

  const video = page.video();
  await page.close();
  if (video) await video.saveAs(`${artifacts}/photo-edit.webm`);
});

function query(sql: string) {
  const args = ["supabase", "db", "query", "--output-format", "json"];
  if (process.env.SUPABASE_STACK) args.push("--stack", process.env.SUPABASE_STACK);
  args.push(sql);
  return execFileSync("npx", args, { encoding: "utf8", env: process.env });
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
        .sort((left, right) => Date.parse(right.Created) - Date.parse(left.Created))[0];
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
