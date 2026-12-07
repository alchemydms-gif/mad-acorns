import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";

test.use({ video: "on" });

test("change with my notes edits the picture, retries once, and can go back a version", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-notes-${stamp}@example.com`;
  const workspace = `Playwright notes ${stamp}`;
  invite(email, ["--workspace", workspace]);
  raiseCap(workspace);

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
  await setPostFixture(page, "ok");
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();

  const draft = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(draft.getByLabel("Change with my notes")).toBeVisible();
  await expect(draft.getByRole("button", { name: "Change with my notes · up to $0.180" })).toBeVisible();
  await expect(draft.getByRole("button", { name: "Precise edit · up to $0.167" })).toBeVisible();
  await expect(draft.getByText("This edit will use FLUX. This picture was made with GPT Image.")).toBeVisible();
  await expect(draft.getByText("Edited with FLUX.")).toHaveCount(0);
  await expect(draft.getByText("Picture shape 4:5")).toBeVisible();
  await draft.getByLabel("Change with my notes").fill("make the jar blue");
  await expect(draft.getByLabel("Change with my notes")).toHaveValue("make the jar blue");
  await page.screenshot({ path: `${artifacts}/notes-edit-box.png`, fullPage: true });

  await setPostFixture(page, "edit-refuse");
  await draft.getByRole("button", { name: "Change with my notes · up to $0.180" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const retried = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(retried.getByText("FLUX declined this edit, so GPT Image made it.")).toBeVisible();
  await expect(retried.getByText("This edit will use FLUX. This picture was made with GPT Image.")).toBeVisible();
  await expect(retried.getByText("Edited with FLUX. The original was made with GPT Image.")).toHaveCount(0);
  await expect(retried.getByText("Version 2 of 2")).toBeVisible();
  await expect(retried.getByRole("button", { name: "Try a precise edit" })).toHaveCount(0);
  await expect(retried.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A blue glass jar of hot sauce on a wooden table.",
  );
  await retried.getByText("Prompt sent for the picture").click();
  await expect(retried.getByText("make the jar blue").first()).toBeVisible();
  await expect(retried.getByText("Aspect ratio: 4:5")).toHaveCount(1);
  await page.screenshot({ path: `${artifacts}/notes-retry-and-versions.png`, fullPage: true });
  await page.screenshot({ path: `${artifacts}/alt-text-after-edit.png`, fullPage: true });

  const picture = retried.locator("img").first();
  const latestSrc = await picture.getAttribute("src");
  expect(latestSrc).toBeTruthy();
  await retried.getByRole("button", { name: "Back" }).click();
  await expect(retried.getByText("Version 1 of 2")).toBeVisible();
  await expect(retried.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A jar of red sauce on a wooden table.",
  );
  await expect(picture).not.toHaveAttribute("src", latestSrc ?? "");
  await expect(retried.getByRole("link", { name: "Open picture" })).not.toHaveAttribute("href", latestSrc ?? "");
  const earlierSrc = await picture.getAttribute("src");
  await expect(retried.getByRole("link", { name: "Open picture" })).toHaveAttribute("href", earlierSrc ?? "");
  await retried.getByRole("button", { name: "Use this version" }).click();
  await expect(retried.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A blue glass jar of hot sauce on a wooden table.",
  );
  await retried.getByRole("button", { name: "Back" }).click();
  await expect(retried.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A jar of red sauce on a wooden table.",
  );
  await page.screenshot({ path: `${artifacts}/notes-version-back.png`, fullPage: true });
  await page.screenshot({ path: `${artifacts}/alt-text-version-back.png`, fullPage: true });

  await setPostFixture(page, "ok");
  await retried.getByLabel("Change with my notes").fill("keep the lid on");
  await retried.getByRole("button", { name: "Precise edit · up to $0.167" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const precise = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(precise.getByText("Version 3 of 3")).toBeVisible();
  await expect(precise.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A glass jar of hot sauce with the lid on, on a wooden table.",
  );
  await precise.getByText("Prompt sent for the picture").click();
  await expect(precise.getByText("keep the lid on").first()).toBeVisible();
  await expect(precise.getByText("Aspect ratio: 4:5")).toHaveCount(1);
  await expect(precise.getByText("FLUX declined this edit, so GPT Image made it.")).toHaveCount(0);

  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  const href = await page.getByRole("link", { name: "Open in draft" }).getAttribute("href");
  expect(href).toMatch(/^\/draft\/[0-9a-f-]{36}$/i);
  await page.getByRole("link", { name: "Open in draft" }).click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  const reopened = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(reopened.getByText("This is a saved post.")).toBeVisible();
  await expect(reopened.getByText("Version 3 of 3")).toBeVisible();
  await reopened.getByLabel("Change with my notes").fill("add a blue ribbon");
  await reopened.getByRole("button", { name: "Change with my notes · up to $0.180" }).click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  const stayed = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(stayed.getByText("Version 4 of 4")).toBeVisible();
  await stayed.getByText("Prompt sent for the picture").click();
  await expect(stayed.getByText("add a blue ribbon").first()).toBeVisible();
  await expect(stayed.getByText("Aspect ratio: 4:5")).toHaveCount(1);
  await expect(stayed.getByText("Edited with FLUX.")).toBeVisible();
  await expect(stayed.getByText("This edit will use FLUX.")).toHaveCount(0);
  await expect(stayed.locator("#alt")).toHaveValue("A glass jar of hot sauce with a blue ribbon on a wooden table.");
  await page.screenshot({ path: `${artifacts}/notes-reopened-draft.png`, fullPage: true });

  await setPostFixture(page, "alt-fail");
  await stayed.getByLabel("Change with my notes").fill("add a spoon");
  await stayed.getByRole("button", { name: "Precise edit · up to $0.167" }).click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  const kept = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(kept.getByText("Version 5 of 5")).toBeVisible();
  await expect(kept.locator("#alt")).toHaveValue("A glass jar of hot sauce with a blue ribbon on a wooden table.");
  await expect(kept.getByText("Alt text may be out of date.")).toBeVisible();
  await page.screenshot({ path: `${artifacts}/alt-text-stale.png`, fullPage: true });

  await setPostFixture(page, "ok");
  await kept.getByRole("button", { name: "Rewrite alt text · up to $0.001" }).click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  const rewritten = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(rewritten.getByText("Version 5 of 5")).toBeVisible();
  await expect(rewritten.locator("#alt")).toHaveValue("A glass jar of hot sauce on a wooden table, seen up close.");
  await expect(rewritten.getByText("Alt text may be out of date.")).toHaveCount(0);

  const draftId = href?.slice("/draft/".length) ?? "";
  const count = dbQuery(
    `select count(*)::text as pictures from public.post_draft_pictures where post_draft_id = '${draftId}'`,
  );
  expect(count).toContain("4");

  const video = page.video();
  await page.close();
  if (video) await video.saveAs(`${artifacts}/picture-notes.webm`);
});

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

function dbQuery(sql: string) {
  return execFileSync("npx", ["supabase", "db", "query", "--output-format", "json", sql], {
    encoding: "utf8",
    env: process.env,
  });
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
