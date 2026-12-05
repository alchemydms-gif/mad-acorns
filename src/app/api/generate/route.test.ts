import { beforeEach, expect, test, vi } from "vitest";

vi.mock("next/server", () => ({
  connection: async () => {},
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

vi.mock("@/lib/ai/gateway", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ai/gateway")>("@/lib/ai/gateway");
  return { ...actual, generate: vi.fn() };
});

import { generate, SpendCapError } from "@/lib/ai/gateway";
import { createClient } from "@/lib/supabase/server";
import { POST } from "./route";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function client(options: { userId: string | null; admin: boolean; member: boolean }) {
  return {
    auth: {
      getUser: async () => ({ data: { user: options.userId ? { id: options.userId } : null } }),
    },
    from(table: string) {
      const result =
        table === "app_admins"
          ? { data: options.admin ? [{ user_id: options.userId }] : [], error: null }
          : {
              data: options.member ? { workspace_id: workspaceId } : null,
              error: null,
            };
      const chain = {
        select: () => chain,
        eq: () => chain,
        limit: async () => result,
        maybeSingle: async () => result,
      };
      return chain;
    },
  };
}

function asClient(options: Parameters<typeof client>[0]) {
  return client(options) as unknown as Awaited<ReturnType<typeof createClient>>;
}

function call(body: unknown) {
  return POST(
    new Request("http://localhost/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

const promptBody = {
  workspaceId,
  assetType: "image",
  qualityTier: "standard",
  prompt: "a red maple leaf",
};

beforeEach(() => {
  vi.mocked(generate).mockReset();
});

test("a signed-out call is refused before a model call", async () => {
  vi.mocked(createClient).mockResolvedValue(
    asClient({ userId: null, admin: false, member: false }),
  );
  const response = await call(promptBody);
  expect(response.status).toBe(401);
  expect(generate).not.toHaveBeenCalled();
});

test("a signed-in non-admin cannot call the route", async () => {
  vi.mocked(createClient).mockResolvedValue(
    asClient({ userId, admin: false, member: true }),
  );
  const response = await call(promptBody);
  expect(response.status).toBe(403);
  await expect(response.json()).resolves.toEqual({
    ok: false,
    error: "Only the app admin can try a generation.",
  });
  expect(generate).not.toHaveBeenCalled();
});

test("an app admin gets the model, fallback note, cost, and tokens", async () => {
  vi.mocked(createClient).mockResolvedValue(
    asClient({ userId, admin: true, member: true }),
  );
  vi.mocked(generate).mockResolvedValue({
    generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    modelId: "openai/gpt-image-2.6-sunburst",
    reply: "Image ready.",
    inputTokens: 12,
    outputTokens: 34,
    imageCount: 1,
    costUsd: 0.0412,
    images: ["data:image/png;base64,aaaa"],
    fallbackNote: "Made by openai/gpt-image-2.6-sunburst because microsoft/mai-image-2.7 declined this prompt.",
  });

  const response = await call(promptBody);
  expect(response.status).toBe(200);
  const payload = await response.json();
  expect(payload).toMatchObject({
    ok: true,
    modelId: "openai/gpt-image-2.6-sunburst",
    costUsd: 0.0412,
    inputTokens: 12,
    outputTokens: 34,
    imageCount: 1,
    fallbackNote: "Made by openai/gpt-image-2.6-sunburst because microsoft/mai-image-2.7 declined this prompt.",
  });
  expect(generate).toHaveBeenCalledWith({
    workspaceId,
    userId,
    assetType: "image",
    qualityTier: "standard",
    prompt: "a red maple leaf",
  });
});

test("the monthly cap still stops an admin before any model call", async () => {
  vi.mocked(createClient).mockResolvedValue(
    asClient({ userId, admin: true, member: true }),
  );
  vi.mocked(generate).mockRejectedValue(
    new SpendCapError("This workspace's monthly cap is $0, so generation is turned off."),
  );
  const response = await call(promptBody);
  expect(response.status).toBe(402);
  await expect(response.json()).resolves.toEqual({
    ok: false,
    error: "This workspace's monthly cap is $0, so generation is turned off.",
  });
});

test("an admin who is not a member of the workspace cannot spend it", async () => {
  vi.mocked(createClient).mockResolvedValue(
    asClient({ userId, admin: true, member: false }),
  );
  const response = await call(promptBody);
  expect(response.status).toBe(403);
  await expect(response.json()).resolves.toEqual({
    ok: false,
    error: "You are not a member of that workspace.",
  });
  expect(generate).not.toHaveBeenCalled();
});
