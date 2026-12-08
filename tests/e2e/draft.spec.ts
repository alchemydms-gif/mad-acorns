import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";

test.use({ video: "on" });

test("make the post shows the caption and the picture, and the cap blocks with a plain message", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-draft-${stamp}@example.com`;
  const workspace = `Playwright draft ${stamp}`;
  invite(email, ["--workspace", workspace]);
  await raiseCap(workspace);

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
  await expect(page.getByText("Up to $0.33 per version")).toBeVisible();
  const make = page.getByRole("button", { name: "Make the post" });
  await expect(make).toBeEnabled();

  await setPostFixture(page, "cap");
  await make.click();
  await expect(page.getByRole("alert").filter({ hasText: "This would go over the monthly budget." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();
  await expect(page.getByText("OpenRouter")).toHaveCount(0);
  await expect(page.getByText("claude")).toHaveCount(0);
  await page.screenshot({ path: `${artifacts}/draft-cap.png`, fullPage: true });

  await setPostFixture(page, "ok");
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "Wear gloves when you bottle the hot sauce.",
  );
  await expect(page.getByText("#hotsauce")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A jar of red sauce on a wooden table.",
  );
  await expect(page.getByRole("img", { name: "A jar of red sauce on a wooden table." })).toBeVisible();
  await expect(page.getByText("Picture shape 4:5")).toBeVisible();
  await expect(page.getByText("Nothing is posted.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Redo image · up to $0.152" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Redo caption · up to $0.18" })).toBeVisible();
  await expect(page.getByText("may no longer match")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Redo both · up to $0.335" })).toHaveCount(0);
  await expect(page.getByText("OpenRouter")).toHaveCount(0);
  await page.screenshot({ path: `${artifacts}/draft-review.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${artifacts}/draft-review-mobile.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });

  await setPostFixture(page, "redo");
  await page.getByRole("button", { name: "Redo caption · up to $0.18" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "A second take, still about the hot sauce.",
  );
  await expect(page.getByText("#secondtake")).toBeVisible();
  await expect(page.getByText("#hotsauce")).toHaveCount(0);
  await expect(page.getByRole("img", { name: "The same jar, seen again." })).toBeVisible();
  await expect(page.getByText("This caption was rewritten, so the picture may no longer match it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Redo both · up to $0.335" })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/draft-redo-caption.png`, fullPage: true });

  await page.getByRole("button", { name: "Redo both · up to $0.335" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const review = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(review.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "A second take, still about the hot sauce.",
  );
  await expect(review.getByText("may no longer match")).toHaveCount(0);
  await review.getByText("Prompt sent for the picture").click();
  await expect(review.getByText("render exactly this and no other words: Forge")).toBeVisible();
  await expect(review.getByText("a jar of hot sauce")).toBeVisible();
  await expect(review.locator("pre", { hasText: "stone ledge" }).first()).toBeVisible();
  await expect(review.getByText("Aspect ratio: 4:5")).toHaveCount(1);
  await expect(review.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A glass jar of red sauce on a stone ledge.",
  );
  await page.screenshot({ path: `${artifacts}/draft-redo-both.png`, fullPage: true });
  await page.screenshot({ path: `${artifacts}/alt-text-after-redo-both.png`, fullPage: true });

  await setPostFixture(page, "ok");
  await page.getByRole("button", { name: "Redo image · up to $0.152" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "A second take, still about the hot sauce.",
  );
  await expect(page.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A glass jar of red sauce on a windowsill in morning light.",
  );
  await expect(page.getByRole("img", { name: "A glass jar of red sauce on a windowsill in morning light." })).toBeVisible();
  const redone = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await redone.getByText("Prompt sent for the picture").click();
  await expect(redone.locator("pre", { hasText: "windowsill" }).first()).toBeVisible();
  await expect(redone.locator("pre", { hasText: "stone ledge" })).toHaveCount(0);
  await expect(redone.getByText("render exactly this and no other words: Forge")).toBeVisible();
  await expect(redone.getByText("Aspect ratio: 4:5")).toHaveCount(1);
  await page.screenshot({ path: `${artifacts}/draft-redo-image.png`, fullPage: true });

  await setPostFixture(page, "cap");
  await page.getByRole("button", { name: "Redo caption · up to $0.18" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This would go over the monthly budget." })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "A second take, still about the hot sauce.",
  );
  await expect(page.getByRole("img", { name: "A glass jar of red sauce on a windowsill in morning light." })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/draft-redo-cap.png`, fullPage: true });

  await page.getByRole("link", { name: "Change the brief" }).click();
  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Review the draft" })).toBeVisible();

  const video = page.video();
  await page.close();
  if (video) await video.saveAs(`${artifacts}/draft-review.webm`);
});

test("redo both is offered only on the first handle", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-redo-both-${stamp}@example.com`;
  const workspace = `Playwright redo both ${stamp}`;
  invite(email, ["--workspace", workspace]);
  await raiseCap(workspace);

  await signIn(page, email);
  await page.getByRole("link", { name: "Handles" }).click();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("@dave.grows");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@dave.grows" })).toBeVisible();
  await add.getByLabel("Platform").selectOption("X");
  await add.getByLabel("Handle or page name").fill("@dave.writes");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@dave.writes" })).toBeVisible();

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await page.getByRole("button", { name: "Use this" }).first().click();
  const grows = page.getByRole("button", { name: "@dave.grows" });
  const writes = page.getByRole("button", { name: "@dave.writes" });
  await grows.click();
  await expect(grows).toHaveAttribute("aria-pressed", "true");
  await writes.click();
  await expect(writes).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();

  await setPostFixture(page, "ok");
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Redo both · up to $0.335" })).toHaveCount(0);

  await setPostFixture(page, "redo");
  await page.getByRole("button", { name: "Redo caption · up to $0.18" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "A second take, still about the hot sauce.",
  );
  await expect(page.getByText("This caption was rewritten, so the picture may no longer match it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Redo both · up to $0.335" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Redo caption · up to $0.18" })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/redo-both-first-handle.png`, fullPage: true });

  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "Wear gloves when you bottle the hot sauce.",
  );
  await expect(page.getByRole("button", { name: "Redo both · up to $0.335" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Redo caption · up to $0.18" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy caption" })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/redo-both-second-handle.png`, fullPage: true });

  await tabs.nth(0).click();
  await expect(page.getByRole("button", { name: "Redo both · up to $0.335" })).toHaveCount(1);
  await page.getByRole("button", { name: "Redo both · up to $0.335" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "A second take, still about the hot sauce.",
  );
  await expect(page.getByText("may no longer match")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Redo both · up to $0.335" })).toHaveCount(0);

  const video = page.video();
  await page.close();
  if (video) await video.saveAs(`${artifacts}/redo-both-first-handle.webm`);
});

function raiseCap(name: string) {
  const literal = `'${name.replaceAll("'", "''")}'`;
  const sql = `update public.workspaces set monthly_spend_cap_usd = 5 where name = ${literal} returning id`;
  const out = execFileSync("npx", ["supabase", "db", "query", "--output-format", "json", sql], {
    encoding: "utf8",
    env: process.env,
  });
  // The CLI may print more than one JSON object. The updated row's id is enough.
  const ids = out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
  if (ids.length < 1) throw new Error("Could not raise the cap.");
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
