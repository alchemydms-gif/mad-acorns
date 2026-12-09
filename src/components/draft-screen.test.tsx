import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

import { DraftScreen } from "@/components/draft-screen";
import { placementKey } from "@/lib/logo-placement";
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
      chosenPictureId: null,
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
  expect(html).toContain("Copy hashtags");
  expect(html).toContain("Copy alt text");
  expect(html).toContain("How to post.");
  expect(html).toContain("Instagram: Share the picture, paste the caption, add alt text under Advanced settings.");
  expect(html).not.toContain("Post on X");
  expect(html).not.toContain("Post on Threads");
  expect(html).toContain("Getting the picture ready.");
  expect(html).toContain("aria-live=\"polite\"");
  expect(html).not.toContain("Share @dave.grows");
  expect(html).not.toContain("Download picture");
  expect(html).toContain("Change the brief");
  expect(html).toContain("Nothing is posted.");
  expect(html).not.toContain("doesn&#x27;t match this idea");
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
  expect(html).not.toContain("Move logo");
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

test("redo both is shown only on the first handle", () => {
  const first = view.variants[0].captions[0];
  const ahead = {
    ...view,
    variants: [
      {
        ...view.variants[0],
        captionAhead: true,
        captions: [
          first,
          {
            ...first,
            handleId: "33333333-3333-4333-8333-333333333333",
            handleName: "@dave.writes",
            platform: "X",
            caption: "A shorter line for the second handle.",
            limit: 280,
          },
        ],
      },
    ],
  };
  const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const onFirst = renderToStaticMarkup(<DraftScreen workspaceId={workspaceId} view={ahead} />);
  expect(onFirst).toContain("Wear gloves when you bottle the hot sauce.");
  expect(onFirst).not.toContain("A shorter line for the second handle.");
  expect(onFirst.match(/Redo both/g)).toHaveLength(1);
  expect(onFirst).toContain("Redo caption · up to $0.18");
  expect(onFirst).toContain('aria-selected="true"');

  const onSecond = renderToStaticMarkup(
    <DraftScreen workspaceId={workspaceId} view={ahead} initialCaptionIndex={1} />,
  );
  expect(onSecond).toContain("A shorter line for the second handle.");
  expect(onSecond).not.toContain("Wear gloves when you bottle the hot sauce.");
  expect(onSecond).not.toContain("Redo both");
  expect(onSecond).toContain("Redo caption · up to $0.18");
  expect(onSecond).toContain("Copy caption");
  expect(onSecond).toContain("Post on X");
  expect(onSecond).toContain("https://x.com/intent/post?text=");
  expect(onSecond).toContain('target="_blank"');
  expect(onSecond).toContain('rel="noopener noreferrer"');
  expect(onSecond).toContain("Attach the picture yourself (use Share or Download first).");
  expect(onSecond).toContain("X: Tap Post on X, attach the picture, add alt text with +Alt.");
  expect(onSecond).not.toContain("Post on Threads");
  expect(onSecond).not.toContain("X allows 280 characters");
  expect(onSecond).toContain("This caption was rewritten, so the picture may no longer match it.");
});

test("a long X caption is still prefilled and notes the 280 character limit", () => {
  const html = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{
        ...view,
        variants: [
          {
            ...view.variants[0],
            captions: [
              {
                ...view.variants[0].captions[0],
                platform: "X",
                caption: "a".repeat(281),
                hashtags: [],
                altText: "",
                limit: 280,
              },
            ],
          },
        ],
      }}
    />,
  );
  expect(html).toContain("https://x.com/intent/post?text=");
  expect(html).toContain("X allows 280 characters; trim it there.");
  expect(html).toContain("Copy caption");
  expect(html).not.toContain("Copy hashtags");
  expect(html).not.toContain("Copy alt text");
  expect(html).not.toContain("Post on Threads");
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

test("a saved picture choice is the one on screen", () => {
  const html = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{
        ...view,
        variants: [
          {
            ...view.variants[0],
            chosenPictureId: "original",
            pictures: [
              view.variants[0].pictures[0],
              {
                id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
                imageUrl: "https://files.example/storage/v1/object/sign/post-draft-images/a/b/second.png?token=short-lived",
                modelId: "openai/gpt-image-2.6-sunburst",
                prompts: [{ label: "Prompt sent", prompt: "EDITED PROMPT make the jar blue" }],
                switchNote: "",
                versionNote: "FLUX declined this edit, so GPT Image made it.",
                photoNote: "",
                altText: "A blue glass jar of hot sauce on a wooden table.",
                altStale: false,
              },
            ],
          },
        ],
      }}
    />,
  );
  expect(html).toContain("Version 1 of 2");
  expect(html).toContain("A jar of red sauce on a wooden table.");
  expect(html).not.toContain("A blue glass jar of hot sauce on a wooden table.");
  expect(html).not.toContain("FLUX declined this edit, so GPT Image made it.");
  expect(html).toContain("picture.png");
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

test("a placed logo can be moved with visible handles, without a hover-only control", () => {
  const key = placementKey({
    source: "library",
    logoId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    photoId: "",
    corner: "bottom-right",
  });
  const withLogo: DraftView = {
    ...view,
    variants: [
      {
        ...view.variants[0]!,
        pictures: [
          {
            ...view.variants[0]!.pictures[0]!,
            cleanImageUrl: "https://files.example/storage/v1/object/sign/post-draft-images/a/b/picture.png?token=clean",
            logos: [
              {
                key,
                name: "Garden mark",
                corner: "bottom-right",
                sizePercent: 12,
                marginPercent: 3,
                x: 0.85,
                y: 0.82,
                width: 0.12,
                height: 0.1,
                imageUrl: "https://files.example/storage/v1/object/sign/workspace-logos/a/b/main.png?token=logo",
                lowContrast: false,
              },
            ],
          },
        ],
      },
    ],
  };
  const closed = renderToStaticMarkup(<DraftScreen workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" view={withLogo} />);
  expect(closed).toContain("Move logo");
  expect(closed).not.toContain("data-logo-stage");
  const open = renderToStaticMarkup(
    <DraftScreen workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" view={withLogo} openPlacement />,
  );
  expect(open).toContain("data-logo-stage");
  expect(open).toContain("touch-action:none");
  expect(open).toContain("-webkit-touch-callout:none");
  expect(open).toContain("Resize Garden mark from the bottom right");
  expect(open).toContain("Resize Garden mark from the top left");
  expect(open).toContain("size-11");
  expect(open).toContain("Save placement");
  expect(open).toContain("Cancel");
  expect(open).toContain("Reset to corner");
  expect(open).toContain("Top left");
  expect(open).toContain("logo-size");
  expect(open).not.toContain("hover:");
  expect(open).not.toContain("/object/public/");
});

test("the caption counter counts what gets posted, not the brief, alt text, or prompt", () => {
  const visible = "The backyard tomatoes are ready to bottle.";
  const brief = "B".repeat(900);
  const alt = "Ripe red tomatoes in a backyard garden bed.";
  const prompt = "P".repeat(900);
  const stored = `${visible}\n\nFollow this brief:\n${brief}\naltText: ${alt}\nonImageText: \nsubject: backyard tomatoes`;
  expect(Array.from(stored).length).toBeGreaterThan(900);
  const posted = `${visible}\n\n#fromthephoto`;
  const html = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{
        ...view,
        variants: [
          {
            ...view.variants[0],
            pictures: [{ ...view.variants[0].pictures[0], source: "user_photo" }],
            captions: [
              {
                ...view.variants[0].captions[0],
                caption: stored,
                hashtags: ["#fromthephoto"],
                altText: alt,
                prompts: [{ label: "Prompt sent", prompt }],
              },
            ],
          },
        ],
      }}
    />,
  );
  expect(html).toContain(visible);
  expect(html).toContain(`${Array.from(posted).length.toLocaleString()} / 2,200 characters`);
  expect(html).not.toContain(`${Array.from(stored).length.toLocaleString()} /`);
  expect(html).not.toContain(`${Array.from(prompt).length.toLocaleString()} /`);
  expect(html).not.toContain(`${Array.from(alt).length.toLocaleString()} /`);

  const shorts = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{
        ...view,
        variants: [
          {
            ...view.variants[0],
            captions: [
              {
                ...view.variants[0].captions[0],
                platform: "YouTube Shorts",
                caption: visible,
                hashtags: ["#fromthephoto"],
                limit: 100,
              },
            ],
          },
        ],
      }}
    />,
  );
  expect(shorts).toContain(`${Array.from(visible).length.toLocaleString()} / 100 characters`);
  expect(shorts).not.toContain(`${Array.from(posted).length.toLocaleString()} / 100`);

  const plain = "Wear gloves when you bottle the hot sauce.";
  const withTags = `${plain}\n\n#hotsauce`;
  const regular = renderToStaticMarkup(<DraftScreen workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" view={view} />);
  expect(regular).toContain(`${Array.from(withTags).length.toLocaleString()} / 2,200 characters`);
  expect(regular).not.toContain(`${Array.from(plain).length.toLocaleString()} / 2,200 characters`);
});

test("an uploaded photo offers adjustments and edits, and an AI picture does not offer adjustments", () => {
  const photo = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{
        ...view,
        variants: [
          {
            ...view.variants[0],
            pictures: [
              {
                ...view.variants[0].pictures[0],
                source: "user_photo",
                switchNote: "",
                adjustBaseUrl: "https://files.example/storage/v1/object/sign/post-inspiration-images/a/b/photo.jpg?token=short",
                adjustments: { crop: { x: 0.1, y: 0, width: 0.8, height: 1 }, rotation: 0, brightness: 10 },
              },
            ],
          },
        ],
      }}
    />,
  );
  expect(photo).toContain("Edit adjustments");
  expect(photo).toContain("Your photo");
  expect(photo).toContain("picture-note");
  expect(photo).toContain("Change with my notes · up to $0.179");
  expect(photo).toContain("Precise edit · up to $0.166");
  expect(photo).toContain("Redo picture stays off");
  expect(photo).not.toContain("Redo image");
  expect(photo).not.toContain("Back to my original photo");
  expect(photo).not.toContain("This edit will use FLUX");
  const edited = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{
        ...view,
        variants: [
          {
            ...view.variants[0],
            pictures: [
              {
                ...view.variants[0].pictures[0],
                source: "user_photo",
                switchNote: "",
              },
              {
                ...view.variants[0].pictures[0],
                id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
                source: "ai",
                versionNote: "Edited with FLUX.",
              },
            ],
          },
        ],
      }}
    />,
  );
  expect(edited).toContain("Back to my original photo");
  expect(edited).toContain("Change with my notes · up to $0.179");
  expect(edited).toContain("Precise edit · up to $0.166");
  expect(edited).not.toContain("Redo image");
  expect(edited).not.toContain("hover:");
  const plain = renderToStaticMarkup(<DraftScreen workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" view={view} />);
  expect(plain).not.toContain("Adjust photo");
  expect(plain).not.toContain("Edit adjustments");
  expect(plain).not.toContain("Back to my original photo");
  expect(plain).toContain("Redo image · up to $0.15");
});

test("a photo that does not fit the idea shows the warning and both choices", () => {
  const html = renderToStaticMarkup(
    <DraftScreen
      workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
      view={{
        ...view,
        notice: "",
        variants: [
          {
            ...view.variants[0],
            photoFit: { note: "Football tailgate", costHeading: "Up to $0.05 per version" },
          },
        ],
      }}
    />,
  );
  expect(html).toContain("Your photo doesn&#x27;t match this idea. Write from the photo instead?");
  expect(html).toContain("Write from the photo");
  expect(html).toContain("Keep my idea");
  expect(html).toContain("Up to $0.05 per version");
  expect(html).toContain("value=\"Football tailgate\"");
  expect(html).toContain("flex-col");
  expect(html).toContain("/ 200 characters");
});
