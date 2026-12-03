import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

const invited = "playwright-invited@example.com";
const stranger = "playwright-stranger@example.com";
const workspace = "Playwright room";

test("an invited email signs in and an uninvited email is refused", async ({ page }) => {
  execFileSync(process.execPath, ["scripts/invite.mjs", invited, "--workspace", workspace], {
    stdio: "inherit",
    env: process.env,
  });

  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(stranger);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("status")).toContainText("isn't on the invite list");
  await expect(page.getByRole("heading", { name: "Your workspaces" })).toHaveCount(0);

  const requestedAt = Date.now();
  await page.getByLabel("Email").fill(invited);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");

  const link = await magicLink(invited, requestedAt);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: workspace })).toBeVisible();
  await expect(page.getByText(`Signed in as ${invited}`)).toBeVisible();

  await page.getByLabel("Ask a model").fill("Say hello in one sentence");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("monthly cap is $0")).toBeVisible();
});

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
