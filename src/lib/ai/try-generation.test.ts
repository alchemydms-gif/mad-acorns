import { expect, test, vi } from "vitest";
import { SpendCapError, type GenerateRequest, type GenerateResult } from "@/lib/ai/gateway";
import { ModelConfigError } from "@/lib/ai/models";
import { tryGenerationResponse, type MemberCheck, type TryGenerationDeps } from "@/lib/ai/try-generation";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const made: GenerateResult = {
  generationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  modelId: "openai/gpt-image-2.6-sunburst",
  reply: "Image ready.",
  inputTokens: 12,
  outputTokens: 4,
  imageCount: 1,
  costUsd: 0.0412,
  images: ["data:image/png;base64,abc"],
  fallbackNote: "Made by openai/gpt-image-2.6-sunburst because microsoft/mai-image-2.7 declined this prompt.",
};

function jsonRequest(body: unknown): Request {
  return new Request("http://localhost/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function harness(overrides: Partial<TryGenerationDeps> = {}) {
  const generate = vi.fn<(request: GenerateRequest) => Promise<GenerateResult>>(async () => made);
  const memberOf = vi.fn<(workspaceId: string) => Promise<MemberCheck>>(async () => "yes");
  const deps: TryGenerationDeps = {
    userId: "user-1",
    isAdmin: true,
    memberOf,
    generate,
    ...overrides,
  };
  return { deps, generate, memberOf };
}

const promptBody = {
  workspaceId,
  assetType: "image",
  qualityTier: "standard",
  prompt: "a red maple leaf",
};

test("a signed-out call is refused before any model call", async () => {
  const { deps, generate, memberOf } = harness({ userId: null, isAdmin: false });
  const response = await tryGenerationResponse(jsonRequest(promptBody), deps);
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ ok: false, error: "Sign in first." });
  expect(generate).not.toHaveBeenCalled();
  expect(memberOf).not.toHaveBeenCalled();
});

test("a signed-in non-admin cannot call the try-a-generation route", async () => {
  const { deps, generate, memberOf } = harness({ isAdmin: false });
  const response = await tryGenerationResponse(jsonRequest(promptBody), deps);
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ ok: false, error: "Not allowed." });
  expect(generate).not.toHaveBeenCalled();
  expect(memberOf).not.toHaveBeenCalled();
});

test("an app admin sees the model, fallback note, cost, and tokens", async () => {
  const { deps, generate } = harness();
  const response = await tryGenerationResponse(
    jsonRequest({ ...promptBody, prompt: "  a red maple leaf  " }),
    deps,
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, ...made });
  expect(generate).toHaveBeenCalledWith({
    workspaceId,
    userId: "user-1",
    assetType: "image",
    qualityTier: "standard",
    prompt: "a red maple leaf",
  });
});

test("an app admin still stops at the monthly cap and at a missing membership", async () => {
  const capped = harness({
    generate: async () => {
      throw new SpendCapError("This workspace's monthly cap is $0.00.");
    },
  });
  const cap = await tryGenerationResponse(jsonRequest(promptBody), capped.deps);
  expect(cap.status).toBe(402);
  expect(await cap.json()).toEqual({ ok: false, error: "This workspace's monthly cap is $0.00." });

  const outsider = harness({ memberOf: async () => "no" });
  const denied = await tryGenerationResponse(jsonRequest(promptBody), outsider.deps);
  expect(denied.status).toBe(403);
  expect(await denied.json()).toEqual({ ok: false, error: "You are not a member of that workspace." });
  expect(outsider.generate).not.toHaveBeenCalled();

  const broken = harness({ memberOf: async () => "error" });
  const failed = await tryGenerationResponse(jsonRequest(promptBody), broken.deps);
  expect(failed.status).toBe(500);
  expect(await failed.json()).toEqual({ ok: false, error: "Could not check workspace membership." });

  const misconfigured = harness({
    generate: async () => {
      throw new ModelConfigError("No enabled model for image/standard.");
    },
  });
  const config = await tryGenerationResponse(jsonRequest(promptBody), misconfigured.deps);
  expect(config.status).toBe(400);
  expect(await config.json()).toEqual({ ok: false, error: "No enabled model for image/standard." });
});

test("an app admin still has to send a real prompt", async () => {
  const { deps, generate } = harness();
  const badJson = new Request("http://localhost/api/generate", { method: "POST", body: "{" });
  const bad = await tryGenerationResponse(badJson, deps);
  expect(bad.status).toBe(400);
  const empty = await tryGenerationResponse(jsonRequest({ ...promptBody, prompt: "   " }), deps);
  expect(empty.status).toBe(400);
  const long = await tryGenerationResponse(jsonRequest({ ...promptBody, prompt: "a".repeat(1001) }), deps);
  expect(long.status).toBe(400);
  expect(generate).not.toHaveBeenCalled();
});
