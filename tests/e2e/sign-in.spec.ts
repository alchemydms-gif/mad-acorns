import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";

const invited = "playwright-invited@example.com";
const stranger = "playwright-stranger@example.com";
const workspace = "Playwright room";

test("an invited email signs in and a stranger sees the same check-your-email message", async ({
  page,
}) => {
  invite(invited, ["--workspace", workspace]);

  await page.goto("/sign-in");
  const strangerAt = Date.now();
  await page.getByLabel("Email").fill(stranger);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expectCheckYourEmail(page, stranger);
  await expect(page.getByText("isn't on the invite list")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Which workspace?" })).toHaveCount(0);
  await expect.poll(async () => inboxCount(stranger, strangerAt), { timeout: 2_500 }).toBe(0);

  await page.getByRole("link", { name: "Use a different email" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  const requestedAt = Date.now();
  await page.getByLabel("Email").fill(invited);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expectCheckYourEmail(page, invited);

  const link = await magicLink(invited, requestedAt);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Which workspace?" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Try a generation" })).toBeVisible();
  await expect(page.locator("header").getByText(workspace, { exact: true })).toBeVisible();

  await page.getByLabel("Ask a model").fill("Say hello in one sentence");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("monthly cap is $0")).toBeVisible();
});

test("a person with two workspaces picks one, and one workspace would skip that screen", async ({
  page,
}) => {
  const email = "playwright-two@example.com";
  invite(email, ["--workspace", "Playwright garden"]);
  const otherId = invite("playwright-other@example.com", ["--workspace", "Playwright kitchen"]);
  invite(email, ["--join", otherId, "--role", "member"]);

  await page.goto("/sign-in");
  const requestedAt = Date.now();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  const link = await magicLink(email, requestedAt);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Which workspace?" })).toBeVisible();
  await page.getByRole("button", { name: "Choose Playwright garden" }).click();
  await expect(page.getByRole("heading", { name: "Try a generation" })).toBeVisible();
  await expect(page.locator("header").getByText("Playwright garden", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Switch workspace, current Playwright garden" }).click();
  await expect(page.getByRole("heading", { name: "Which workspace?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose Playwright kitchen" })).toBeVisible();
  await page.getByRole("button", { name: "Choose Playwright kitchen" }).click();
  await expect(page.locator("header").getByText("Playwright kitchen", { exact: true })).toBeVisible();
});

function checkYourEmailSentence(email: string) {
  return `If ${email} is on the invite list, a sign-in link is on its way. It works once and expires in an hour.`;
}

/**
 * The sentence must be the status region. Next.js dev tools add a second
 * role="status" ("Rendering...") while a route or server action is in flight,
 * so the check is the region that contains this sentence.
 */
async function expectCheckYourEmail(page: Page, email: string) {
  const message = checkYourEmailSentence(email);
  await expect(page.getByRole("status").filter({ hasText: message })).toHaveText(message);
}

function invite(email: string, args: string[]) {
  const output = execFileSync(process.execPath, ["scripts/invite.mjs", email, ...args], {
    encoding: "utf8",
    env: process.env,
  });
  const found = output.match(/Workspace ([0-9a-f-]{36})/i);
  if (!found) throw new Error(output);
  return found[1];
}

async function inboxCount(email: string, since: number) {
  const inbox = process.env.MAILPIT_URL;
  if (!inbox) throw new Error("Set MAILPIT_URL from `npx supabase status --env`.");
  const response = await fetch(`${inbox}/api/v1/messages`);
  if (!response.ok) return -1;
  const payload = (await response.json()) as {
    messages?: { Created: string; To?: { Address: string }[] }[];
  };
  return (payload.messages ?? []).filter(
    (message) =>
      Date.parse(message.Created) >= since - 5_000 &&
      message.To?.some((to) => to.Address.toLowerCase() === email),
  ).length;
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
