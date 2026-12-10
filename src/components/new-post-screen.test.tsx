import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { UNREADABLE_LINK_MESSAGE } from "@/lib/post-inputs";
import { NewPostScreen, type InspirationView } from "./new-post-screen";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const items: InspirationView[] = [
  {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    kind: "image",
    label: "kitchen-peppers.jpg",
    url: "https://files.example/storage/v1/object/sign/post-inspiration-images/a/b/c.png?token=short",
  },
  {
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    kind: "link",
    label: "www.instagram.com/p/abc",
    unreadable: true,
  },
  {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    kind: "link",
    label: "seriouseats.com/hot-sauce-guide",
    unreadable: false,
  },
];

test("draws the note, inspiration, and offers both idea buttons", () => {
  const html = renderToStaticMarkup(
    <NewPostScreen workspaceId={workspaceId} note="Made hot sauce." items={items} />,
  );
  expect(html).toContain("What&#x27;s on your mind?");
  expect(html).toContain("Half a thought is fine.");
  expect(html).toContain("Made hot sauce.");
  expect(html).toContain("Something that happened, something you saw, something you want to share…");
  expect(html).toContain("Inspiration");
  expect(html).toContain("(optional)");
  expect(html).toContain("kitchen-peppers.jpg");
  expect(html).toContain("/object/sign/post-inspiration-images/");
  expect(html).not.toContain("/object/public/");
  expect(html).toContain("Add photos or screenshots");
  expect(html).toContain("Paste a link to a post or web page");
  expect(html).toContain("Articles and blogs work best.");
  expect(html).toContain(UNREADABLE_LINK_MESSAGE.replaceAll("'", "&#x27;"));
  expect(html).toContain("seriouseats.com/hot-sauce-guide");
  expect(html).toContain("Show me ideas");
  expect(html).toContain("I&#x27;ve got nothing, inspire me");
  expect(html).toContain("Start from my photo");
  expect(html).not.toContain("Ideas come in the next update.");
  expect(html).not.toContain("Recent posts");
  expect(html).not.toContain("Which accounts");
  expect(html).not.toContain("Continue your last draft");
});

test("a blank new post offers the last draft, and a filled one does not", () => {
  const blank = renderToStaticMarkup(
    <NewPostScreen workspaceId={workspaceId} note="" items={[]} continueDraft />,
  );
  expect(blank).toContain("Continue your last draft");
  expect(blank).toContain(`value="${workspaceId}"`);
  expect(blank).toContain(">Continue your last draft<");

  const typing = renderToStaticMarkup(
    <NewPostScreen workspaceId={workspaceId} note="  " items={[]} continueDraft />,
  );
  expect(typing).toContain("Continue your last draft");

  const filled = renderToStaticMarkup(
    <NewPostScreen workspaceId={workspaceId} note="Made hot sauce." items={[]} continueDraft />,
  );
  expect(filled).not.toContain("Continue your last draft");
  expect(filled).not.toContain('href="/how-to"');

  const withPhoto = renderToStaticMarkup(
    <NewPostScreen workspaceId={workspaceId} note="" items={items} continueDraft />,
  );
  expect(withPhoto).toContain("Continue your last draft");

  const nothingParked = renderToStaticMarkup(
    <NewPostScreen workspaceId={workspaceId} note="" items={[]} />,
  );
  expect(nothingParked).not.toContain("Continue your last draft");
  expect(nothingParked).toContain('href="/how-to"');
  expect(nothingParked).toContain(">How-to<");
});
