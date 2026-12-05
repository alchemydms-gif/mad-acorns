import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));
import { IdeasScreen } from "./ideas-screen";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("draws the ideas, the steer box, and Use this", () => {
  const html = renderToStaticMarkup(
    <IdeasScreen
      workspaceId={workspaceId}
      mode="shared"
      imageCount={2}
      linkCount={1}
      notices={["Left unread: www.instagram.com/p/abc. Add a screenshot if you want that post included."]}
      ideas={[
        {
          id: "11111111-1111-4111-8111-111111111111",
          title: "The first taste test",
          hook: "12 peppers, 1 blender, 0 regrets.",
          why: "A reaction moment people relate to.",
          source: "From your note and photo",
          remix: "",
          picked: true,
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          title: "Garden to bottle",
          hook: "From garden bed to bottle in one afternoon.",
          why: "Before-and-after is easy to shoot.",
          source: "From your photo",
          remix: "make it about my dad's recipe",
          picked: false,
        },
      ]}
    />,
  );
  expect(html).toContain("Ideas from what you shared");
  expect(html).toContain("Based on your note, 2 images and 1 link.");
  expect(html).toContain("From your note and photo");
  expect(html).toContain("12 peppers, 1 blender, 0 regrets.");
  expect(html).toContain("A reaction moment people relate to.");
  expect(html).toContain("Use this");
  expect(html).toContain("Remix");
  expect(html).toContain("More like this");
  expect(html).toContain("Not quite?");
  expect(html).toContain("Steer the ideas");
  expect(html).toContain("Show different ideas");
  expect(html).toContain("Change what I shared");
  expect(html).toContain("Left unread: www.instagram.com/p/abc");
  expect(html).toContain("Remixed:");
  expect(html).not.toContain("Later");
  expect(html).not.toContain("Shaping the post comes in the next update");
});
