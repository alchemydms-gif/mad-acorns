import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

import { PhotoStartPanel } from "@/components/photo-start-panel";

test("the photo start shows the note, handles, and the caption ceiling", () => {
  const html = renderToStaticMarkup(
    <PhotoStartPanel
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      postInputId="33333333-3333-4333-8333-333333333333"
      handles={[
        { id: "22222222-2222-4222-8222-222222222222", name: "@dave.grows", platform: "Instagram" },
      ]}
      photos={[
        {
          id: "44444444-4444-4444-8444-444444444444",
          fileName: "garden-reference.jpg",
          url: "https://files.example/storage/v1/object/sign/post-inspiration-images/a/b/garden.jpg?token=short",
        },
      ]}
      captionUsd={0.04674}
    />,
  );
  expect(html).toContain("Start from my photo");
  expect(html).toContain("Giants tailgate with my daughter");
  expect(html).toContain("@dave.grows");
  expect(html).toContain("Instagram");
  expect(html).toContain("garden-reference.jpg");
  expect(html).toContain('aria-label="garden-reference.jpg"');
  expect(html).toContain("/object/sign/post-inspiration-images/");
  expect(html).not.toContain("/object/public/");
  expect(html).not.toContain(">garden-reference.jpg<");
  expect(html).not.toContain("Using garden-reference.jpg");
  expect(html).toContain("Up to $0.05 per version");
  expect(html).toContain("No picture cost");
  expect(html).toContain("Make the post");
  expect(html).toContain('type="text"');
});