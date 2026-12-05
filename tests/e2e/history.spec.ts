import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";

test.use({ video: "on" });

test("history lists this post newest first, with the brief, the model, the cost, and a signed picture", async ({
  page,
}) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-history-${stamp}@example.com`;
  const workspace = `Playwright history ${stamp}`;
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
  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();

  await setPostFixture(page, "ok");
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();

  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  await expect(page.getByText("1 post · $0.06 spent")).toBeVisible();
  await expect(page.getByRole("button", { name: /Homemade gift/ })).toBeVisible();
  await expect(page.getByText("anthropic/claude-opus-5.5").first()).toBeVisible();
  await expect(page.getByText("openai/gpt-image-2.6-sunburst").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Redo/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Make the post" })).toHaveCount(0);
  await expect(page.getByText("OpenRouter")).toHaveCount(0);

  await page.getByLabel("Search posts").fill("no such post");
  await expect(page.getByText("No posts match. Try another word.")).toBeVisible();
  await page.getByLabel("Search posts").fill("");
  await page.getByRole("button", { name: "Not finished" }).click();
  await expect(page.getByText("No posts match. Try another word.")).toBeVisible();
  await page.getByRole("button", { name: "All", exact: true }).click();

  await page.getByRole("button", { name: /Homemade gift/ }).click();
  const open = page.getByRole("region", { name: "Homemade gift" });
  await expect(open.getByText("A homemade gift feels personal, and hot sauce is funny.", { exact: true })).toBeVisible();
  await expect(open.getByText("Wear gloves when you bottle the hot sauce.", { exact: true })).toBeVisible();
  await expect(open.getByText("Follow this brief:")).toBeVisible();
  await expect(open.getByText("This page only reads what was already made.")).toBeVisible();
  await expect(open.getByText("Logged total")).toBeVisible();
  await expect(open.getByText(/OpenRouter id gen-txt/)).toBeVisible();
  await expect(open.getByText(/OpenRouter id gen-img/)).toBeVisible();
  await expect(page.getByRole("banner").getByText("$0.06 of $5.00").first()).toBeVisible();
  const picture = page.getByRole("img", { name: "A jar of red sauce on a wooden table." });
  await expect(picture).toBeVisible();
  const src = await picture.getAttribute("src");
  expect(src).toContain("/object/sign/post-draft-images/");
  expect(src).toContain("token=");
  expect(src).not.toContain("/object/public/");
  await page.screenshot({ path: `${artifacts}/history-desktop.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${artifacts}/history-phone.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto("/draft");
  await setPostFixture(page, "redo");
  await page.getByRole("button", { name: "Redo caption · up to $0.18" }).click();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(
    "A second take, still about the hot sauce.",
  );
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByText("1 post · $0.08 spent")).toBeVisible();
  await expect(page.getByRole("banner").getByText("$0.08 of $5.00").first()).toBeVisible();
  await page.getByRole("button", { name: /Homemade gift/ }).click();
  const again = page.getByRole("region", { name: "Homemade gift" });
  await expect(again.getByText("A second take, still about the hot sauce.", { exact: true })).toBeVisible();
  await expect(again.getByText("Earlier caption for @dave.grows on Instagram")).toBeVisible();
  await expect(again.getByText("Wear gloves when you bottle the hot sauce.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Redo/ })).toHaveCount(0);
  await page.screenshot({ path: `${artifacts}/history-earlier-take.png`, fullPage: true });

  const video = page.video();
  await page.close();
  if (video) await video.saveAs(`${artifacts}/history.webm`);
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
