import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";

test.use({ video: "on" });

test("Use this version is still selected after a refresh", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-choice-${stamp}@example.com`;
  const workspace = `Playwright choice ${stamp}`;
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
  await draft.getByLabel("Change with my notes").fill("make the jar blue");
  await draft.getByRole("button", { name: "Change with my notes · up to $0.180" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const edited = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(edited.getByText("Version 2 of 2")).toBeVisible();
  await expect(edited.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A blue glass jar of hot sauce on a wooden table.",
  );
  const latestSrc = await edited.locator("img").first().getAttribute("src");
  expect(latestSrc).toBeTruthy();

  await edited.getByRole("button", { name: "Use this version" }).click();
  await expect(edited.getByText("Version 1 of 2")).toBeVisible();
  await expect(edited.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A jar of red sauce on a wooden table.",
  );
  const chosenSrc = await edited.locator("img").first().getAttribute("src");
  expect(pictureFile(chosenSrc)).toBe("picture.png");
  expect(pictureFile(chosenSrc)).not.toBe(pictureFile(latestSrc));
  await expect(edited.getByRole("link", { name: "Open picture" })).toHaveAttribute("href", chosenSrc ?? "");
  await page.screenshot({ path: `${artifacts}/chosen-picture-saved.png`, fullPage: true });

  const kind = dbQuery(
    `select d.chosen_picture_kind from public.post_drafts d join public.workspaces w on w.id = d.workspace_id where w.name = '${workspace.replaceAll("'", "''")}'`,
  );
  expect(kind).toContain("original");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  const reloaded = page.locator("main").filter({ has: page.getByRole("heading", { name: "Review the draft" }) });
  await expect(reloaded.getByText("Version 1 of 2")).toBeVisible();
  await expect(reloaded.getByRole("textbox", { name: "Alt text", exact: true })).toHaveValue(
    "A jar of red sauce on a wooden table.",
  );
  const reloadedSrc = await reloaded.locator("img").first().getAttribute("src");
  expect(pictureFile(reloadedSrc)).toBe("picture.png");
  await expect(reloaded.getByRole("link", { name: "Open picture" })).toHaveAttribute("href", reloadedSrc ?? "");
  await page.screenshot({ path: `${artifacts}/chosen-picture-reloaded.png`, fullPage: true });

  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  await page.getByRole("button", { name: /Homemade gift/ }).click();
  const open = page.getByRole("region", { name: "Homemade gift" });
  const historyPicture = open.locator("img.max-h-\\[620px\\]");
  await expect(historyPicture).toHaveAttribute("alt", "A jar of red sauce on a wooden table.");
  const historySrc = await historyPicture.getAttribute("src");
  expect(pictureFile(historySrc)).toBe("picture.png");
  await expect(open.getByRole("link", { name: "Open picture" })).toHaveAttribute("href", historySrc ?? "");
  const earlierSrc = await open.getByRole("img", { name: "Earlier picture" }).getAttribute("src");
  expect(pictureFile(earlierSrc)).not.toBe("picture.png");
  await page.screenshot({ path: `${artifacts}/chosen-picture-history.png`, fullPage: true });

  const video = page.video();
  await page.close();
  if (video) await video.saveAs(`${artifacts}/chosen-picture.webm`);
});

function pictureFile(src: string | null): string {
  if (!src) return "";
  const path = new URL(src).pathname;
  return path.split("/").pop() ?? "";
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
