import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { HistoryScreen } from "@/components/history-screen";
import { assembleHistory, type HistoryBrief, type HistoryDraftInput } from "@/lib/history-view";
import type { HistoryCall } from "@/lib/piece-calls";

const workspace = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const handle = "22222222-2222-4222-8222-222222222222";
const signed = `https://files.example/storage/v1/object/sign/post-draft-images/${workspace}/draft/picture.png?token=short-lived`;

const captionCall: HistoryCall = {
  generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  modelId: "anthropic/claude-opus-5.5",
  prompt: "Follow this brief:\nWear gloves.",
  costUsd: 0.02,
  logged: true,
  fallbackFromModelId: "",
  providerGenerationId: "gen-txtcaptioncheck01",
  costIsActual: true,
  ceilingUsd: 0.1824,
  calledAt: "2026-12-05T15:00:00.000Z",
  refused: false,
};

const brief: HistoryBrief = {
  title: "Homemade gift",
  hook: "This year everyone's getting hot sauce.",
  angle: "A homemade gift feels personal.",
  keyMessage: "Homemade hot sauce beats a store gift.",
  visualConcept: "A jar of red sauce on a wooden table.",
  imagePrompt: "A glass jar of red sauce on a wooden table.",
  postType: "Single image",
  look: "Phone-camera style",
  tones: ["Funny"],
  goal: "",
  takeaway: "",
  mustInclude: "",
  callToAction: "",
  timing: "",
  handles: [{ id: handle, name: "@dave.grows", platform: "Instagram" }],
};

const draft: HistoryDraftInput = {
  id: "77777777-7777-4777-8777-777777777777",
  workspaceId: workspace,
  createdAt: "2026-12-05T15:00:00.000Z",
  status: "ready",
  variant: 1,
  briefVersion: 2,
  imagePath: `${workspace}/draft/picture.png`,
  imageUrl: signed,
  calls: [
    {
      ...captionCall,
      generationId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      modelId: "openai/gpt-image-2.6-sunburst",
      prompt: "A glass jar. Aspect ratio: Instagram 4:5",
      costUsd: 0.04,
      providerGenerationId: "gen-imgpicturecheck01",
      costIsActual: true,
      ceilingUsd: 0.15,
      calledAt: "2026-12-05T15:00:00.000Z",
    },
  ],
  brief,
  captions: [
    {
      id: "cap",
      createdAt: "2026-12-05T15:00:00.000Z",
      handleId: handle,
      handleName: "@dave.grows",
      platform: "Instagram",
      caption: "Wear gloves when you bottle the hot sauce.",
      hashtags: ["#hotsauce"],
      altText: "A jar of red sauce on a wooden table.",
      calls: [captionCall],
    },
  ],
  takes: [],
  pictures: [],
};

test("the history screen is read-only and renders the signed picture, the model, and the cost", () => {
  const entries = assembleHistory(workspace, [draft]);
  const html = renderToStaticMarkup(<HistoryScreen entries={entries} initialOpen={entries[0]?.id} />);
  expect(html).toContain("anthropic/claude-opus-5.5");
  expect(html).toContain("openai/gpt-image-2.6-sunburst");
  expect(html).toContain("$0.06");
  expect(html).toContain("Logged total");
  expect(html).toContain("OpenRouter id gen-txtcaptioncheck01");
  expect(html).toContain("OpenRouter id gen-imgpicturecheck01");
  expect(html).toContain("Ceiling $0.15");
  expect(html).toContain("Wear gloves when you bottle the hot sauce.");
  expect(html).toContain("/object/sign/post-draft-images/");
  expect(html).toContain("token=short-lived");
  expect(html).not.toContain("/object/public/");
  expect(html).toContain("Follow this brief");
  expect(html).not.toContain("Redo");
  expect(html).not.toContain("Make the post");
  expect(html).not.toContain(">Delete<");
  expect(html).toContain("This page only reads what was already made.");
  expect(html).toContain("Open in draft");
  expect(html).toContain(`href="/draft/${draft.id}"`);
  expect(html).not.toContain("Removed member");
});

test("a removed member is named on the history card and on that call", () => {
  const entries = assembleHistory(workspace, [draft], new Set([captionCall.generationId]));
  const html = renderToStaticMarkup(<HistoryScreen entries={entries} initialOpen={entries[0]?.id} />);
  expect(html).toContain("Removed member");
  expect(html).toContain("$0.06");
  expect(html).toContain("anthropic/claude-opus-5.5");
});

test("a public picture address is not rendered", () => {
  const entries = assembleHistory(workspace, [
    { ...draft, imageUrl: signed.replace("/object/sign/", "/object/public/") },
  ]);
  const html = renderToStaticMarkup(<HistoryScreen entries={entries} initialOpen={draft.id} />);
  expect(html).not.toContain("/object/public/");
  expect(html).not.toContain("token=");
  expect(html).toContain("The picture link needs a reload.");
});
