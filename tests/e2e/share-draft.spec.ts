import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";

const artifacts = "/opt/cursor/artifacts";
const phone = devices["iPhone 13"];
const caption = "Wear gloves when you bottle the hot sauce.\n\n#hotsauce";
const captionOnly = "Wear gloves when you bottle the hot sauce.";

// CI installs Chromium only. This is an iPhone-sized touch device on that browser:
// the same viewport, user agent, and touch input as iPhone 13.
test.describe("share on a phone", () => {
  test.use({
    viewport: phone.viewport,
    userAgent: phone.userAgent,
    deviceScaleFactor: phone.deviceScaleFactor,
    isMobile: phone.isMobile,
    hasTouch: phone.hasTouch,
  });

  test("Share copies the posted caption and shares one jpeg", async ({ page }) => {
    test.setTimeout(120_000);
    mkdirSync(artifacts, { recursive: true });
    await installPhoneShare(page);
    await openDraft(page, "share-phone");
    const shareButton = page.getByRole("button", { name: "Share @dave.grows" });
    await expect(shareButton).toBeEnabled({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: /Download picture/ })).toHaveCount(0);
    await shareButton.scrollIntoViewIfNeeded();
    await shareButton.click();
    await expect(page.getByRole("status").filter({ hasText: "Caption copied, paste it in the app." })).toBeVisible();
    await expect(page.getByText("Sharing didn't open")).toHaveCount(0);
    const result = await page.evaluate(() => {
      const target = window as Window & { __madClip?: string[]; __madShare?: { count: number; type: string; name: string; jpeg: boolean; text: string } };
      return { clip: target.__madClip ?? [], share: target.__madShare ?? null };
    });
    expect(result.clip).toEqual([caption]);
    expect(result.share).toMatchObject({ count: 1, type: "image/jpeg", jpeg: true, text: "" });
    expect(result.share?.name).toMatch(/^dave-grows-\d{4}-\d{2}-\d{2}\.jpg$/);
    await page.screenshot({ path: `${artifacts}/share-draft-phone.png`, fullPage: true });
  });

  test("copy buttons and X and Threads links on a phone", async ({ page }) => {
    test.setTimeout(120_000);
    mkdirSync(artifacts, { recursive: true });
    await installPhoneShare(page);
    await page.context().route("https://x.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>x</p>" }));
    await page.context().route("https://www.threads.net/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<p>threads</p>" }),
    );
    await openDraft(page, "posting-phone", [
      { platform: "Instagram", name: "@dave.grows" },
      { platform: "X", name: "@dave.writes" },
      { platform: "Threads", name: "@dave.talks" },
    ]);

    await page.getByRole("tab", { name: /@dave\.grows/ }).click();
    const posting = page.getByRole("region", { name: "Posting" });
    await expect(posting.getByRole("button", { name: "Share @dave.grows" })).toBeEnabled({ timeout: 15_000 });
    await expect(posting.getByRole("button", { name: "Copy caption", exact: true })).toBeEnabled();
    await expect(posting.getByRole("link", { name: "Post on X" })).toHaveCount(0);
    await expect(posting.getByRole("link", { name: "Post on Threads" })).toHaveCount(0);
    const alt = await page.getByRole("textbox", { name: "Alt text" }).inputValue();
    expect(alt.trim().length).toBeGreaterThan(0);

    await posting.getByRole("button", { name: "Copy caption", exact: true }).click();
    await expect(posting.getByRole("status")).toHaveText("Caption copied");
    await posting.getByRole("button", { name: "Copy hashtags", exact: true }).click();
    await expect(posting.getByRole("status")).toHaveText("Hashtags copied");
    await posting.getByRole("button", { name: "Copy alt text", exact: true }).click();
    await expect(posting.getByRole("status")).toHaveText("Alt text copied");
    await expect.poll(() => copiedText(page)).toEqual([captionOnly, "#hotsauce", alt]);

    const posted = `${captionOnly}\n\n#hotsauce`;
    await page.getByRole("tab", { name: /@dave\.writes/ }).click();
    const xLink = posting.getByRole("link", { name: "Post on X" });
    await expect(xLink).toBeVisible();
    await expect(posting.getByRole("link", { name: "Post on Threads" })).toHaveCount(0);
    await expect(xLink).toHaveAttribute("target", "_blank");
    await expect(xLink).toHaveAttribute("rel", "noopener noreferrer");
    await expect(posting.getByText("X allows 280 characters; trim it there.")).toHaveCount(0);
    await expect(posting.getByText("Attach the picture yourself (use Share or Download first).")).toBeVisible();
    await expect(posting.getByText("X: Tap Post on X, attach the picture, add alt text with +Alt.")).toBeVisible();
    const xHref = await xLink.getAttribute("href");
    expect(xHref).toBe(`https://x.com/intent/post?text=${encodeURIComponent(posted)}`);
    expect(new URL(xHref ?? "").searchParams.get("text")).toBe(posted);
    await expect(posting.getByRole("button", { name: "Share @dave.writes" })).toBeEnabled();
    await posting.screenshot({ path: `${artifacts}/easier-posting-share-phone.png` });
    const [xPopup] = await Promise.all([page.waitForEvent("popup"), xLink.click()]);
    await expect(xPopup).toHaveURL(/https:\/\/x\.com\/intent\/post\?text=/);
    expect(new URL(xPopup.url()).searchParams.get("text")).toBe(posted);
    await xPopup.close();

    await page.getByRole("tab", { name: /@dave\.talks/ }).click();
    const threadsLink = posting.getByRole("link", { name: "Post on Threads" });
    await expect(threadsLink).toBeVisible();
    await expect(posting.getByRole("link", { name: "Post on X" })).toHaveCount(0);
    await expect(threadsLink).toHaveAttribute("target", "_blank");
    await expect(threadsLink).toHaveAttribute("rel", "noopener noreferrer");
    const threadsHref = await threadsLink.getAttribute("href");
    expect(threadsHref).toBe(`https://www.threads.net/intent/post?text=${encodeURIComponent(posted)}`);
    expect(new URL(threadsHref ?? "").searchParams.get("text")).toBe(posted);
    const [threadsPopup] = await Promise.all([page.waitForEvent("popup"), threadsLink.click()]);
    await expect(threadsPopup).toHaveURL(/https:\/\/www\.threads\.net\/intent\/post\?text=/);
    expect(new URL(threadsPopup.url()).searchParams.get("text")).toBe(posted);
    await threadsPopup.close();
  });
});

test("a laptop shows Download picture and Copy caption", async ({ page }) => {
  test.setTimeout(120_000);
  mkdirSync(artifacts, { recursive: true });
  await openDraft(page, "share-desktop");
  const supported = await page.evaluate(() => {
    if (typeof navigator.canShare !== "function" || typeof File === "undefined") return false;
    try {
      return navigator.canShare({ files: [new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], "probe.jpg", { type: "image/jpeg" })] });
    } catch {
      return false;
    }
  });
  expect(supported).toBe(false);
  const download = page.getByRole("button", { name: "Download picture for @dave.grows" });
  await expect(download).toBeEnabled({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Copy caption" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Share / })).toHaveCount(0);
  await download.scrollIntoViewIfNeeded();
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  expect(file.suggestedFilename()).toMatch(/^dave-grows-\d{4}-\d{2}-\d{2}\.jpg$/);
  await page.screenshot({ path: `${artifacts}/share-draft-desktop.png`, fullPage: true });
});

async function installPhoneShare(page: Page) {
  await page.addInitScript(() => {
    const clip: string[] = [];
    const target = window as Window & { __madClip?: string[]; __madShare?: { count: number; type: string; name: string; jpeg: boolean; text: string } };
    target.__madClip = clip;
    const share = async (data?: { files?: File[]; text?: string; title?: string; url?: string }) => {
      const files = data?.files ? Array.from(data.files) : [];
      const file = files[0];
      const bytes = file ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array();
      target.__madShare = {
        count: files.length,
        type: file?.type ?? "",
        name: file?.name ?? "",
        jpeg: bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
        text: data?.text ?? "",
      };
    };
    const canShare = (data?: { files?: File[] }) => Array.isArray(data?.files) && data.files.some((file) => file.type === "image/jpeg");
    const clipboard = {
      write: async (items: ClipboardItem[]) => {
        const blob = await items[0]?.getType("text/plain");
        clip.push(blob ? await blob.text() : "");
      },
      writeText: async (text: string) => {
        clip.push(text);
      },
    };
    const define = (key: "share" | "canShare" | "clipboard", value: unknown) => {
      try {
        Object.defineProperty(navigator, key, { configurable: true, writable: true, value });
      } catch {
        (navigator as unknown as Record<string, unknown>)[key] = value;
      }
    };
    define("share", share);
    define("canShare", canShare);
    try {
      define("clipboard", clipboard);
    } catch {
      navigator.clipboard.write = clipboard.write;
      navigator.clipboard.writeText = clipboard.writeText;
    }
  });
}

async function copiedText(page: Page) {
  return page.evaluate(() => {
    const target = window as Window & { __madClip?: string[] };
    return target.__madClip ?? [];
  });
}

async function openDraft(
  page: Page,
  label: string,
  handles: { platform: string; name: string }[] = [{ platform: "Instagram", name: "@dave.grows" }],
) {
  const stamp = Date.now();
  const email = `playwright-${label}-${stamp}@example.com`;
  const workspace = `Playwright ${label} ${stamp}`;
  invite(email, ["--workspace", workspace]);
  await raiseCap(workspace);
  await signIn(page, email);
  await page.getByRole("link", { name: "Handles" }).click();
  const add = page.getByRole("form", { name: "Add a handle" });
  for (const handle of handles) {
    await add.getByLabel("Platform").selectOption(handle.platform);
    await add.getByLabel("Handle or page name").fill(handle.name);
    await add.getByRole("button", { name: "Add handle" }).click();
    await expect(page.getByRole("heading", { level: 2, name: handle.name })).toBeVisible();
  }
  await page.getByRole("button", { name: "New post", exact: true }).click();
  await page.getByRole("button", { name: "I've got nothing, inspire me" }).click();
  await page.getByRole("button", { name: "Use this" }).first().click();
  for (const handle of handles) {
    await page.getByRole("button", { name: handle.name }).click();
  }
  await page.getByRole("button", { name: "Skip to the brief" }).click();
  await expect(page.getByRole("heading", { name: "Check the brief" })).toBeVisible();
  await setPostFixture(page, "ok");
  await page.getByRole("button", { name: "Make the post" }).click();
  await expect(page.getByRole("heading", { name: "Review the draft" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Caption", exact: true })).toHaveValue(captionOnly);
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
