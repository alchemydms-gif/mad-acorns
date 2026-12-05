import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import { CostCeilingError, GatewayError, SpendCapError, type GenerateRequest, type GenerateResult } from "@/lib/ai/gateway";
import {
  CAP_MESSAGE,
  CAP_OFF_MESSAGE,
  CEILING_MESSAGE,
  FAILURE_MESSAGE,
  NO_EXAMPLES_MESSAGE,
  REFUSAL_MESSAGE,
  SCREENSHOT_READ_MESSAGE,
  UNKNOWN_HANDLE_MESSAGE,
  UNKNOWN_WORKSPACE_MESSAGE,
} from "@/lib/style-source";
import { learnHandleStyle, styleAccessProblem, styleErrorMessage } from "./style-learn";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const userId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const handleId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const handleRow = {
  id: handleId,
  workspace_id: workspaceId,
  platform: "Instagram",
  name: "@dave.grows",
  learned_summary: "",
  kept_post_count: 0,
  default_tones: [],
  audience: "",
  words_to_avoid: [],
  examples: "",
  last_learned_at: null,
  learned_from: "",
  created_at: "2026-12-05T00:00:00.000Z",
  updated_at: "2026-12-05T00:00:00.000Z",
};

function shot(id: string, createdAt: string) {
  return {
    id,
    workspace_id: workspaceId,
    handle_id: handleId,
    path: `${workspaceId}/${handleId}/${id}.png`,
    size_bytes: 10,
    content_type: "image/png",
    created_at: createdAt,
  };
}

function fakeClient(options: {
  handle?: Record<string, unknown> | null;
  shots?: Record<string, unknown>[];
  downloadFails?: boolean;
  trace: string[];
}): SupabaseClient {
  return {
    from(table: string) {
      let op = "select";
      const builder = {
        select() {
          return builder;
        },
        update(value: unknown) {
          op = "update";
          options.trace.push(`update:${table}:${JSON.stringify(value)}`);
          return builder;
        },
        eq() {
          return builder;
        },
        order() {
          return builder;
        },
        maybeSingle() {
          if (table !== "handles") return Promise.resolve({ data: null, error: null });
          return Promise.resolve({ data: op === "update" ? options.handle : options.handle, error: null });
        },
        then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
          const result =
            table === "handle_example_screenshots"
              ? { data: options.shots ?? [], error: null }
              : { data: [], error: null };
          return Promise.resolve(result).then(onFulfilled, onRejected);
        },
      };
      options.trace.push(`from:${table}`);
      return builder;
    },
    storage: {
      from(bucket: string) {
        return {
          download(path: string) {
            options.trace.push(`download:${bucket}:${path}`);
            if (options.downloadFails) return Promise.resolve({ data: null, error: { message: "missing" } });
            const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]);
            return Promise.resolve({ data: { arrayBuffer: async () => bytes.buffer }, error: null });
          },
        };
      },
    },
  } as unknown as SupabaseClient;
}

function caller(generateImpl?: (request: GenerateRequest) => Promise<GenerateResult>) {
  return {
    workspaceId,
    userId,
    handleId,
    examples: "Wear gloves. Trust me.",
    memberWorkspaceIds: [workspaceId],
    now: new Date("2026-12-05T18:00:00.000Z"),
    generateImpl,
  };
}

test("only a member of the handle's workspace can learn its style", () => {
  expect(styleAccessProblem({ memberWorkspaceIds: [], workspaceId, handleWorkspaceId: workspaceId })).toBe(
    UNKNOWN_WORKSPACE_MESSAGE,
  );
  expect(styleAccessProblem({ memberWorkspaceIds: [workspaceId], workspaceId, handleWorkspaceId: otherId })).toBe(
    UNKNOWN_HANDLE_MESSAGE,
  );
  expect(styleAccessProblem({ memberWorkspaceIds: [workspaceId], workspaceId, handleWorkspaceId: null })).toBe(
    UNKNOWN_HANDLE_MESSAGE,
  );
  expect(styleAccessProblem({ memberWorkspaceIds: [workspaceId], workspaceId, handleWorkspaceId: workspaceId })).toBe(
    null,
  );
});

test("refuses another workspace, a missing handle, and an empty profile before any model call", async () => {
  const trace: string[] = [];
  const generateImpl = async () => {
    throw new Error("generate should not run");
  };
  await expect(
    learnHandleStyle(fakeClient({ trace }), {
      ...caller(generateImpl),
      workspaceId: otherId,
      memberWorkspaceIds: [workspaceId],
    }),
  ).rejects.toThrow(UNKNOWN_WORKSPACE_MESSAGE);
  expect(trace).toEqual([]);

  await expect(
    learnHandleStyle(fakeClient({ handle: { ...handleRow, workspace_id: otherId }, trace }), caller(generateImpl)),
  ).rejects.toThrow(UNKNOWN_HANDLE_MESSAGE);
  expect(trace.some((line) => line.startsWith("download:"))).toBe(false);

  await expect(
    learnHandleStyle(fakeClient({ handle: null, trace }), caller(generateImpl)),
  ).rejects.toThrow(UNKNOWN_HANDLE_MESSAGE);

  await expect(
    learnHandleStyle(fakeClient({ handle: handleRow, trace }), { ...caller(generateImpl), examples: "  \n" }),
  ).rejects.toThrow(NO_EXAMPLES_MESSAGE);
  expect(trace.some((line) => line.startsWith("update:"))).toBe(false);
});

test("learns from the capped posts and the newest screenshots, then saves the summary", async () => {
  const trace: string[] = [];
  const shots = [
    shot("11111111-1111-4111-8111-111111111111", "2026-12-01T00:00:00.000Z"),
    shot("22222222-2222-4222-8222-222222222222", "2026-12-03T00:00:00.000Z"),
    shot("33333333-3333-4333-8333-333333333333", "2026-12-02T00:00:00.000Z"),
  ];
  const seen: GenerateRequest[] = [];
  const learned = await learnHandleStyle(fakeClient({ handle: handleRow, shots, trace }), {
    ...caller(async (request) => {
      seen.push(request);
      return {
        generationId: "1",
        modelId: "fixture/style",
        reply: JSON.stringify({
          voice: "Short and jokey",
          typicalLength: "a few sentences",
          emojiAndHashtags: "one emoji",
          structure: "a joke, then a question",
          recurringPhrases: "trust me",
          avoid: "long lectures",
        }),
        inputTokens: 10,
        outputTokens: 20,
        imageCount: null,
        costUsd: 0,
      };
    }),
    examples: ["one", "two", "three", "four", "five", "six", "seven"].join("\n"),
  });
  expect(seen).toHaveLength(1);
  expect(seen[0]?.assetType).toBe("text");
  expect(seen[0]?.qualityTier).toBe("standard");
  expect(seen[0]?.prompt).toContain("6. six");
  expect(seen[0]?.prompt).not.toContain("seven");
  expect(seen[0]?.prompt).not.toContain("/object/");
  expect(seen[0]?.images).toHaveLength(2);
  expect(seen[0]?.images?.[0]?.base64).not.toMatch(/^https?:/);
  const downloads = trace.filter((line) => line.startsWith("download:"));
  expect(downloads).toEqual([
    `download:handle-example-screenshots:${shots[2].path}`,
    `download:handle-example-screenshots:${shots[1].path}`,
  ]);
  expect(learned.summary).toContain("Voice: Short and jokey");
  expect(learned.notice).toContain("the first 6 of 7 posts");
  expect(learned.notice).toContain("the 2 newest of 3 screenshots");
  const update = trace.find((line) => line.startsWith("update:handles:"));
  expect(update).toContain("learned_summary");
  expect(update).toContain("learned_from");
  expect(update).toContain("2026-12-05T18:00:00.000Z");
  expect(update).not.toContain("default_tones");
  expect(update).not.toContain("words_to_avoid");
  expect(learned.learnedFrom).toContain("seven");
});

test("a screenshot that will not open does not call the model", async () => {
  const trace: string[] = [];
  await expect(
    learnHandleStyle(
      fakeClient({
        handle: handleRow,
        shots: [shot("11111111-1111-4111-8111-111111111111", "2026-12-03T00:00:00.000Z")],
        downloadFails: true,
        trace,
      }),
      { ...caller(), examples: "" },
    ),
  ).rejects.toThrow(SCREENSHOT_READ_MESSAGE);
  expect(trace.some((line) => line.startsWith("update:"))).toBe(false);
});

test("turns a refusal, a failure, and a ceiling into plain sentences", () => {
  expect(styleErrorMessage(new CostCeilingError("over the ceiling for anthropic/claude-sonnet-5.5"))).toBe(
    CEILING_MESSAGE,
  );
  expect(styleErrorMessage(new GatewayError("anthropic/claude-sonnet-5.5 declined this prompt.", 422))).toBe(
    REFUSAL_MESSAGE,
  );
  expect(styleErrorMessage(new GatewayError("OpenRouter returned 503.", 502))).toBe(FAILURE_MESSAGE);
  expect(styleErrorMessage(new SpendCapError("This call could cost up to $0.05 and $0.00 is left this month."))).toBe(
    CAP_MESSAGE,
  );
  expect(styleErrorMessage(new SpendCapError("This workspace's monthly cap is $0, so generation is turned off."))).toBe(
    CAP_OFF_MESSAGE,
  );
  expect(CEILING_MESSAGE).not.toMatch(/anthropic|\$/);
  expect(REFUSAL_MESSAGE).not.toMatch(/anthropic|claude/);
});
