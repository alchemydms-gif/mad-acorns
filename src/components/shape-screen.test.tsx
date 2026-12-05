import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));
import { emptyAnswers, type CreativeBrief } from "@/lib/brief-schema";
import { BRIEF_LATER_MESSAGE, VERSION_COST_NOTE } from "@/lib/brief-view";
import { ShapeScreen } from "./shape-screen";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const idea = { title: "The first taste test", hook: "12 peppers, 1 blender, 0 regrets." };
const handles = [{ id: "22222222-2222-4222-8222-222222222222", name: "@dave.grows", platform: "Instagram", defaultTones: ["Funny"] }];

const brief: CreativeBrief = {
  idea: {
    id: "11111111-1111-4111-8111-111111111111",
    title: idea.title,
    hook: idea.hook,
    why: "A reaction.",
    source: "From your note",
    remix: "",
  },
  inspiration: { note: "", items: [] },
  handles: [
    {
      id: handles[0].id,
      name: "@dave.grows",
      platform: "Instagram",
      learnedStyle: "Nothing learned yet. Uses a plain, friendly style.",
      wordsToAvoid: [],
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
  ownPhoto: null,
  variations: 1,
};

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
      brief={null}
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
      brief={null}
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
      brief={null}
    />,
  );
  expect(html).toContain("Anything else?");
  expect(html).toContain("See the brief");
  expect(html).not.toContain("Suggest for me");
  expect(html).toContain("Just for fun");
  expect(html).toContain("Use your own photo");
  expect(html).toContain(VERSION_COST_NOTE);
});

test("a saved brief says the check screen comes later", () => {
  const html = renderToStaticMarkup(
    <ShapeScreen
      workspaceId={workspaceId}
      updatedAt="2026-12-05T00:00:01.000Z"
      step="saved"
      version={1}
      idea={idea}
      handles={handles}
      answers={emptyAnswers()}
      brief={brief}
    />,
  );
  expect(html).toContain("Brief saved");
  expect(html).toContain(BRIEF_LATER_MESSAGE);
  expect(html).toContain("Check the brief");
  expect(html).toContain("Wear gloves.");
  expect(html).toContain("this weekend");
  expect(html).toContain("Nothing learned yet");
  expect(html).toContain('disabled=""');
});
