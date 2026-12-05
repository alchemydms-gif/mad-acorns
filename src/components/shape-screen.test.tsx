import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));
import { emptyAnswers } from "@/lib/brief-schema";
import { VERSION_COST_NOTE } from "@/lib/brief-view";
import { ShapeScreen } from "./shape-screen";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const idea = { title: "The first taste test", hook: "12 peppers, 1 blender, 0 regrets." };
const handles = [{ id: "22222222-2222-4222-8222-222222222222", name: "@dave.grows", platform: "Instagram", defaultTones: ["Funny"] }];

test("the first shaping screen matches the mock's question and skip", () => {
  const html = renderToStaticMarkup(
    <ShapeScreen
      workspaceId={workspaceId}
      updatedAt="2026-12-05T00:00:00.000Z"
      step="handles"
      version={0}
      idea={idea}
      handles={handles}
      answers={emptyAnswers()}
    />,
  );
  expect(html).toContain("Which accounts is this for?");
  expect(html).toContain("Shape the post · 1 of 5");
  expect(html).toContain("Skip to the brief");
  expect(html).toContain("Suggest for me");
  expect(html).toContain("@dave.grows");
  expect(html).toContain("+ Add a handle");
  expect(html).toContain("12 peppers, 1 blender, 0 regrets.");
  expect(html).toContain("Change");
});

test("short video is shown on the post type screen and cannot be picked", () => {
  const html = renderToStaticMarkup(
    <ShapeScreen
      workspaceId={workspaceId}
      updatedAt="2026-12-05T00:00:00.000Z"
      step="type"
      version={0}
      idea={idea}
      handles={handles}
      answers={emptyAnswers()}
    />,
  );
  expect(html).toContain("What kind of post?");
  expect(html).toContain("Short video");
  expect(html).toContain("Later");
  expect(html).toContain("disabled=\"\"");
});

test("the last screen has the optional extras and no suggest button", () => {
  const html = renderToStaticMarkup(
    <ShapeScreen
      workspaceId={workspaceId}
      updatedAt="2026-12-05T00:00:00.000Z"
      step="details"
      version={0}
      idea={idea}
      handles={handles}
      answers={emptyAnswers()}
    />,
  );
  expect(html).toContain("Anything else?");
  expect(html).toContain("See the brief");
  expect(html).not.toContain("Suggest for me");
  expect(html).toContain("Just for fun");
  expect(html).toContain("Use your own photo");
  expect(html).toContain(VERSION_COST_NOTE);
});

