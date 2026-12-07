import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

import { DraftScreen } from "@/components/draft-screen";
import type { DraftView } from "@/lib/post-view";

const view: DraftView = {
  draftId: "",
  hook: "This year everyone's getting hot sauce.",
  notice: "This would go over the monthly budget. Ask Dave to raise the cap.",
  canFinish: true,
  pictureNote: "",
  captionRedoLabel: "Redo caption · up to $0.18",
  imageRedoLabel: "Redo image · up to $0.15",
  notesEditLabel: "Change with my notes · up to $0.179",
  preciseEditLabel: "Precise edit · up to $0.166",
  redoBothLabel: "Redo both · up to $0.33",
  altRewriteLabel: "Rewrite alt text · up to $0.001",
  variants: [
    {
      draftId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      variant: 1,
      label: "Version A",
      status: "partial",
      hasImage: true,
      imageUrl: "https://files.example/storage/v1/object/sign/post-draft-images/a/b/picture.png?token=short-lived",
      ratio: "4:5",
      imagePrompts: [{ label: "Prompt sent", prompt: "EXACT PICTURE PROMPT" }],
      pictures: [
        {
          id: "original",
          imageUrl: "https://files.example/storage/v1/object/sign/post-draft-images/a/b/picture.png?token=short-lived",
          modelId: "openai/gpt-image-2.6-sunburst",
          prompts: [{ label: "Prompt sent", prompt: "EXACT PICTURE PROMPT" }],
          switchNote: "This edit will use FLUX. This picture was made with GPT Image.",
          versionNote: "",
          photoNote: "Photos used: headshot.png (Keep likeness).",
          altText: "",
          altStale: false,
        },
      ],
      captionAhead: false,
      captions: [
        {
          handleId: "22222222-2222-4222-8222-222222222222",
          handleName: "@dave.grows",
          platform: "Instagram",
          caption: "Wear gloves when you bottle the hot sauce.",
          hashtags: ["#hotsauce"],
          altText: "A jar of red sauce on a wooden table.",
          limit: 2200,
          prompts: [{ label: "Prompt sent", prompt: "EXACT CAPTION PROMPT" }],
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
  expect(html).toContain("Picture shape 4:5");
  expect(html).toContain("aspect-ratio:4 / 5");
  expect(html).toContain("/object/sign/post-draft-images/");
  expect(html).not.toContain("/object/public/");
  expect(html).toContain("This would go over the monthly budget.");
  expect(html).toContain("Finish the post");
  expect(html).toContain("Copy caption");
  expect(html).toContain("Change the brief");
  expect(html).toContain("Nothing is posted.");
  expect(html).toContain("Change with my notes");
  expect(html).toContain("Change with my notes · up to $0.179");
  expect(html).toContain("Precise edit · up to $0.166");
  expect(html).toContain("This edit will use FLUX. This picture was made with GPT Image.");
  expect(html).not.toContain("Edited with FLUX. The original was made with");
  expect(html).toContain("picture-note");
  expect(html).toContain("Redo image · up to $0.15");
  expect(html).toContain("Redo caption · up to $0.18");
  expect(html).toContain("Photos used: headshot.png (Keep likeness).");
  expect(html).toContain("EXACT PICTURE PROMPT");
  expect(html).toContain("EXACT CAPTION PROMPT");
  expect(html).toContain("Prompt sent for the picture");
  expect(html).toContain("Prompt sent for the caption");
  expect(html).not.toContain("Approve");
  expect(html).not.toContain("This is a saved post.");
  expect(html).not.toContain("may no longer match");
  expect(html).not.toContain("Redo both");
});

test("a reopened post shows the saved prompts and does not offer to finish the open post", () => {
  const html = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{ ...view, draftId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", canFinish: true }}
    />,
  );
  expect(html).toContain("This is a saved post.");
  expect(html).toContain("Back to history");
  expect(html).toContain("<details");
  expect(html).not.toContain("Finish the post");
  expect(html).toContain("Wear gloves when you bottle the hot sauce.");
  expect(html).toContain("<pre");
  expect(html).toContain("EXACT CAPTION PROMPT");
});

test("the picture frame stays on the picture's ratio when another handle is selected", () => {
  const html = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{
        ...view,
        variants: [
          {
            ...view.variants[0],
            ratio: "16:9",
            captions: [
              view.variants[0].captions[0],
              {
                ...view.variants[0].captions[0],
                handleId: "33333333-3333-4333-8333-333333333333",
                handleName: "@dave.writes",
                platform: "X",
                limit: 280,
              },
            ],
          },
        ],
      }}
    />,
  );
  expect(html).toContain("aspect-ratio:16 / 9");
  expect(html).toContain("Picture shape 16:9");
  expect(html).not.toContain("4:5");
  expect(html).not.toContain("for X");
});

test("redoing only the caption warns and offers to redo both", () => {
  const html = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{
        ...view,
        variants: [{ ...view.variants[0], captionAhead: true }],
      }}
    />,
  );
  expect(html).toContain("This caption was rewritten, so the picture may no longer match it.");
  expect(html).toContain("Redo caption · up to $0.18");
  expect(html).toContain("Redo both · up to $0.33");
  expect(html).toContain("Redo image · up to $0.15");
});

test("earlier picture versions stay selectable", () => {
  const html = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{
        ...view,
        variants: [
          {
            ...view.variants[0],
            pictures: [
              view.variants[0].pictures[0],
              {
                id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
                imageUrl: "https://files.example/storage/v1/object/sign/post-draft-images/a/b/second.png?token=short-lived",
                modelId: "openai/gpt-image-2.6-sunburst",
                prompts: [{ label: "Prompt sent", prompt: "EDITED PROMPT make the jar blue" }],
                switchNote: "This edit will use FLUX. This picture was made with GPT Image.",
                versionNote: "FLUX declined this edit, so GPT Image made it.",
                photoNote: "",
                altText: "A blue glass jar of hot sauce on a wooden table.",
                altStale: true,
              },
            ],
          },
        ],
      }}
    />,
  );
  expect(html).toContain("Version 2 of 2");
  expect(html).toContain("Back");
  expect(html).toContain("Forward");
  expect(html).toContain("Use this version");
  expect(html).toContain("Using this version");
  expect(html).toContain("second.png");
  expect(html).toContain("picture.png");
  expect(html).toContain("FLUX declined this edit, so GPT Image made it.");
  expect(html).toContain("This edit will use FLUX. This picture was made with GPT Image.");
  expect(html).not.toContain("Edited with FLUX. The original was made with");
  expect(html).toContain("EDITED PROMPT make the jar blue");
  expect(html).toContain("A blue glass jar of hot sauce on a wooden table.");
  expect(html).toContain("Alt text may be out of date.");
  expect(html).toContain("Rewrite alt text · up to $0.001");
  expect(html).not.toContain("A jar of red sauce on a wooden table.");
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
