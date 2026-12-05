import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

import { BriefScreen } from "@/components/brief-screen";
import { PLAIN_STYLE, emptyAnswers, type CreativeBrief } from "@/lib/brief-schema";
import { MAKE_LATER_MESSAGE, PICK_HANDLE_MESSAGE, POST_CAP_MESSAGE } from "@/lib/brief-view";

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
    />,
  );
}

test("the brief screen shows every field, the live cost, and a later make button", () => {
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
  expect(html).toContain("See the prompt (read-only)");
  expect(html).toContain("never use: #blessed");
  expect(html).toContain("Maximum cost");
  expect(html).toContain("Up to $0.66");
  expect(html).not.toContain("Typically about");
  expect(html).toContain("2 versions × (caption + 1 image), sized for 1 handle.");
  expect(html).toContain("Dave&#x27;s key");
  expect(html).toContain("Make the posts");
  expect(html).toContain("Later");
  expect(html).toContain(MAKE_LATER_MESSAGE);
  expect(html).toContain(POST_CAP_MESSAGE);
  expect(html).toContain("disabled=\"\"");
  expect(html).not.toContain("about $0.05");
});

test("no handles asks for one, and room under the cap does not warn", () => {
  expect(htmlFor([])).toContain(PICK_HANDLE_MESSAGE);
  const under = htmlFor(brief.handles, 20);
  expect(under).not.toContain(POST_CAP_MESSAGE);
  expect(under).toContain("$20.00 left");
  expect(htmlFor(brief.handles, 0, 0.04)).toContain("Typically about $0.04 per version");
});
