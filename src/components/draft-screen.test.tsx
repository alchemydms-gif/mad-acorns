import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

import { DraftScreen } from "@/components/draft-screen";
import type { DraftView } from "@/lib/post-view";

const view: DraftView = {
  hook: "This year everyone's getting hot sauce.",
  notice: "This would go over the monthly budget. Ask Dave to raise the cap.",
  canFinish: true,
  pictureNote: "",
  captionRedoLabel: "Redo caption · up to $0.18",
  imageRedoLabel: "Redo image · up to $0.15",
  variants: [
    {
      variant: 1,
      label: "Version A",
      status: "partial",
      hasImage: true,
      imageUrl: "https://files.example/storage/v1/object/sign/post-draft-images/a/b/picture.png?token=short-lived",
      captions: [
        {
          handleId: "22222222-2222-4222-8222-222222222222",
          handleName: "@dave.grows",
          platform: "Instagram",
          caption: "Wear gloves when you bottle the hot sauce.",
          hashtags: ["#hotsauce"],
          altText: "A jar of red sauce on a wooden table.",
          limit: 2200,
          ratio: "4:5",
        },
      ],
    },
  ],
};

test("the draft screen shows each redo with its ceiling before the click", () => {
  const html = renderToStaticMarkup(<DraftScreen workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" view={view} />);
  expect(html).toContain("Review the draft");
  expect(html).toContain("This year everyone&#x27;s getting hot sauce.");
  expect(html).toContain("Wear gloves when you bottle the hot sauce.");
  expect(html).toContain("#hotsauce");
  expect(html).toContain("A jar of red sauce on a wooden table.");
  expect(html).toContain("4:5 for Instagram");
  expect(html).toContain("/object/sign/post-draft-images/");
  expect(html).not.toContain("/object/public/");
  expect(html).toContain("This would go over the monthly budget.");
  expect(html).toContain("Finish the post");
  expect(html).toContain("Copy caption");
  expect(html).toContain("Change the brief");
  expect(html).toContain("Nothing is posted.");
  expect(html).toContain("Redo image · up to $0.15");
  expect(html).toContain("Redo caption · up to $0.18");
  expect(html).not.toContain("Approve");
});

test("a redo control stays hidden until that row's ceiling is known", () => {
  const html = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{ ...view, captionRedoLabel: null, imageRedoLabel: null }}
    />,
  );
  expect(html).not.toContain("Redo image");
  expect(html).not.toContain("Redo caption");
  expect(html).toContain("isn&#x27;t available right now.");
});
