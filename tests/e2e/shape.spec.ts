import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test.use({ video: "on" });

test("a signed-out visit to shaping returns to sign in", async ({ page }) => {
  await page.goto("/shape");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("use this walks the five screens and saves a brief", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-shape-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright shape ${stamp}`]);
  await signIn(page, email);

  await page.getByRole("link", { name: "Handles" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Handles" })).toBeVisible();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("@dave.grows");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@dave.grows" })).toBeVisible();
  await page.getByRole("button", { name: "Funny" }).click();
  const profile = page.getByRole("form", { name: "Handle profile" });
  await profile.getByRole("button", { name: "Save" }).click();
  await expect(profile.getByRole("status")).toHaveText("Saved.");

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await expect(page.getByRole("heading", { name: "A few ideas to get you going" })).toBeVisible();
  await page.getByRole("button", { name: "Use this" }).first().click();

  await expect(page.getByRole("heading", { name: "Which accounts is this for?" })).toBeVisible();
  await expect(page.getByText("Shape the post · 1 of 5")).toBeVisible();
  await expect(page.getByRole("button", { name: "New post", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "@dave.grows" }).click();
  await page.screenshot({ path: `${artifacts}/shape-handles.png`, fullPage: true });
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "What tone?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Funny" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Funny" })).toContainText("Default");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "What kind of post?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Short video" })).toBeDisabled();
  await page.getByRole("button", { name: "Suggest for me" }).click();
  await expect(page.getByText("Suggested from your idea and past posts.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Single image" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Single image" })).toContainText("Suggested");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "What should it look like?" })).toBeVisible();
  await page.getByRole("button", { name: "Suggest for me" }).click();
  await expect(page.getByRole("button", { name: "Phone-camera style" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Next", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Anything else?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Suggest for me" })).toHaveCount(0);
  await expect(page.getByText("Each version costs about $0.05")).toBeVisible();
  await page.getByRole("button", { name: "Just for fun" }).click();
  await page.getByLabel("The one thing people should take away").fill("Wear gloves.");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByLabel("Use your own photo").setInputFiles({ name: "kitchen.png", mimeType: "image/png", buffer: png });
  await expect(page.locator('img[alt="Selected photo"][title="kitchen.jpg"]')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${artifacts}/shape-details-mobile.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "See the brief" }).click();

  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Anything else?" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Brief saved" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Idea", exact: true })).toHaveValue("This year everyone's getting hot sauce.");
  await expect(page.getByRole("paragraph").filter({ hasText: /^Homemade gift$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Funny" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Calm" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("Post type")).toHaveValue("Single image");
  await expect(page.getByLabel("Look")).toHaveValue("Phone-camera style");
  await expect(page.getByLabel("Goal")).toHaveValue("Just for fun");
  await expect(page.getByLabel("Takeaway")).toHaveValue("Wear gloves.");
  await expect(page.getByLabel("Must include")).toHaveValue("Habaneros from the garden.");
  await expect(page.getByLabel("Call to action")).toHaveValue("Ask a question");
  await expect(page.getByRole("paragraph").filter({ hasText: /^this weekend$/ })).toBeVisible();
  await expect(page.locator('img[alt="Selected photo"][title="kitchen.jpg"]')).toBeVisible();
  await expect(page.getByRole("paragraph").filter({ hasText: /^2$/ })).toBeVisible();
  await expect(page.getByRole("paragraph").filter({ hasText: "Nothing learned yet. Uses a plain, friendly style." })).toBeVisible();
  await expect(page.getByText("Up to $0.66")).toBeVisible();
  await expect(page.getByText("Typically about")).toHaveCount(0);
  await expect(page.getByText("2 versions × (1 handle × caption + 1 image).")).toBeVisible();
  await expect(page.getByText("The maximum does not include a small rewrite")).toBeVisible();
  await expect(page.getByLabel("Angle")).toHaveValue("A homemade gift feels personal, and hot sauce is funny.");
  await expect(page.getByRole("button", { name: "Make the posts" })).toBeDisabled();
  await expect(page.getByText("Making the post comes in a later update.")).toHaveCount(0);
  await expect(page.getByText("This would go over the monthly budget.")).toBeVisible();
  await page.screenshot({ path: `${artifacts}/brief-checked.png`, fullPage: true });

  await page.getByRole("button", { name: "Back to the questions" }).click();
  await expect(page.getByRole("heading", { name: "Anything else?" })).toBeVisible();
  await expect(page.getByLabel("The one thing people should take away")).toHaveValue("Wear gloves.");

  const video = page.video();
  await page.close();
  if (video) await video.saveAs(`${artifacts}/shape-the-post.webm`);
});

test("the cap, a refusal, a provider error, and a bad reply each get a plain message", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-shape-errors-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright shape errors ${stamp}`]);
  await signIn(page, email);
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await page.getByRole("button", { name: "Use this" }).first().click();
  await expect(page.getByRole("heading", { name: "Which accounts is this for?" })).toBeVisible();

  await setFixture(page, "cap");
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This would go over the monthly budget." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Which accounts is this for?" })).toBeVisible();
  await page.screenshot({ path: `${artifacts}/shape-cap.png`, fullPage: true });

  await setFixture(page, "moderation");
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The model declined this." })).toBeVisible();
  await expect(page.getByText("Azure")).toHaveCount(0);
  await expect(page.getByText("claude")).toHaveCount(0);

  await setFixture(page, "provider");
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The brief didn't come back." })).toBeVisible();
  await expect(page.getByText("OpenRouter")).toHaveCount(0);

  await setFixture(page, "bad");
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The model didn't return a brief we could use." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Brief saved" })).toHaveCount(0);
  await expect(page.getByText("nope")).toHaveCount(0);
});

test("the brief can be edited into a new version, and a bad edit is kept off the page", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-brief-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright brief ${stamp}`]);
  await signIn(page, email);

  await page.getByRole("link", { name: "Handles" }).click();
  const add = page.getByRole("form", { name: "Add a handle" });
  await add.getByLabel("Platform").selectOption("Instagram");
  await add.getByLabel("Handle or page name").fill("@dave.grows");
  await add.getByRole("button", { name: "Add handle" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "@dave.grows" })).toBeVisible();
  await page.getByText("More (optional): who it's for, words to avoid").click();
  await page.getByLabel("Words to avoid").fill("#blessed");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("form", { name: "Handle profile" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("form", { name: "Handle profile" }).getByRole("status")).toHaveText("Saved.");

  await page.getByRole("button", { name: "New post", exact: true }).click();
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await page.getByRole("button", { name: "Use this" }).first().click();
  await page.getByRole("button", { name: "@dave.grows" }).click();
  await page.getByRole("button", { name: "Skip to the brief" }).click();

  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();
  await expect(page.getByRole("paragraph").filter({ hasText: "Words to avoid: #blessed" })).toBeVisible();
  await expect(page.getByText("Up to $0.33 per version")).toBeVisible();
  await expect(page.getByText("Typically about")).toHaveCount(0);
  await expect(page.getByText("1 version × (1 handle × caption + 1 image).")).toBeVisible();
  await expect(page.getByText("The maximum does not include a small rewrite")).toBeVisible();
  await expect(page.getByRole("button", { name: "Make the post" })).toBeDisabled();
  await expect(page.getByText("See the prompt")).toHaveCount(0);
  await expect(page.getByLabel("Angle")).toHaveValue("A homemade gift feels personal, and hot sauce is funny.");
  await expect(page.getByLabel("Key message")).toHaveValue("Homemade hot sauce beats a store gift.");
  await expect(page.getByLabel("Visual concept")).toHaveValue("A jar of red sauce on a wooden table in kitchen light.");
  const caption = page.getByRole("region", { name: "Caption prompt for @dave.grows on Instagram" });
  await expect(caption).toContainText("at most 2200 characters");
  await expect(caption).toContainText("hook, then body, then payoff, then call to action");
  await expect(caption).toContainText("Words to avoid: #blessed");
  await expect(caption).toContainText("Angle: A homemade gift feels personal, and hot sauce is funny.");
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("glass jar of red sauce");
  await expect(page.getByLabel("Picture shape")).toHaveValue("4:5");
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("Aspect ratio: 4:5");
  await page.getByLabel("Picture shape").selectOption("16:9");
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("Aspect ratio: 16:9");
  await page.reload();
  await expect(page.getByLabel("Picture shape")).toHaveValue("16:9");
  await page.getByLabel("Picture shape").selectOption("4:5");
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("Aspect ratio: 4:5");
  await page.reload();
  await expect(page.getByLabel("Picture shape")).toHaveValue("4:5");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${artifacts}/brief-screen-mobile.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByLabel("Picture shape")).toHaveValue("4:5");
  await page.screenshot({ path: `${artifacts}/brief-screen.png`, fullPage: true });

  const idea = page.getByRole("textbox", { name: "Idea", exact: true });
  await idea.fill("Wear gloves. Trust me.");
  await idea.blur();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Idea", exact: true })).toHaveValue("Wear gloves. Trust me.");
  await expect(page.getByRole("region", { name: "Caption prompt for @dave.grows on Instagram" })).toContainText(
    "Opening hook: Wear gloves. Trust me.",
  );
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("glass jar of red sauce");

  const angle = page.getByLabel("Angle");
  await angle.fill("People like a gift they can taste.");
  await angle.blur();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Angle")).toHaveValue("People like a gift they can taste.");
  await expect(page.getByRole("region", { name: "Caption prompt for @dave.grows on Instagram" })).toContainText(
    "People like a gift they can taste.",
  );
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("glass jar of red sauce");
  await expect(page.getByRole("region", { name: "Image prompt" })).not.toContainText("labeled jar");

  const visual = page.getByLabel("Visual concept");
  await visual.fill("A labeled jar in a sunny kitchen.");
  await visual.blur();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("labeled jar of hot sauce");
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("Aspect ratio: 4:5");
  await expect(page.getByRole("region", { name: "Image prompt" })).not.toContainText("glass jar of red sauce");
  await page.reload();
  await expect(page.getByLabel("Visual concept")).toHaveValue("A labeled jar in a sunny kitchen.");
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("labeled jar of hot sauce");

  const direction = "close-up, warm evening light, no people, leave the top third empty";
  const directionBox = page.getByLabel("Picture direction");
  await expect(directionBox).toHaveValue("");
  await expect(page.getByText("0 / 500")).toBeVisible();
  await directionBox.fill(direction);
  await expect(page.getByText(`${direction.length} / 500`)).toBeVisible();
  await directionBox.blur();
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText(direction);
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("Aspect ratio: 4:5");
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("labeled jar of hot sauce");
  await page.reload();
  await expect(page.getByLabel("Picture direction")).toHaveValue(direction);
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText(direction);
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("Aspect ratio: 4:5");
  await page.screenshot({ path: `${artifacts}/brief-picture-direction.png`, fullPage: true });

  const key = page.getByLabel("Key message");
  await key.fill("Bring a jar to the neighbor.");
  await key.blur();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Key message")).toHaveValue("Bring a jar to the neighbor.");
  await expect(page.getByRole("region", { name: "Caption prompt for @dave.grows on Instagram" })).toContainText(
    "Bring a jar to the neighbor.",
  );

  await page.getByLabel("Goal").selectOption("Build community");
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const toneSaved = briefSave(page);
  await page.getByRole("button", { name: "Heartfelt" }).click();
  await expect(page.getByRole("button", { name: "Heartfelt" })).toHaveAttribute("aria-pressed", "true");
  await toneSaved;
  await page.reload();
  await expect(page.getByLabel("Goal")).toHaveValue("Build community");
  await expect(page.getByRole("button", { name: "Heartfelt" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("textbox", { name: "Idea", exact: true })).toHaveValue("Wear gloves. Trust me.");

  await page.getByRole("textbox", { name: "Idea", exact: true }).fill("");
  await page.getByRole("textbox", { name: "Idea", exact: true }).blur();
  await expect(page.getByRole("alert").filter({ hasText: "The idea needs a hook." })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Idea", exact: true })).toHaveValue("Wear gloves. Trust me.");

  await page.getByRole("textbox", { name: "Idea", exact: true }).fill("a".repeat(281));
  await page.getByRole("textbox", { name: "Idea", exact: true }).blur();
  await expect(page.getByRole("alert").filter({ hasText: "Keep the hook to 280 characters or fewer." })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Idea", exact: true })).toHaveValue("Wear gloves. Trust me.");

  const handleSaved = briefSave(page);
  await page.getByRole("button", { name: "@dave.grows" }).click();
  await expect(page.getByText("Pick at least one handle.")).toBeVisible();
  await handleSaved;
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "@dave.grows" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("Pick at least one handle.")).toBeVisible();

  await page.context().addCookies(
    ["http://localhost:3000", "http://127.0.0.1:3000"].map((url) => ({
      name: "mad_acorns_brief_fixture",
      value: "fail",
      url,
    })),
  );
  await page.getByLabel("Takeaway").fill("This should not stick.");
  await page.getByLabel("Takeaway").blur();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't save that. Try again." })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Takeaway")).not.toHaveValue("This should not stick.");

  const video = page.video();
  await page.close();
  if (video) await video.saveAs(`${artifacts}/brief-screen.webm`);
});

test("a picture-prompt rewrite explains a cap, a refusal, a provider error, and a bad reply", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  const stamp = Date.now();
  const email = `playwright-brief-rewrite-${stamp}@example.com`;
  invite(email, ["--workspace", `Playwright brief rewrite ${stamp}`]);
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
  const visual = page.getByLabel("Visual concept");
  const original = "A jar of red sauce on a wooden table in kitchen light.";
  await expect(visual).toHaveValue(original);

  await setFixture(page, "cap");
  await visual.fill("This should not stick after the cap.");
  await visual.blur();
  await expect(page.getByRole("alert").filter({ hasText: "This would go over the monthly budget." })).toBeVisible();
  await expect(visual).toHaveValue(original);
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("glass jar of red sauce");
  await page.screenshot({ path: `${artifacts}/brief-rewrite-cap.png`, fullPage: true });

  await setFixture(page, "moderation");
  await visual.fill("This should not stick after a refusal.");
  await visual.blur();
  await expect(page.getByRole("alert").filter({ hasText: "The model declined the picture prompt." })).toBeVisible();
  await expect(visual).toHaveValue(original);
  await expect(page.getByText("claude")).toHaveCount(0);

  await setFixture(page, "provider");
  await visual.fill("This should not stick after a provider error.");
  await visual.blur();
  await expect(page.getByRole("alert").filter({ hasText: "The picture prompt didn't come back." })).toBeVisible();
  await expect(visual).toHaveValue(original);
  await expect(page.getByText("OpenRouter")).toHaveCount(0);

  await setFixture(page, "bad");
  await visual.fill("This should not stick after a bad reply.");
  await visual.blur();
  await expect(page.getByRole("alert").filter({ hasText: "The model didn't return a picture prompt we could use." })).toBeVisible();
  await expect(visual).toHaveValue(original);
  await expect(page.getByText("nope")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Image prompt" })).toContainText("glass jar of red sauce");
});

function briefSave(page: Page) {
  return page.waitForResponse((response) => {
    const action = response.request().headers()["next-action"];
    return response.request().method() === "POST" && response.ok() && typeof action === "string" && action.length > 0;
  });
}

async function setFixture(page: Page, value: string) {
  const urls = ["http://localhost:3000", "http://127.0.0.1:3000"];
  await page.context().addCookies(urls.map((url) => ({ name: "mad_acorns_shape_fixture", value, url })));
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
