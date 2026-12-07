import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Handle } from "@/lib/handles";
import { EXAMPLES_CHANGED, styleSourceKey } from "@/lib/style-source";
import { HandlesScreen } from "./handles-screen";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function handle(overrides: Partial<Handle> = {}): Handle {
  return {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    workspaceId,
    platform: "Instagram",
    name: "@dave.grows",
    learnedSummary: "Warm and plain, mostly garden photos.",
    keptPostCount: 9,
    defaultTones: ["Funny"],
    audience: "friends and gardeners",
    wordsToAvoid: ["#blessed"],
    examples: "A past post",
    lastLearnedAt: null,
    learnedFrom: "",
    defaultLogoId: null,
    logoCorner: "bottom-right",
    logoSizePercent: 12,
    logoMarginPercent: 3,
    createdAt: "2026-12-05T00:00:00.000Z",
    updatedAt: "2026-12-05T00:00:00.000Z",
    ...overrides,
  };
}

const shotId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function page(handles: Handle[]) {
  return renderToStaticMarkup(
    <HandlesScreen
      workspaceName="Dave"
      workspaceId={workspaceId}
      handles={handles}
      selectedId={handles[0]?.id ?? null}
      screenshots={[
        {
          id: shotId,
          url: "https://files.example/storage/v1/object/sign/handle-example-screenshots/a/b/c.png?token=short",
        },
      ]}
      screenshotError=""
      removeFailed={false}
      logos={[
        {
          id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          name: "Garden mark",
          mainUrl: "https://files.example/storage/v1/object/sign/workspace-logos/a/b/main.png?token=short",
          lightUrl: null,
          darkUrl: null,
          usedBy: [{ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "@dave.grows" }],
        },
      ]}
      logoError=""
    />,
  );
}

test("draws the handles list, the profile, and a private screenshot", () => {
  const html = page([handle()]);
  expect(html).toContain("The accounts Dave makes posts for.");
  expect(html).toContain("@dave.grows");
  expect(html).toContain("Instagram");
  expect(html).toContain("What MadAcorns has picked up");
  expect(html).toContain("Warm and plain, mostly garden photos.");
  expect(html).toContain("From 9 posts you kept and your examples.");
  expect(html).toContain("Fix anything that&#x27;s off.");
  expect(html).toContain("Learn it from examples");
  expect(html).toContain("Add screenshots");
  expect(html).toContain("/object/sign/handle-example-screenshots/");
  expect(html).not.toContain("/object/public/");
  expect(html).toContain("Default tone");
  expect(html).toContain("Who it&#x27;s for");
  expect(html).toContain("#blessed");
  expect(html).toContain("Add a handle");
  expect(html).toContain("MadAcorns never signs in to your accounts or posts for you.");
  expect(html).toContain("Remove @dave.grows?");
  expect(html).toContain("Learn from these");
  expect(html).toContain("One learn reads up to 6 posts and the 2 newest screenshots.");
  expect(html).not.toContain(EXAMPLES_CHANGED);
  expect(html).toContain("Logos");
  expect(html).toContain("Garden mark");
  expect(html).toContain("Usual logo");
  expect(html).toContain("Bottom right");
  expect(html).toContain("/object/sign/workspace-logos/");
  expect(html).not.toContain("/object/public/");
  expect(html).toContain("Garden mark is the usual logo for @dave.grows");
  expect(html).not.toContain("Logo or profile picture");
  expect(html).not.toContain("+ Color");
});

test("an empty profile stays blank until something has been learned", () => {
  const html = page([
    handle({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      name: "@backyardheat",
      platform: "TikTok",
      learnedSummary: "",
      keptPostCount: 0,
      defaultTones: [],
      audience: "",
      wordsToAvoid: [],
      examples: "",
    }),
  ]);
  expect(html).toContain("Nothing yet, and that&#x27;s fine.");
  expect(html).not.toContain("learnedSummary");
  expect(html).toContain("Learn from these");
});

test("says when examples changed since the last learn", () => {
  const examples = "A past post";
  const current = page([
    handle({
      lastLearnedAt: "2026-12-05T12:00:00.000Z",
      learnedFrom: styleSourceKey(examples, [shotId]),
    }),
  ]);
  expect(current).not.toContain(EXAMPLES_CHANGED);
  const changed = page([
    handle({
      examples: "A different post",
      lastLearnedAt: "2026-12-05T12:00:00.000Z",
      learnedFrom: styleSourceKey(examples, [shotId]),
    }),
  ]);
  expect(changed).toContain(EXAMPLES_CHANGED);
});
