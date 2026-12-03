import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { CostCeilingError, GatewayError, SpendCapError, generate, type GenerateRequest } from "./gateway";

const KEY = "unit-test-openrouter-key";
const workspaceId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";

const request: GenerateRequest = {
  workspaceId,
  userId,
  assetType: "text",
  qualityTier: "draft",
  prompt: "  Say hello  ",
};

type ModelRow = {
  asset_type: string;
  quality_tier: string;
  model_id: string;
  max_cost_usd: string;
  max_output_tokens: number;
  max_prompt_usd_per_million: string;
  max_completion_usd_per_million: string;
  max_image_usd: string;
  enabled: boolean;
};

// "Say hello" is 9 characters. At $1/M and 100 output tokens the worst case is $0.000109.
const draft: ModelRow = {
  asset_type: "text",
  quality_tier: "draft",
  model_id: "openrouter/auto",
  max_cost_usd: "1.000000",
  max_output_tokens: 100,
  max_prompt_usd_per_million: "1.000000",
  max_completion_usd_per_million: "1.000000",
  max_image_usd: "0",
  enabled: true,
};

const successBody = {
  choices: [{ message: { content: "Hello there" } }],
  usage: { prompt_tokens: 11, completion_tokens: 4, cost: 0.012345 },
};

function chain(result: { data: unknown; error: { message: string } | null }) {
  const filter = {
    eq() {
      return filter;
    },
    maybeSingle() {
      return Promise.resolve(result);
    },
    single() {
      return Promise.resolve(result);
    },
  };
  return filter;
}

function setup(options: {
  model?: ModelRow | null;
  spend?: { monthly_spend_cap_usd: string; spend_usd: string } | null;
  spendError?: string;
  insertError?: string;
  apiKey?: string;
  status?: number;
  body?: unknown;
  raw?: string;
  fetchError?: Error;
} = {}) {
  const inserted: Record<string, unknown>[] = [];
  const requests: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    requests.push({ url: String(url), init });
    if (options.fetchError) throw options.fetchError;
    if (options.raw !== undefined) return new Response(options.raw, { status: options.status ?? 200 });
    return Response.json(options.body ?? successBody, { status: options.status ?? 200 });
  }) as typeof fetch;

  const supabase = {
    from(table: string) {
      if (table === "model_configs") {
        return {
          select: () =>
            chain({
              data: options.model === undefined ? draft : options.model,
              error: null,
            }),
        };
      }
      if (table === "workspace_monthly_spend") {
        return {
          select: () =>
            chain({
              data: options.spend === undefined ? { monthly_spend_cap_usd: "0.300000", spend_usd: "0.100000" } : options.spend,
              error: options.spendError ? { message: options.spendError } : null,
            }),
        };
      }
      if (table === "generations") {
        return {
          insert(row: Record<string, unknown>) {
            inserted.push(row);
            return {
              select: () =>
                chain({
                  data: options.insertError ? null : { id: "gen-1" },
                  error: options.insertError ? { message: options.insertError } : null,
                }),
            };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  } as unknown as SupabaseClient;

  return {
    deps: { supabase, fetchImpl, apiKey: options.apiKey === undefined ? KEY : options.apiKey },
    inserted,
    requests,
  };
}

test("refuses when spend plus the worst case would exceed the cap", async () => {
  const { deps, requests, inserted } = setup({
    spend: { monthly_spend_cap_usd: "0.100000", spend_usd: "0.100000" },
  });
  await expect(generate(request, deps)).rejects.toBeInstanceOf(SpendCapError);
  await expect(generate(request, deps)).rejects.toThrow(/\$0\.000109/);
  expect(requests).toHaveLength(0);
  expect(inserted).toHaveLength(0);
});

test("refuses when the worst case is over the model ceiling, with no OpenRouter call", async () => {
  const { deps, requests, inserted } = setup({
    model: { ...draft, max_cost_usd: "0.000050" },
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
  });
  await expect(generate(request, deps)).rejects.toBeInstanceOf(CostCeilingError);
  expect(requests).toHaveLength(0);
  expect(inserted).toHaveLength(0);
});

test("refuses video and audio because OpenRouter has no price ceiling for them", async () => {
  for (const assetType of ["video", "audio"] as const) {
    const { deps, requests } = setup({
      model: { ...draft, asset_type: assetType, quality_tier: "draft" },
    });
    await expect(generate({ ...request, assetType }, deps)).rejects.toBeInstanceOf(CostCeilingError);
    expect(requests).toHaveLength(0);
  }
});

test("refuses when the monthly cap is 0, even for a free model", async () => {
  const { deps, requests, inserted } = setup({
    apiKey: "",
    spend: { monthly_spend_cap_usd: "0", spend_usd: "0" },
  });
  await expect(generate(request, deps)).rejects.toThrow(SpendCapError);
  await expect(generate(request, deps)).rejects.toThrow("monthly cap is $0");
  expect(requests).toHaveLength(0);
  expect(inserted).toHaveLength(0);
});

test("allows a call that lands on the cap, logs the row, and records provider cost", async () => {
  process.env.OPENROUTER_MODEL = "vendor/should-not-run";
  try {
    const { deps, requests, inserted } = setup({
      spend: { monthly_spend_cap_usd: "0.100109", spend_usd: "0.100000" },
    });
    const result = await generate(request, deps);
    expect(result).toMatchObject({
      generationId: "gen-1",
      modelId: "openrouter/auto",
      reply: "Hello there",
      inputTokens: 11,
      outputTokens: 4,
      imageCount: null,
      costUsd: 0.012345,
    });
    expect(inserted).toEqual([
      {
        workspace_id: workspaceId,
        user_id: userId,
        model_id: "openrouter/auto",
        prompt: "Say hello",
        input_tokens: 11,
        output_tokens: 4,
        image_count: null,
        cost_usd: 0.012345,
      },
    ]);
    expect(requests).toHaveLength(1);
    const body = JSON.parse(String(requests[0]?.init?.body));
    expect(body).toMatchObject({
      model: "openrouter/auto",
      messages: [{ role: "user", content: "Say hello" }],
      max_tokens: 100,
      provider: { max_price: { prompt: 1, completion: 1 } },
      usage: { include: true },
    });
    expect(body.provider.max_price.image).toBeUndefined();
    expect(body.modalities).toBeUndefined();
    expect(result.warning).toBeUndefined();
    expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/chat/completions");
  } finally {
    delete process.env.OPENROUTER_MODEL;
  }
});

test("logs the image count for an image model", async () => {
  const { deps, inserted, requests } = setup({
    model: {
      ...draft,
      asset_type: "image",
      quality_tier: "draft",
      model_id: "google/gemini-3.1-flash-lite-image",
      max_cost_usd: "0.050000",
      max_image_usd: "0.040000",
    },
    spend: { monthly_spend_cap_usd: "1.000000", spend_usd: "0" },
    body: {
      choices: [{ message: { content: "", images: [{}, {}] } }],
      usage: { prompt_tokens: 8, completion_tokens: 1, cost: 0.04 },
    },
  });
  const result = await generate({ ...request, assetType: "image" }, deps);
  expect(result.imageCount).toBe(2);
  expect(result.reply).toBe("Image ready.");
  expect(result.costUsd).toBe(0.04);
  expect(inserted[0]?.image_count).toBe(2);
  const body = JSON.parse(String(requests[0]?.init?.body));
  expect(body.modalities).toEqual(["image", "text"]);
  expect(body.max_tokens).toBe(100);
  expect(body.provider.max_price).toEqual({ prompt: 1, completion: 1, image: 0.04 });
});

test("logs the real cost when OpenRouter charges more than the ceiling", async () => {
  const { deps, inserted } = setup({
    model: { ...draft, max_cost_usd: "0.010000" },
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: {
      choices: [{ message: { content: "Hello there" } }],
      usage: { prompt_tokens: 11, completion_tokens: 4, cost: 0.5 },
    },
  });
  const result = await generate(request, deps);
  expect(result.costUsd).toBe(0.5);
  expect(result.warning).toMatch(/over the \$0\.01 ceiling/);
  expect(inserted[0]?.cost_usd).toBe(0.5);
});

test("a failed OpenRouter call logs nothing billable", async () => {
  const cases = [
    { fetchError: new Error("socket hang up") },
    { status: 502, body: { error: { message: "overloaded" }, usage: { cost: 9 } } },
    { status: 200, raw: "not json" },
    { body: { choices: [{ message: { content: "  " } }], usage: { cost: 0.01, prompt_tokens: 3 } } },
    { body: { choices: [{ message: { content: "Hi" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } } },
  ];
  for (const options of cases) {
    const { deps, inserted, requests } = setup(options);
    const error = await generate(request, deps).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(GatewayError);
    expect(error).not.toBeInstanceOf(SpendCapError);
    expect(inserted).toHaveLength(0);
    expect(requests.length).toBeLessThanOrEqual(1);
  }
});

test("the log insert failure does not call OpenRouter again", async () => {
  const { deps, requests } = setup({ insertError: "disk full" });
  await expect(generate(request, deps)).rejects.toThrow(/generation log could not be saved/);
  expect(requests).toHaveLength(1);
});

test("the key is sent to OpenRouter and never returned or logged", async () => {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  );
  try {
    const leaked = setup({
      status: 401,
      body: { error: { message: `refused ${KEY}` } },
    });
    const error = await generate(request, leaked.deps).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(GatewayError);
    expect(String(error)).not.toContain(KEY);
    expect((error as Error).stack ?? "").not.toContain(KEY);
    expect(String(error)).toContain("[redacted]");
    expect(leaked.requests[0]?.init?.headers).toMatchObject({ Authorization: `Bearer ${KEY}` });

    const echoed = setup({
      body: {
        choices: [{ message: { content: `echo ${KEY}` } }],
        usage: { prompt_tokens: 2, completion_tokens: 2, cost: 0.001 },
      },
    });
    const result = await generate(request, echoed.deps);
    expect(JSON.stringify(result)).not.toContain(KEY);
    expect(result.reply).toBe("echo [redacted]");
    expect(JSON.stringify(echoed.inserted)).not.toContain(KEY);
    expect(JSON.stringify(spies.map((spy) => spy.mock.calls))).not.toContain(KEY);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("only the gateway calls OpenRouter", () => {
  const src = join(import.meta.dirname, "../..");
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path);
        continue;
      }
      if (!/\.(ts|tsx|mjs)$/.test(path) || path.endsWith("gateway.test.ts")) continue;
      const text = readFileSync(path, "utf8");
      const rel = path.slice(src.length + 1);
      const gateway = path.endsWith(`${join("lib", "ai", "gateway.ts")}`);
      if (text.includes("process.env.OPENROUTER_MODEL")) offenders.push(`${rel} reads OPENROUTER_MODEL`);
      if (!gateway && text.includes("openrouter.ai")) offenders.push(`${rel} calls OpenRouter`);
      if (!gateway && text.includes("OPENROUTER_API_KEY")) offenders.push(`${rel} reads the API key`);
      if (text.includes("use client") && text.includes("@/lib/ai/gateway")) {
        offenders.push(`${rel} imports the gateway into the client`);
      }
    }
  };
  walk(src);
  expect(offenders).toEqual([]);
});
