import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  assembleHistory,
  filterHistory,
  historyCountLabel,
  HISTORY_PROMPTS_MISSING,
  summarizeBrief,
  type HistoryBrief,
  type HistoryDraftInput,
} from "@/lib/history-view";
import { parseCalls, pieceCall } from "@/lib/piece-calls";
import type { HistoryCall } from "@/lib/piece-calls";

const workspace = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const other = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const handle = "22222222-2222-4222-8222-222222222222";
const captionGen = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const imageGen = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const signed = `https://files.example/storage/v1/object/sign/post-draft-images/${workspace}/draft-1/picture.png?token=short-lived`;
const redoSigned = `https://files.example/storage/v1/object/sign/post-draft-images/${workspace}/draft-1/redo.png?token=later`;

function call(patch: Partial<HistoryCall> = {}): HistoryCall {
  return {
    generationId: captionGen,
    modelId: "anthropic/claude-opus-5.5",
    prompt: "Follow this brief:\nWear gloves.",
    costUsd: 0.02,
    logged: true,
    fallbackFromModelId: "",
    ...patch,
  };
}

function brief(title: string): HistoryBrief {
  return {
    title,
    hook: `${title} hook`,
    angle: "A homemade gift feels personal.",
    keyMessage: "Homemade hot sauce beats a store gift.",
    visualConcept: "A jar of red sauce on a wooden table.",
    imagePrompt: "A glass jar of red sauce on a wooden table.",
    postType: "Single image",
    look: "Phone-camera style",
    tones: ["Funny"],
    goal: "",
    takeaway: "",
    mustInclude: "Habaneros from the garden.",
    callToAction: "",
    timing: "",
    handles: [{ id: handle, name: "@dave.grows", platform: "Instagram" }],
  };
}

function draft(patch: Partial<HistoryDraftInput> & Pick<HistoryDraftInput, "id" | "createdAt">): HistoryDraftInput {
  return {
    workspaceId: workspace,
    status: "ready",
    variant: 1,
    briefVersion: 2,
    imagePath: `${workspace}/draft/picture.png`,
    imageUrl: signed,
    calls: [call({ generationId: imageGen, modelId: "openai/gpt-image-2.6-sunburst", prompt: "A glass jar. Aspect ratio: Instagram 4:5", costUsd: 0.04 })],
    brief: brief("Homemade gift"),
    captions: [
      {
        id: `${patch.id}-cap`,
        createdAt: patch.createdAt,
        handleId: handle,
        handleName: "@dave.grows",
        platform: "Instagram",
        caption: "Wear gloves when you bottle the hot sauce.",
        hashtags: ["#hotsauce"],
        altText: "A jar of red sauce on a wooden table.",
        calls: [call()],
      },
    ],
    takes: [],
    pictures: [],
    ...patch,
  };
}

test("a piece call keeps the model and the prompt, and only a saved generation counts as logged", () => {
  const logged = pieceCall(
    { generationId: captionGen, modelId: "anthropic/claude-opus-5.5", costUsd: 0.02 },
    "Follow this brief",
  );
  expect(logged.logged).toBe(true);
  expect(logged.modelId).toBe("anthropic/claude-opus-5.5");
  expect(logged.costUsd).toBe(0.02);
  const standIn = pieceCall({ generationId: "fixture", modelId: "fixture/post", costUsd: 0.02 }, "prompt");
  expect(standIn.logged).toBe(false);
  expect(standIn.generationId).toBe("");
  const unlogged = pieceCall(
    { generationId: captionGen, modelId: "anthropic/claude-opus-5.5", costUsd: 0.02, costLogged: false },
    "prompt",
  );
  expect(unlogged.logged).toBe(false);
  expect(parseCalls([logged, { modelId: "", prompt: "" }, "nope"])).toEqual([logged]);
});

test("history shows this workspace only, newest first, with the model, the cost, and a signed picture", () => {
  const older = draft({
    id: "11111111-1111-4111-8111-111111111111",
    createdAt: "2026-11-01T15:00:00.000Z",
    brief: brief("Older garden"),
    briefVersion: 1,
  });
  const newer = draft({
    id: "22222222-2222-4222-8222-222222222222",
    createdAt: "2026-12-05T15:00:00.000Z",
    imageUrl: signed.replace("/object/sign/", "/object/public/"),
    takes: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        createdAt: "2026-12-05T16:00:00.000Z",
        handleId: handle,
        handleName: "@dave.grows",
        platform: "Instagram",
        caption: "A second take, still about the hot sauce.",
        hashtags: ["#secondtake"],
        altText: "The same jar, seen again.",
        calls: [call({ prompt: "Follow this brief:\nSecond take.", costUsd: 0.02 })],
      },
    ],
    pictures: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        createdAt: "2026-12-05T17:00:00.000Z",
        path: `${workspace}/draft/redo.png`,
        url: redoSigned,
        calls: [
          call({
            generationId: imageGen,
            modelId: "openai/gpt-image-2.6-sunburst",
            prompt: "A labeled jar. Aspect ratio: Instagram 4:5",
            costUsd: 0.04,
            fallbackFromModelId: "microsoft/mai-image-2.7",
          }),
        ],
      },
    ],
  });
  const foreign = draft({
    id: "55555555-5555-4555-8555-555555555555",
    workspaceId: other,
    createdAt: "2026-12-06T15:00:00.000Z",
    brief: brief("Someone else's post"),
    captions: [
      {
        ...older.captions[0],
        id: "foreign-cap",
        caption: "workspace-b private caption",
      },
    ],
  });

  const entries = assembleHistory(workspace, [older, foreign, newer]);
  expect(entries.map((entry) => entry.title)).toEqual(["Homemade gift", "Older garden"]);
  expect(entries.some((entry) => entry.searchText.includes("private caption"))).toBe(false);
  expect(entries[0]?.dateLabel).toBe("Dec 5, 2026");
  expect(entries[0]?.captions[0]?.caption).toBe("A second take, still about the hot sauce.");
  expect(entries[0]?.earlier.map((item) => item.label)).toEqual([
    "Earlier caption for @dave.grows on Instagram",
    "Earlier picture",
  ]);
  expect(entries[0]?.earlier[0]?.caption).toBe("Wear gloves when you bottle the hot sauce.");
  expect(entries[0]?.modelLine).toContain("anthropic/claude-opus-5.5");
  expect(entries[0]?.modelLine).toContain("openai/gpt-image-2.6-sunburst");
  expect(entries[0]?.prompts.some((prompt) => prompt.modelLine.includes("microsoft/mai-image-2.7 declined"))).toBe(true);
  expect(entries[0]?.costLabel).toBe("$0.12");
  expect(entries[0]?.pictureUrl).toBe(redoSigned);
  expect(entries[0]?.pictureUrl).not.toContain("/object/public/");
  expect(entries[1]?.pictureUrl).toBe(signed);
  expect(historyCountLabel(entries)).toBe("2 posts · $0.18 spent");

  const readyOnly = filterHistory(entries, { query: "gloves", status: "ready", handle: "@dave.grows · Instagram" });
  expect(readyOnly.map((entry) => entry.id)).toEqual([newer.id, older.id]);
  expect(filterHistory(entries, { query: "", status: "partial", handle: "all" })).toEqual([]);
  expect(filterHistory(entries, { query: "no such post", status: "all", handle: "all" })).toEqual([]);
});

test("an older post without saved calls says so, and a public picture link is dropped", () => {
  const [entry] = assembleHistory(workspace, [
    draft({
      id: "66666666-6666-4666-8666-666666666666",
      createdAt: "2026-12-01T00:00:00.000Z",
      status: "partial",
      calls: [],
      imageUrl: signed.replace("/object/sign/", "/object/public/"),
      captions: [
        {
          id: "old-cap",
          createdAt: "2026-12-01T00:00:00.000Z",
          handleId: handle,
          handleName: "@dave.grows",
          platform: "Instagram",
          caption: "Saved before prompts were copied.",
          hashtags: [],
          altText: "",
          calls: [],
        },
      ],
    }),
  ]);
  expect(entry?.statusLabel).toBe("Not finished");
  expect(entry?.costLabel).toBe("Not saved");
  expect(entry?.modelLine).toBe(HISTORY_PROMPTS_MISSING);
  expect(entry?.pictureUrl).toBeNull();
  expect(entry?.pictureNote).toMatch(/reload/i);
  expect(summarizeBrief({ hook: "only a hook" })).toBeNull();
});

test("history does not call a model, and the migration keeps each workspace's rows", () => {
  const history = readFileSync(join(import.meta.dirname, "history.ts"), "utf8");
  const screen = readFileSync(join(import.meta.dirname, "../components/history-screen.tsx"), "utf8");
  const page = readFileSync(join(import.meta.dirname, "../app/history/page.tsx"), "utf8");
  const make = readFileSync(join(import.meta.dirname, "make-post.ts"), "utf8");
  for (const source of [history, screen, page]) {
    expect(source).not.toContain("generate(");
    expect(source).not.toContain("@/lib/ai/gateway");
    expect(source).not.toContain("openrouter");
    expect(source).not.toContain("makePost");
    expect(source).not.toContain(".delete(");
  }
  expect(history).toContain('.eq("workspace_id", workspaceId)');
  expect(history).toContain("createSignedUrl");
  expect(history).toContain("isDraftImageUrl");
  expect(screen).toContain("isDraftImageUrl");
  expect(make).toContain("pieceCall");

  const sql = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261206040000_post_piece_calls.sql"),
    "utf8",
  );
  expect(sql).toContain("add column if not exists calls");
  expect(sql).toContain("private.is_workspace_member(workspace_id)");
  expect(sql.match(/private\.is_workspace_member\(workspace_id\)/g)?.length).toBe(4);
  expect(sql.toLowerCase()).not.toMatch(/delete\s+from/);
  expect(sql).not.toMatch(/drop\s+table/i);
  expect(sql).not.toMatch(/drop\s+column/i);
  expect(sql.toLowerCase()).not.toMatch(/\btruncate\b/);
});
