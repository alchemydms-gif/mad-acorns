import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

import { BriefScreen } from "@/components/brief-screen";
import { PLAIN_STYLE, emptyAnswers, type CreativeBrief } from "@/lib/brief-schema";
import { IMAGE_REWRITE_NOTE, PICK_HANDLE_MESSAGE, POST_CAP_MESSAGE } from "@/lib/brief-view";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const handleId = "22222222-2222-4222-8222-222222222222";

const brief: CreativeBrief = {
  idea: {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Homemade gift",
    hook: "This year everyone's getting hot sauce.",
    why: "Timely.",
    source: "From the season",
    remix: "",
  },
  inspiration: { note: "Made hot sauce.", items: [{ kind: "image", label: "kitchen.png" }] },
  handles: [
    {
      id: handleId,
      name: "@dave.grows",
      platform: "Instagram",
      learnedStyle: PLAIN_STYLE,
      wordsToAvoid: ["#blessed"],
    },
  ],
  tones: ["Funny"],
  postType: "Single image",
  look: "Phone-camera style",
  goal: "Just for fun",
  takeaway: "Wear gloves.",
  mustInclude: "Habaneros from the garden.",
  callToAction: "Ask a question",
  timing: "this weekend",
  angle: "A homemade gift feels personal.",
  keyMessage: "Homemade hot sauce beats a store gift.",
  visualConcept: "A jar of red sauce on a wooden table.",
  pictureDirection: "",
  imagePrompt: "A glass jar of red sauce on a wooden table.",
  imageAspectRatio: "",
  ownPhoto: { fileName: "kitchen.png", path: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/own.png" },
  variations: 2,
};

function htmlFor(handles = brief.handles, capUsd = 0, typicalPerVersionUsd: number | null = null) {
  return renderToStaticMarkup(
    <BriefScreen
      workspaceId={workspaceId}
      workspaceName="Dave"
      spendUsd={0}
      capUsd={capUsd}
      updatedAt="2026-12-05T00:00:00.000Z"
      version={1}
      brief={{ ...brief, handles }}
      answers={{ ...emptyAnswers(), variations: 2, handleIds: handles.map((handle) => handle.id) }}
      handles={[{ id: handleId, name: "@dave.grows", platform: "Instagram", defaultTones: ["Funny"] }]}
      estimate={{ perVersionUsd: 0.3324, totalUsd: 0.6648 }}
      typicalPerVersionUsd={typicalPerVersionUsd}
      draftState="none"
    />,
  );
}

test("each photo on the brief offers how to use it, with likeness and an as-is logo choice", () => {
  const photoId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const otherId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const path = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/headshot.png";
  const html = renderToStaticMarkup(
    <BriefScreen
      workspaceId={workspaceId}
      workspaceName="Dave"
      spendUsd={0}
      capUsd={0}
      updatedAt="2026-12-05T00:00:00.000Z"
      version={1}
      brief={{
        ...brief,
        inspiration: {
          note: "",
          items: [
            {
              kind: "image",
              label: "headshot.png",
              id: photoId,
              path,
              contentType: "image/png",
              use: "likeness",
              consent: false,
            },
            {
              kind: "image",
              label: "logo.png",
              id: otherId,
              path: path.replace("headshot", "logo"),
              contentType: "image/png",
              use: "inspiration",
              consent: false,
            },
          ],
        },
      }}
      answers={{ ...emptyAnswers(), variations: 1, handleIds: [handleId] }}
      handles={[{ id: handleId, name: "@dave.grows", platform: "Instagram", defaultTones: ["Funny"] }]}
      estimate={{ perVersionUsd: 0.33, totalUsd: 0.33 }}
      typicalPerVersionUsd={null}
      draftState="none"
    />,
  );
  expect(html).toContain("How to use this photo");
  expect(html).toContain("Inspiration");
  expect(html).toContain("Keep likeness (people)");
  expect(html).toContain("Use exactly as-is (logos)");
  expect(html).not.toContain("Coming soon");
  expect(html).toContain("Add a logo");
  expect(html).toContain("I have this person&#x27;s OK to use their photo");
  expect(html).toContain("Check “I have this person&#x27;s OK to use their photo” before this post can be made.");
});

test("the brief logo picker starts from the handle's usual logo", () => {
  const logoId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const html = renderToStaticMarkup(
    <BriefScreen
      workspaceId={workspaceId}
      workspaceName="Dave"
      spendUsd={0}
      capUsd={0}
      updatedAt="2026-12-07T00:00:00.000Z"
      version={1}
      brief={brief}
      answers={{ ...emptyAnswers(), variations: 2, handleIds: [handleId] }}
      handles={[
        {
          id: handleId,
          name: "@dave.grows",
          platform: "Instagram",
          defaultTones: ["Funny"],
          defaultLogoId: logoId,
          logoCorner: "bottom-right",
          logoSizePercent: 12,
          logoMarginPercent: 3,
        },
      ]}
      logoLibrary={[{ id: logoId, name: "Garden mark" }]}
      estimate={{ perVersionUsd: 0.33, totalUsd: 0.66 }}
      typicalPerVersionUsd={null}
      draftState="none"
    />,
  );
  expect(html).toContain("Garden mark");
  expect(html).toContain("Bottom right");
  expect(html).toContain("Size (% of width)");
  expect(html).toContain("Add a logo");
  expect(html).toContain("The picture model never sees it");
});

test("the brief screen shows every field, the live cost, and a make button", () => {
  const html = htmlFor();
  expect(html).toContain("Check the brief");
  expect(html).toContain("This year everyone&#x27;s getting hot sauce.");
  expect(html).toContain("Homemade gift");
  expect(html).toContain("kitchen.png");
  expect(html).toContain("Note: Made hot sauce.");
  expect(html).toContain("Funny");
  expect(html).toContain("Default");
  expect(html).toContain("Just for fun");
  expect(html).toContain("Wear gloves.");
  expect(html).toContain("@dave.grows");
  expect(html).toContain("Single image");
  expect(html).toContain("Phone-camera style");
  expect(html).toContain("Habaneros from the garden.");
  expect(html).toContain("Ask a question");
  expect(html).toContain("this weekend");
  expect(html).toContain("Words to avoid: #blessed");
  expect(html).toContain(PLAIN_STYLE);
  expect(html).toContain(">2<");
  expect(html).toContain("Caption prompts");
  expect(html).toContain("Image prompt");
  expect(html).not.toContain("See the prompt");
  expect(html).toContain("A homemade gift feels personal.");
  expect(html).toContain("at most 2200 characters");
  expect(html).toContain("hook, then body, then payoff, then call to action");
  expect(html).toContain("Picture direction");
  expect(html).toContain("0 / 500");
  expect(html).toContain("close-up, warm evening light, no people, leave the top third empty");
  expect(html).toContain("Picture shape");
  expect(html).toContain("Aspect ratio: 4:5");
  expect(html).not.toContain("Instagram 4:5");
  expect(html).toContain("Maximum cost");
  expect(html).toContain("Up to $0.66");
  expect(html).not.toContain("Typically about");
  expect(html).toContain("2 versions × (1 handle × caption + 1 image).");
  expect(html).toContain(IMAGE_REWRITE_NOTE);
  expect(html).toContain("Dave&#x27;s key");
  expect(html).toContain("Make the posts");
  expect(html).not.toContain("Later");
  expect(html).not.toContain("Making the post comes in a later update.");
  expect(html).toContain(POST_CAP_MESSAGE);
  expect(html).toContain("disabled=\"\"");
  expect(html).not.toContain("about $0.05");
});

test("no handles asks for one, and room under the cap does not warn", () => {
  expect(htmlFor([])).toContain(PICK_HANDLE_MESSAGE);
  const under = htmlFor(brief.handles, 20);
  expect(under).not.toContain(POST_CAP_MESSAGE);
  expect(under).not.toContain("disabled=\"\"");
  expect(under).toContain("Make the posts");
  expect(under).toContain("$20.00 left");
  expect(htmlFor(brief.handles, 0, 0.04)).toContain("Typically about $0.04 per version");
  const second = "33333333-3333-4333-8333-333333333333";
  const two = htmlFor([
    brief.handles[0],
    { id: second, name: "@dave.grows", platform: "X", learnedStyle: "Short.", wordsToAvoid: [] },
  ]);
  expect(two).toContain("at most 2200 characters");
  expect(two).toContain("at most 280 characters");
  expect(two).toContain("Aspect ratio: 4:5");
  expect(two).not.toContain("X 16:9");
  expect(two).not.toContain("Not written yet");
});
