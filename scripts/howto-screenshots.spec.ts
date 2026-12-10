// Phone screenshots for the How-to page.
// Needs local Supabase (the same env as `npm run test:e2e`):
//   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
//   SUPABASE_SERVICE_ROLE_KEY, and MAILPIT_URL.
// The dev server started by playwright.howto.config.ts uses the test stand-ins,
// so this does not call OpenRouter and does not spend money.
// Run: npm run howto:screenshots

import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { HOW_TO_SHOT, howToImageSrcs } from "../src/lib/how-to";

const outDir = join(process.cwd(), "public/how-to");

test("capture practice screens for the how-to", async ({ page }) => {
  test.setTimeout(240_000);
  if (!process.env.MAILPIT_URL) throw new Error("Set MAILPIT_URL from `npx supabase status --env`.");
  mkdirSync(outDir, { recursive: true });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      writable: true,
      value: () => Promise.resolve(),
    });
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      writable: true,
      value: () => true,
    });
  });

  const stamp = Date.now();
  const email = `howto-shots-${stamp}@example.com`;
  const workspace = "Picnic notes";
  invite(email, ["--workspace", workspace]);
  const otherId = invite(`howto-other-${stamp}@example.com`, ["--workspace", "Canoe club"]);
  invite(email, ["--join", otherId, "--role", "member"]);
  raiseCap(workspace);
  raiseCap("Canoe club");

  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await shot(page, "sign-in");

  await signIn(page, email);
  await expect(page.getByRole("heading", { name: "Which workspace?" })).toBeVisible();
  await shot(page, "workspaces");
  await page.getByRole("button", { name: `Choose ${workspace}` }).click();
  await expect(page.getByRole("heading", { name: "What's on your mind?" })).toBeVisible();
  await page.getByRole("button", { name: "Start from my photo" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Show me ideas" })).toBeVisible();
  await expect(page.getByRole("button", { name: "I've got nothing, inspire me" })).toBeVisible();
  await shot(page, "new-post");

  await page.getByRole("link", { name: "Handles" }).click();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("X");
  await add.getByLabel("Handle or page name").fill("@picnic.pixies");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@picnic.pixies" })).toBeVisible();
  await page.getByLabel("Examples").fill("The picnic was perfect. Pass the lemonade.");
  const profile = page.getByRole("form", { name: "Handle profile" });
  await profile.getByText("More (optional): who it's for, words to avoid").click();
  await profile.getByLabel("Words to avoid").fill("synergy");
  await profile.getByRole("button", { name: "Add", exact: true }).click();
  await expect(profile.getByRole("button", { name: "Remove synergy" })).toBeVisible();
  await profile.getByRole("button", { name: "Save", exact: true }).click();
  await expect(profile.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.getByRole("heading", { name: "Learn it from examples" }).scrollIntoViewIfNeeded();
  await shot(page, "handles");

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await expect(page.getByRole("heading", { name: "A few ideas to get you going" })).toBeVisible();
  await shot(page, "ideas");
  await page.getByRole("button", { name: "Use this" }).first().click();
  await expect(page.getByRole("heading", { name: "Which accounts is this for?" })).toBeVisible();
  await page.getByRole("button", { name: /@picnic\.pixies/ }).click();
  await shot(page, "shape");
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();
  await page.getByRole("radio", { name: "Make an AI picture" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("radio", { name: "Use my photo" })).toBeVisible();
  await shot(page, "picture-choice");
  await page.getByRole("button", { name: "Make the post" }).scrollIntoViewIfNeeded();
  await expect(page.getByText("Maximum cost")).toBeVisible();
  await shot(page, "brief");

  await setPostFixture(page, "ok");
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Share/ })).toBeEnabled({ timeout: 20_000 });
  await shot(page, "spend");
  await page.getByLabel("Change with my notes").scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: /Precise edit/ })).toBeVisible();
  await shot(page, "draft");
  await page.getByText("Hashtags", { exact: true }).scrollIntoViewIfNeeded();
  await expect(page.getByText("Hashtags", { exact: true })).toBeVisible();
  await shot(page, "caption");
  await page.getByText("How to post.", { exact: false }).last().scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Copy caption" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Post on X" })).toBeVisible();
  await shot(page, "posting");

  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  await expect(page.getByLabel("Search posts")).toBeVisible();
  await shot(page, "history");

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await expect(page.getByRole("button", { name: "Continue your last draft" })).toBeVisible();
  await shot(page, "continue");

  await page.getByRole("button", { name: "Start from my photo" }).click();
  const panel = page.getByRole("region", { name: "Start from my photo" });
  await expect(panel).toBeVisible();
  await panel.getByLabel("Note (optional)").fill("A blue picnic blanket.");
  await panel.getByRole("button", { name: /@picnic\.pixies/ }).click();
  await panel.scrollIntoViewIfNeeded();
  await shot(page, "photo-start");

  const photo = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 126, g: 176, b: 214 } },
  })
    .composite([
      {
        input: await sharp({
          create: { width: 800, height: 260, channels: 3, background: { r: 72, g: 140, b: 70 } },
        })
          .png()
          .toBuffer(),
        left: 0,
        top: 340,
      },
    ])
    .png()
    .toBuffer();
  await setPostFixture(page, "ok");
  await panel.getByLabel("Upload a photo").setInputFiles({
    name: "picnic-blanket.png",
    mimeType: "image/png",
    buffer: photo,
  });
  await expect(panel.locator('img[alt="Selected photo"]')).toBeVisible({ timeout: 60_000 });
  await panel.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await page.getByRole("button", { name: "Adjust photo" }).click();
  await expect(page.getByRole("button", { name: "Square 1:1" })).toBeVisible();
  await page.getByRole("group", { name: "Crop shape" }).scrollIntoViewIfNeeded();
  await shot(page, "adjust");

  const expected = howToImageSrcs().map((src) => src.slice("/how-to/".length)).sort();
  const files = readdirSync(outDir).filter((name) => name.endsWith(".webp")).sort();
  expect(files).toEqual(expected);
  let total = 0;
  for (const name of files) {
    const path = join(outDir, name);
    total += statSync(path).size;
    const meta = await sharp(path).metadata();
    expect(meta.width).toBe(HOW_TO_SHOT.width);
    expect(meta.height).toBe(HOW_TO_SHOT.height);
  }
  expect(total).toBeLessThan(2_000_000);
});

async function shot(page: Page, name: string) {
  await page.addStyleTag({
    content: "nextjs-portal, [data-nextjs-toast], [data-next-badge-root] { display: none !important; }",
  });
  const png = await page.screenshot({ type: "png", animations: "disabled" });
  const meta = await sharp(png).metadata();
  if (meta.width !== HOW_TO_SHOT.width || meta.height !== HOW_TO_SHOT.height) {
    throw new Error(`${name} is ${meta.width}x${meta.height}, expected ${HOW_TO_SHOT.width}x${HOW_TO_SHOT.height}`);
  }
  await sharp(png).webp({ quality: 60, effort: 6 }).toFile(join(outDir, `${name}.webp`));
}

function invite(email: string, args: string[]) {
  const output = execFileSync(process.execPath, ["scripts/invite.mjs", email, ...args], {
    encoding: "utf8",
    env: process.env,
  });
  const found = output.match(/Workspace ([0-9a-f-]{36})/i);
  if (!found?.[1]) throw new Error(output);
  return found[1];
}

function raiseCap(name: string) {
  const literal = `'${name.replaceAll("'", "''")}'`;
  const sql = `update public.workspaces set monthly_spend_cap_usd = 5 where name = ${literal} returning id`;
  const out = execFileSync("npx", ["supabase", "db", "query", "--output-format", "json", sql], {
    encoding: "utf8",
    env: process.env,
  });
  const ids = out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
  if (ids.length < 1) throw new Error("Could not raise the cap.");
}

async function setPostFixture(page: Page, value: string) {
  const urls = ["http://localhost:3000", "http://127.0.0.1:3000"];
  await page.context().addCookies(urls.map((url) => ({ name: "mad_acorns_post_fixture", value, url })));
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
        if (found?.[0]) return found[0].replace(/&amp;/g, "&");
      }
      last = `inbox ${messages.length}`;
    } else {
      last = `${response.status}`;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`No magic link for ${email} (${last}).`);
}
