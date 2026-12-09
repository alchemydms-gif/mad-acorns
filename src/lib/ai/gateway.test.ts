import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { CostCeilingError, GatewayError, SpendCapError, generate, type GenerateRequest } from "./gateway";
import { PHOTO_FALLBACK_DROPPED, PHOTO_OVER_CEILING_MESSAGE } from "../reference-photos";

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
  request_api?: string;
  image_resolution?: string | null;
  image_quality?: string | null;
  image_aspect_ratio?: string | null;
  fallback_quality_tier?: string | null;
};

type ScriptedResponse = {
  status?: number;
  body?: unknown;
  raw?: string;
  headers?: HeadersInit;
  fetchError?: Error;
};

// "Say hello" is 9 characters. At $1/M and 100 output tokens the worst case is $0.000109.
const draft: ModelRow = {
  asset_type: "text",
  quality_tier: "draft",
  model_id: "example/named-model",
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

function chain(result: { data: unknown; error: { message: string; code?: string } | null }) {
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
  models?: ModelRow[];
  spend?: { monthly_spend_cap_usd: string; spend_usd: string } | null;
  spendSequence?: ({ monthly_spend_cap_usd: string; spend_usd: string } | null)[];
  spendError?: string;
  insertError?: string;
  insertOutcomes?: { error?: string; code?: string; details?: string; hint?: string; id?: string }[];
  apiKey?: string;
  status?: number;
  body?: unknown;
  raw?: string;
  headers?: HeadersInit;
  fetchError?: Error;
  responses?: ScriptedResponse[];
} = {}) {
  const inserted: Record<string, unknown>[] = [];
  const requests: { url: string; init?: RequestInit }[] = [];
  const spendReads: ({ monthly_spend_cap_usd: string; spend_usd: string } | null)[] = [];
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  let responseIndex = 0;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    requests.push({ url: String(url), init });
    const scripted = options.responses?.[responseIndex];
    if (options.responses) responseIndex += 1;
    const chosen: ScriptedResponse = scripted ?? {
      status: options.status,
      body: options.body,
      raw: options.raw,
      headers: options.headers,
      fetchError: options.fetchError,
    };
    if (options.responses && !scripted) {
      return Response.json({ error: { message: "unexpected extra OpenRouter call" } }, { status: 500 });
    }
    if (chosen.fetchError) throw chosen.fetchError;
    if (chosen.raw !== undefined) return new Response(chosen.raw, { status: chosen.status ?? 200, headers: chosen.headers });
    return Response.json(chosen.body ?? successBody, { status: chosen.status ?? 200, headers: chosen.headers });
  }) as typeof fetch;

  const catalog = options.models ?? (options.model === undefined ? [draft] : options.model ? [options.model] : []);
  const spendRows = options.spendSequence ?? [
    options.spend === undefined ? { monthly_spend_cap_usd: "0.300000", spend_usd: "0.100000" } : options.spend,
  ];
  let spendIndex = 0;

  const supabase = {
    from(table: string) {
      if (table === "model_configs") {
        const filters: Record<string, string | boolean> = {};
        const filter = {
          eq(column: string, value: string | boolean) {
            filters[column] = value;
            return filter;
          },
          maybeSingle() {
            const match =
              catalog.find(
                (row) =>
                  row.asset_type === filters.asset_type &&
                  row.quality_tier === filters.quality_tier &&
                  row.enabled === true,
              ) ?? null;
            return Promise.resolve({ data: match, error: null });
          },
          single() {
            return this.maybeSingle();
          },
        };
        return { select: () => filter };
      }
      if (table === "workspace_monthly_spend") {
        throw new Error("cap check must use reserve_spend");
      }
      if (table === "generations") {
        return {
          insert(row: Record<string, unknown>) {
            const scripted = options.insertOutcomes?.[inserted.length];
            inserted.push(row);
            const failed = scripted ? scripted.error !== undefined : Boolean(options.insertError);
            const message = scripted?.error ?? options.insertError ?? "insert failed";
            return {
              select: () =>
                chain({
                  data: failed ? null : { id: scripted?.id ?? "gen-1" },
                  error: failed
                    ? {
                        message,
                        ...(scripted?.code ? { code: scripted.code } : {}),
                        ...(scripted?.details !== undefined ? { details: scripted.details } : {}),
                        ...(scripted?.hint !== undefined ? { hint: scripted.hint } : {}),
                      }
                    : null,
                }),
            };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
    rpc(name: string, args: Record<string, unknown> = {}) {
      rpcCalls.push({ name, args });
      if (name === "settle_spend" || name === "release_spend") {
        return Promise.resolve({ data: { ok: true, code: name === "settle_spend" ? "settled" : "released" }, error: null });
      }
      if (name !== "reserve_spend") {
        return Promise.resolve({ data: null, error: { message: `unexpected rpc ${name}` } });
      }
      const row = spendRows[Math.min(spendIndex, spendRows.length - 1)] ?? null;
      spendIndex += 1;
      spendReads.push(row);
      if (options.spendError) {
        return Promise.resolve({ data: null, error: { message: options.spendError } });
      }
      if (!row) return Promise.resolve({ data: { ok: false, code: "missing" }, error: null });
      const cap = moneyMicros(row.monthly_spend_cap_usd);
      const spent = moneyMicros(row.spend_usd);
      const ceiling = moneyMicros(args.p_ceiling_usd);
      if (cap === 0 || spent + ceiling > cap) {
        return Promise.resolve({
          data: {
            ok: false,
            code: "cap",
            cap_usd: row.monthly_spend_cap_usd,
            spent_usd: row.spend_usd,
            held_usd: "0.000000",
            ceiling_usd: args.p_ceiling_usd,
          },
          error: null,
        });
      }
      return Promise.resolve({
        data: {
          ok: true,
          hold_id: `hold-${spendIndex}`,
          code: "reserved",
          cap_usd: row.monthly_spend_cap_usd,
          spent_usd: row.spend_usd,
          held_usd: "0.000000",
          ceiling_usd: args.p_ceiling_usd,
        },
        error: null,
      });
    },
  } as unknown as SupabaseClient;

  return {
    deps: { supabase, fetchImpl, apiKey: options.apiKey === undefined ? KEY : options.apiKey },
    inserted,
    requests,
    spendReads,
    rpcCalls,
  };
}

function moneyMicros(value: unknown): number {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  const negative = text.startsWith("-");
  const [whole, fraction = ""] = text.replace("-", "").split(".");
  const digits = (fraction + "000000").slice(0, 6);
  return (negative ? -1 : 1) * (Number(whole) * 1_000_000 + Number(digits));
}

function consoleSpies() {
  return (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  );
}

test("refuses when spend plus the worst case would exceed the cap", async () => {
  const { deps, requests, inserted, rpcCalls } = setup({
    spend: { monthly_spend_cap_usd: "0.100000", spend_usd: "0.100000" },
  });
  await expect(generate(request, deps)).rejects.toBeInstanceOf(SpendCapError);
  await expect(generate(request, deps)).rejects.toThrow(/\$0\.000109/);
  expect(requests).toHaveLength(0);
  expect(inserted).toHaveLength(0);
  expect(rpcCalls.map((call) => call.name)).toEqual(["reserve_spend", "reserve_spend"]);
  expect(rpcCalls[0]?.args).toMatchObject({
    p_workspace_id: workspaceId,
    p_user_id: userId,
    p_ceiling_usd: "0.000109",
    p_kind: "text",
  });
});

test("refuses when the worst case is over the model ceiling, with no OpenRouter call", async () => {
  const { deps, requests, inserted, rpcCalls } = setup({
    model: { ...draft, max_cost_usd: "0.000050" },
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
  });
  await expect(generate(request, deps)).rejects.toBeInstanceOf(CostCeilingError);
  expect(requests).toHaveLength(0);
  expect(inserted).toHaveLength(0);
  expect(rpcCalls).toHaveLength(0);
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
    const { deps, requests, inserted, rpcCalls } = setup({
      spend: { monthly_spend_cap_usd: "0.100109", spend_usd: "0.100000" },
    });
    const result = await generate(request, deps);
    expect(result).toMatchObject({
      generationId: "gen-1",
      modelId: "example/named-model",
      reply: "Hello there",
      inputTokens: 11,
      outputTokens: 4,
      imageCount: null,
      costUsd: 0.012345,
    });
    expect(inserted).toHaveLength(1);
    expect(inserted[0]?.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(inserted[0]).toMatchObject({
      workspace_id: workspaceId,
      user_id: userId,
      model_id: "example/named-model",
      prompt: "Say hello",
      input_tokens: 11,
      output_tokens: 4,
      image_count: null,
      cost_usd: 0.012345,
    });
    expect(requests).toHaveLength(1);
    const body = JSON.parse(String(requests[0]?.init?.body));
    expect(body).toMatchObject({
      model: "example/named-model",
      messages: [{ role: "user", content: "Say hello" }],
      max_tokens: 100,
      provider: { max_price: { prompt: 1, completion: 1 } },
      usage: { include: true },
    });
    expect(body.provider.max_price.image).toBeUndefined();
    expect(body.modalities).toBeUndefined();
    expect(result.warning).toBeUndefined();
    expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(rpcCalls.map((call) => call.name)).toEqual(["reserve_spend", "settle_spend"]);
    expect(rpcCalls[1]?.args.p_cost_usd).toBe("0.012345");
  } finally {
    delete process.env.OPENROUTER_MODEL;
  }
});

const imageUrl = "https://example.test/generated/leaf.png";

function imageApiRow(overrides: Partial<ModelRow> = {}): ModelRow {
  return {
    asset_type: "image",
    quality_tier: "draft",
    model_id: "black-forest-labs/flux-3-1-image",
    max_cost_usd: "0.009375",
    max_output_tokens: 1,
    max_prompt_usd_per_million: "0",
    max_completion_usd_per_million: "0",
    max_image_usd: "0.009375",
    enabled: true,
    request_api: "images",
    image_resolution: "1K",
    image_quality: "low",
    ...overrides,
  };
}

const imageApiBody = {
  created: 1748372400,
  data: [{ url: imageUrl, media_type: "image/png" }],
  usage: { prompt_tokens: 4, completion_tokens: 0, cost: 0.0075 },
};

test("an Image API reply stores X-Generation-Id when the body has no id", async () => {
  const imageId = "gen-img-1796594944-AbCdEf0123";
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  try {
    const saved = setup({
      model: imageApiRow(),
      spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
      responses: [
        {
          headers: { "X-Generation-Id": imageId, Authorization: `Bearer ${KEY}` },
          body: {
            created: 1748372400,
            data: [{ url: imageUrl, media_type: "image/png", b64_json: "iVBORw0KGgoSECRET" }],
            usage: { prompt_tokens: 0, completion_tokens: 4175, cost: 0.0412 },
          },
        },
      ],
    });
    const result = await generate({ ...request, assetType: "image", prompt: "a red maple leaf" }, saved.deps);
    expect(saved.requests).toHaveLength(1);
    expect(result.providerGenerationId).toBe(imageId);
    expect(result.costIsActual).toBe(true);
    expect(saved.inserted[0]).toMatchObject({
      provider_generation_id: imageId,
      cost_usd: 0.0412,
      cost_is_actual: true,
    });

    const shape = info.mock.calls.map((call) => String(call[0])).filter((line) => line.includes("image_api_reply_shape"));
    expect(shape).toHaveLength(1);
    const logged = JSON.parse(shape[0]?.slice(shape[0].indexOf("{")) ?? "{}") as { bodyKeys: string[]; headerNames: string[] };
    expect(logged.bodyKeys).toEqual(["created", "data", "usage"]);
    expect(logged.headerNames).toContain("x-generation-id");
    expect(logged.headerNames).toContain("authorization");
    expect(shape[0]).not.toContain(imageId);
    expect(shape[0]).not.toContain(imageUrl);
    expect(shape[0]).not.toContain("iVBORw0KGgo");
    expect(shape[0]).not.toContain(KEY);

    const missing = setup({
      model: imageApiRow(),
      spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
      responses: [
        {
          headers: { "x-generation-id": imageId },
          body: { created: 1748372400, data: [{ url: imageUrl }] },
        },
        { body: { data: { total_cost: 0.0412, tokens_prompt: 0, tokens_completion: 4175 } } },
      ],
    });
    const lookedUp = await generate({ ...request, assetType: "image", prompt: "a red maple leaf" }, missing.deps);
    expect(String(missing.requests[1]?.url)).toBe(`https://openrouter.ai/api/v1/generation?id=${imageId}`);
    expect(lookedUp.providerGenerationId).toBe(imageId);
    expect(lookedUp.costUsd).toBe(0.0412);
    expect(lookedUp.costIsActual).toBe(true);
    expect(missing.inserted[0]).toMatchObject({ provider_generation_id: imageId, cost_is_actual: true, cost_usd: 0.0412 });
    const again = info.mock.calls.map((call) => String(call[0])).filter((line) => line.includes("image_api_reply_shape"));
    expect(again).toHaveLength(1);
  } finally {
    info.mockRestore();
  }
});

test("an Image API row sends one image at the row's size and quality and logs the cost", async () => {
  const { deps, requests, inserted } = setup({
    model: imageApiRow(),
    spend: { monthly_spend_cap_usd: "1.000000", spend_usd: "0" },
    body: imageApiBody,
  });
  const result = await generate({ ...request, assetType: "image", prompt: "  a red maple leaf  " }, deps);
  expect(result).toMatchObject({
    generationId: "gen-1",
    modelId: "black-forest-labs/flux-3-1-image",
    reply: imageUrl,
    images: [imageUrl],
    inputTokens: 4,
    outputTokens: 0,
    imageCount: 1,
    costUsd: 0.0075,
  });
  expect(inserted[0]).toMatchObject({
    model_id: "black-forest-labs/flux-3-1-image",
    prompt: "a red maple leaf",
    image_count: 1,
    cost_usd: 0.0075,
  });
  expect(requests).toHaveLength(1);
  expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/images");
  const body = JSON.parse(String(requests[0]?.init?.body));
  expect(body).toEqual({
    model: "black-forest-labs/flux-3-1-image",
    prompt: "a red maple leaf",
    n: 1,
    response_format: "url",
    resolution: "1K",
    quality: "low",
  });
});

test("a per-image price does not grow with the prompt", async () => {
  const { deps, requests } = setup({
    model: imageApiRow(),
    spend: { monthly_spend_cap_usd: "0.009375", spend_usd: "0" },
    body: imageApiBody,
  });
  const prompt = "leaf ".repeat(200);
  const result = await generate({ ...request, assetType: "image", prompt }, deps);
  expect(result.costUsd).toBe(0.0075);
  expect(requests).toHaveLength(1);
});

test("refuses an Image API call whose per-image ceiling exceeds the row", async () => {
  const { deps, requests, inserted } = setup({
    model: imageApiRow({ max_cost_usd: "0.001000" }),
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
  });
  await expect(generate({ ...request, assetType: "image" }, deps)).rejects.toBeInstanceOf(CostCeilingError);
  await expect(generate({ ...request, assetType: "image" }, deps)).rejects.toThrow(/\$0\.009375/);
  expect(requests).toHaveLength(0);
  expect(inserted).toHaveLength(0);
});

test("refuses an Image API call that would exceed the monthly cap", async () => {
  const { deps, requests, inserted } = setup({
    model: imageApiRow(),
    spend: { monthly_spend_cap_usd: "0.009000", spend_usd: "0" },
  });
  await expect(generate({ ...request, assetType: "image" }, deps)).rejects.toBeInstanceOf(SpendCapError);
  expect(requests).toHaveLength(0);
  expect(inserted).toHaveLength(0);
});

test("records an Image API cost when the generation log insert fails", async () => {
  const spies = consoleSpies();
  try {
    const { deps, requests, inserted } = setup({
      model: imageApiRow(),
      spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
      insertError: `disk full ${KEY}`,
      body: imageApiBody,
    });
    const result = await generate({ ...request, assetType: "image", prompt: "a red maple leaf" }, deps);
    expect(requests).toHaveLength(1);
    expect(inserted).toHaveLength(3);
    expect(result.costLogged).toBe(false);
    expect(result.costUsd).toBe(0.0075);
    expect(result.imageCount).toBe(1);
    expect(result.warning).toMatch(/could not be saved to the generation log after 3 tries/);
    expect(result.warning).not.toContain(KEY);
    const errorLines = spies
      .find((spy) => spy.mock.calls.some((call) => String(call[0]).includes("generation_cost_unlogged")))
      ?.mock.calls.map((call) => call.map(String).join(" "))
      .filter((line) => line.includes("generation_cost_unlogged"));
    expect(errorLines).toHaveLength(1);
    const logged = JSON.parse(String(errorLines?.[0]).slice(String(errorLines?.[0]).indexOf("{")));
    expect(logged).toMatchObject({
      event: "generation_cost_unlogged",
      modelId: "black-forest-labs/flux-3-1-image",
      imageCount: 1,
      costUsd: 0.0075,
      attempts: 3,
    });
    expect(JSON.stringify(logged)).not.toContain(KEY);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("an Image API url is returned for the page and is not stored as bytes", async () => {
  const { deps, inserted } = setup({
    model: imageApiRow(),
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    body: imageApiBody,
  });
  const result = await generate({ ...request, assetType: "image" }, deps);
  expect(result.reply).toBe(imageUrl);
  expect(result.images).toEqual([imageUrl]);
  expect(JSON.stringify(inserted)).not.toContain(imageUrl);
});

test("base64 image data becomes a data URL for the page and is not stored", async () => {
  const bytes = "a".repeat(80);
  const { deps, inserted } = setup({
    model: imageApiRow(),
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    body: {
      data: [{ b64_json: bytes, media_type: "image/png" }],
      usage: { prompt_tokens: 1, completion_tokens: 0, cost: 0.0075 },
    },
  });
  const result = await generate({ ...request, assetType: "image" }, deps);
  expect(result.reply).toBe("Image ready.");
  expect(result.images).toEqual([`data:image/png;base64,${bytes}`]);
  expect(result.imageCount).toBe(1);
  expect(JSON.stringify(inserted)).not.toContain(bytes);
});

test("a data URI from the Image API is passed through and is not stored", async () => {
  const dataUrl = "data:image/png;base64,iVBORw0KGgo";
  const { deps, inserted } = setup({
    model: imageApiRow(),
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    body: {
      data: [{ url: dataUrl }],
      usage: { prompt_tokens: 1, completion_tokens: 0, cost: 0.0075 },
    },
  });
  const result = await generate({ ...request, assetType: "image" }, deps);
  expect(result.images).toEqual([dataUrl]);
  expect(result.reply).toBe("Image ready.");
  expect(JSON.stringify(inserted)).not.toContain("iVBORw0KGgo");
});

test("an Image API response with no picture is a visible error and is not logged", async () => {
  for (const data of [[{}], [{ url: "  " }], [{ b64_json: "" }], [{ url: "javascript:alert(1)" }]]) {
    const { deps, inserted, requests } = setup({
      model: imageApiRow(),
      spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
      body: { data, usage: { prompt_tokens: 1, completion_tokens: 0, cost: 0.0075 } },
    });
    await expect(generate({ ...request, assetType: "image" }, deps)).rejects.toThrow(/did not return an image/);
    expect(requests).toHaveLength(1);
    expect(inserted).toHaveLength(0);
  }
});

test("an oversized inline image is not returned and the cost is still logged", async () => {
  const bytes = "a".repeat(3_000_001);
  const { deps, inserted } = setup({
    model: imageApiRow(),
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    body: {
      data: [{ b64_json: bytes, media_type: "image/png" }],
      usage: { prompt_tokens: 1, completion_tokens: 0, cost: 0.0075 },
    },
  });
  const result = await generate({ ...request, assetType: "image" }, deps);
  expect(result.reply).toBe("The image was too large to show on this page.");
  expect(result.images).toBeUndefined();
  expect(result.imageCount).toBe(1);
  expect(result.costUsd).toBe(0.0075);
  expect(inserted[0]?.cost_usd).toBe(0.0075);
  expect(JSON.stringify(inserted)).not.toContain(bytes);
});

function maiRow(overrides: Partial<ModelRow> = {}): ModelRow {
  return imageApiRow({
    quality_tier: "standard",
    model_id: "microsoft/mai-image-2.7",
    max_cost_usd: "0.070000",
    max_output_tokens: 1,
    max_prompt_usd_per_million: "0",
    max_completion_usd_per_million: "0",
    max_image_usd: "0.070000",
    image_resolution: null,
    image_quality: null,
    image_aspect_ratio: "1:1",
    fallback_quality_tier: "best",
    ...overrides,
  });
}

function gptImageRow(overrides: Partial<ModelRow> = {}): ModelRow {
  return imageApiRow({
    quality_tier: "best",
    model_id: "openai/gpt-image-2.6-sunburst",
    max_cost_usd: "0.150000",
    max_output_tokens: 1,
    max_prompt_usd_per_million: "0",
    max_completion_usd_per_million: "0",
    max_image_usd: "0.150000",
    image_resolution: null,
    image_quality: "high",
    image_aspect_ratio: null,
    fallback_quality_tier: "standard",
    ...overrides,
  });
}

test("MAI sends aspect ratio 1:1 and no resolution or quality", async () => {
  const { deps, requests, inserted } = setup({
    model: maiRow(),
    spend: { monthly_spend_cap_usd: "0.070000", spend_usd: "0" },
    body: imageApiBody,
  });
  const result = await generate(
    { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf on a white background" },
    deps,
  );
  expect(result.modelId).toBe("microsoft/mai-image-2.7");
  expect(result.costUsd).toBe(0.0075);
  expect(inserted[0]?.model_id).toBe("microsoft/mai-image-2.7");
  expect(requests).toHaveLength(1);
  expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/images");
  const body = JSON.parse(String(requests[0]?.init?.body));
  expect(body).toEqual({
    model: "microsoft/mai-image-2.7",
    prompt: "a red maple leaf on a white background",
    n: 1,
    response_format: "url",
    aspect_ratio: "1:1",
  });
  expect(body.resolution).toBeUndefined();
  expect(body.quality).toBeUndefined();
  expect(body.seed).toBeUndefined();
});

test("a seed is sent for GPT Image and FLUX, and left off for MAI", async () => {
  const prompt = "A jar on a table.";
  const acceptedRows = [
    { tier: "draft" as const, model: imageApiRow() },
    { tier: "best" as const, model: gptImageRow() },
  ];
  for (const row of acceptedRows) {
    const { deps, requests } = setup({
      model: row.model,
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      body: imageApiBody,
    });
    await generate(
      { ...request, assetType: "image", qualityTier: row.tier, prompt, imageSeed: 424242 },
      deps,
    );
    expect(requestBody(requests[0])).toMatchObject({ model: row.model.model_id, seed: 424242 });
  }

  const mai = setup({
    model: maiRow(),
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: imageApiBody,
  });
  await generate(
    { ...request, assetType: "image", qualityTier: "standard", prompt, imageSeed: 424242 },
    mai.deps,
  );
  expect(requestBody(mai.requests[0]).model).toBe("microsoft/mai-image-2.7");
  expect(requestBody(mai.requests[0]).seed).toBeUndefined();

  const seedream = imageApiRow({
    model_id: "bytedance-seed/seedream-4.5",
    max_cost_usd: "0.040000",
    max_image_usd: "0.040000",
    image_resolution: null,
    image_quality: null,
    image_aspect_ratio: null,
  });
  const accepted = setup({
    model: seedream,
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: imageApiBody,
  });
  await generate(
    { ...request, assetType: "image", qualityTier: "draft", prompt, imageSeed: 424242 },
    accepted.deps,
  );
  expect(requestBody(accepted.requests[0])).toMatchObject({
    model: "bytedance-seed/seedream-4.5",
    seed: 424242,
  });

  const skipped = setup({
    model: seedream,
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: imageApiBody,
  });
  await generate(
    { ...request, assetType: "image", qualityTier: "draft", prompt, imageSeed: 0 },
    skipped.deps,
  );
  expect(requestBody(skipped.requests[0]).seed).toBeUndefined();
});

test("a MAI per-image ceiling does not grow with the prompt and the monthly cap still applies", async () => {
  const longPrompt = "leaf ".repeat(400);
  const allowed = setup({
    model: maiRow(),
    spend: { monthly_spend_cap_usd: "0.070000", spend_usd: "0" },
    body: imageApiBody,
  });
  const result = await generate({ ...request, assetType: "image", qualityTier: "standard", prompt: longPrompt }, allowed.deps);
  expect(result.costUsd).toBe(0.0075);
  expect(allowed.requests).toHaveLength(1);

  const refused = setup({
    model: maiRow(),
    spend: { monthly_spend_cap_usd: "0.050000", spend_usd: "0" },
  });
  await expect(
    generate({ ...request, assetType: "image", qualityTier: "standard", prompt: longPrompt }, refused.deps),
  ).rejects.toBeInstanceOf(SpendCapError);
  expect(refused.requests).toHaveLength(0);
  expect(refused.inserted).toHaveLength(0);
});

test("logs an Image API charge that exceeds the temporary ceiling", async () => {
  const { deps, inserted, requests } = setup({
    model: maiRow(),
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: {
      data: [{ url: imageUrl, media_type: "image/png" }],
      usage: { prompt_tokens: 20, completion_tokens: 1200, cost: 0.14 },
    },
  });
  const result = await generate(
    { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf on a white background" },
    deps,
  );
  expect(requests).toHaveLength(1);
  expect(result.costUsd).toBe(0.14);
  expect(result.warning).toMatch(/over the \$0\.07 ceiling/);
  expect(result.warning).toMatch(/The real cost was logged/);
  expect(inserted[0]?.cost_usd).toBe(0.14);
  expect(inserted[0]?.model_id).toBe("microsoft/mai-image-2.7");
});

test("GPT Image sends quality high and refuses every other quality", async () => {
  for (const imageQuality of [undefined, "xhigh", "max", "auto", "low", "medium"] as const) {
    const { deps, requests, inserted } = setup({
      model: gptImageRow({ image_quality: imageQuality ?? null }),
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    });
    const error = await generate({ ...request, assetType: "image", qualityTier: "best" }, deps).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(CostCeilingError);
    expect(String(error)).toMatch(/quality/i);
    expect(String(error)).toMatch(/high/);
    expect(String(error)).not.toMatch(/token price/);
    expect(requests).toHaveLength(0);
    expect(inserted).toHaveLength(0);
  }

  const { deps, requests } = setup({
    model: gptImageRow(),
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: imageApiBody,
  });
  const result = await generate(
    { ...request, assetType: "image", qualityTier: "best", prompt: "a red maple leaf on a white background" },
    deps,
  );
  expect(result.modelId).toBe("openai/gpt-image-2.6-sunburst");
  expect(requests).toHaveLength(1);
  expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/images");
  const body = JSON.parse(String(requests[0]?.init?.body));
  expect(body).toEqual({
    model: "openai/gpt-image-2.6-sunburst",
    prompt: "a red maple leaf on a white background",
    n: 1,
    response_format: "url",
    quality: "high",
  });
  expect(body.quality).toBe("high");
  expect(body.resolution).toBeUndefined();
  expect(body.aspect_ratio).toBeUndefined();
});

test("refuses an image shape the aspect-ratio list does not include", async () => {
  const { deps, requests } = setup({
    model: maiRow({ image_aspect_ratio: "21:9" }),
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
  });
  await expect(
    generate({ ...request, assetType: "image", qualityTier: "standard" }, deps),
  ).rejects.toBeInstanceOf(CostCeilingError);
  expect(requests).toHaveLength(0);
});

test("a chat image row still needs token prices", async () => {
  const { deps, requests } = setup({
    model: {
      ...draft,
      asset_type: "image",
      max_prompt_usd_per_million: "0",
      max_completion_usd_per_million: "0",
      max_image_usd: "0.040000",
    },
  });
  await expect(generate({ ...request, assetType: "image" }, deps)).rejects.toBeInstanceOf(CostCeilingError);
  expect(requests).toHaveLength(0);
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
  expect(result.reply).toBe("The model did not return an image this page can show.");
  expect(result.images).toBeUndefined();
  expect(result.costUsd).toBe(0.04);
  expect(inserted[0]?.image_count).toBe(2);
  const body = JSON.parse(String(requests[0]?.init?.body));
  expect(body.modalities).toEqual(["image", "text"]);
  expect(body.max_tokens).toBe(100);
  expect(body.provider.max_price).toEqual({ prompt: 1, completion: 1, image: 0.04 });
});

test("a chat image can be a link or a data URL, and the bytes are not stored", async () => {
  const dataUrl = "data:image/webp;base64,UklGRg";
  const chatImage = {
    ...draft,
    asset_type: "image",
    model_id: "google/gemini-3.1-flash-lite-image",
    max_cost_usd: "0.050000",
    max_image_usd: "0.040000",
  };
  const encoded = setup({
    model: chatImage,
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    body: {
      choices: [
        {
          message: {
            content: [
              { type: "text", text: "A red leaf" },
              { type: "image_url", image_url: { url: dataUrl } },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 4, completion_tokens: 1, cost: 0.02 },
    },
  });
  const withBytes = await generate({ ...request, assetType: "image" }, encoded.deps);
  expect(withBytes.reply).toBe("A red leaf");
  expect(withBytes.images).toEqual([dataUrl]);
  expect(withBytes.imageCount).toBe(1);
  expect(JSON.stringify(encoded.inserted)).not.toContain("UklGRg");

  const linked = setup({
    model: chatImage,
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    body: {
      choices: [{ message: { content: "", images: [{ image_url: { url: imageUrl } }] } }],
      usage: { prompt_tokens: 1, completion_tokens: 0, cost: 0.02 },
    },
  });
  const withLink = await generate({ ...request, assetType: "image" }, linked.deps);
  expect(withLink.images).toEqual([imageUrl]);
  expect(withLink.reply).toBe(imageUrl);
  expect(JSON.stringify(linked.inserted)).not.toContain(imageUrl);
});

test("saves the cost and generation id OpenRouter returns, without a second call", async () => {
  const { deps, requests, inserted } = setup({
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: {
      id: "gen-measuredtext0001",
      choices: [{ message: { content: "Hello there" } }],
      usage: { prompt_tokens: 11, completion_tokens: 4, cost: 0.012345 },
    },
  });
  const result = await generate(request, deps);
  expect(requests).toHaveLength(1);
  expect(result.costUsd).toBe(0.012345);
  expect(result.costIsActual).toBe(true);
  expect(result.providerGenerationId).toBe("gen-measuredtext0001");
  expect(result.warning).toBeUndefined();
  expect(inserted[0]).toMatchObject({
    cost_usd: 0.012345,
    cost_is_actual: true,
    provider_generation_id: "gen-measuredtext0001",
    ceiling_usd: 1,
  });
  expect(JSON.stringify(inserted)).not.toContain(KEY);
});

test("a missing cost field uses the generation stats total for text and image", async () => {
  const text = setup({
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    responses: [
      {
        body: {
          id: "gen-lookuptext00001",
          choices: [{ message: { content: "Hello there" } }],
          usage: { prompt_tokens: 11, completion_tokens: 4 },
        },
      },
      { body: { data: { id: "gen-lookuptext00001", total_cost: 0.008, tokens_prompt: 11, tokens_completion: 4 } } },
    ],
  });
  const textResult = await generate(request, text.deps);
  expect(text.requests).toHaveLength(2);
  expect(String(text.requests[1]?.url)).toBe("https://openrouter.ai/api/v1/generation?id=gen-lookuptext00001");
  expect(text.requests[1]?.init?.method).toBe("GET");
  expect(text.requests[1]?.init?.body).toBeUndefined();
  expect(textResult.costUsd).toBe(0.008);
  expect(textResult.costIsActual).toBe(true);
  expect(text.inserted[0]).toMatchObject({
    cost_usd: 0.008,
    cost_is_actual: true,
    provider_generation_id: "gen-lookuptext00001",
  });

  const image = setup({
    model: imageApiRow(),
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    responses: [
      { body: { id: "gen-lookupimage0001", data: [{ url: imageUrl }] } },
      { body: { data: { total_cost: 0.0075 } } },
    ],
  });
  const imageResult = await generate({ ...request, assetType: "image", prompt: "a red maple leaf" }, image.deps);
  expect(String(image.requests[1]?.url)).toContain("/api/v1/generation?id=gen-lookupimage0001");
  expect(imageResult.costUsd).toBe(0.0075);
  expect(imageResult.costIsActual).toBe(true);
  expect(image.inserted[0]).toMatchObject({
    cost_usd: 0.0075,
    cost_is_actual: true,
    image_count: 1,
    provider_generation_id: "gen-lookupimage0001",
  });
  expect(JSON.stringify(image.inserted)).not.toContain(KEY);
});

test("a missing cost with no reported charge falls back to the reserved estimate and is flagged", async () => {
  const lookedUp = setup({
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    responses: [
      {
        body: {
          id: "gen-nocosttext000001",
          choices: [{ message: { content: "Hi" } }],
          usage: { prompt_tokens: 3, completion_tokens: 1 },
        },
      },
      { status: 404, body: { error: { message: "not found" } } },
    ],
  });
  const flagged = await generate(request, lookedUp.deps);
  expect(lookedUp.requests).toHaveLength(2);
  expect(flagged.costIsActual).toBe(false);
  expect(flagged.costUsd).toBeCloseTo(0.000109, 6);
  expect(flagged.warning).toMatch(/reserved estimate/);
  expect(flagged.warning).toMatch(/not a measured charge/);
  expect(lookedUp.inserted[0]?.cost_is_actual).toBe(false);
  expect(lookedUp.inserted[0]?.provider_generation_id).toBe("gen-nocosttext000001");
  expect(lookedUp.inserted[0]?.ceiling_usd).toBe(1);
  expect(Number(lookedUp.inserted[0]?.cost_usd)).toBeCloseTo(0.000109, 6);

  const noId = setup({
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: { choices: [{ message: { content: "Hi" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } },
  });
  const plain = await generate(request, noId.deps);
  expect(noId.requests).toHaveLength(1);
  expect(plain.costIsActual).toBe(false);
  expect(plain.providerGenerationId).toBe("");
  expect(Number(noId.inserted[0]?.cost_usd)).toBeCloseTo(0.000109, 6);
  expect(noId.inserted[0]?.cost_is_actual).toBe(false);
});

test("a ledger that has not got the new columns yet still saves the cost", async () => {
  const { deps, inserted } = setup({
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    insertOutcomes: [
      { error: "Could not find the 'provider_generation_id' column of 'generations' in the schema cache" },
      { id: "row-1" },
    ],
    body: {
      id: "gen-measuredtext0001",
      choices: [{ message: { content: "Hello there" } }],
      usage: { prompt_tokens: 11, completion_tokens: 4, cost: 0.012345 },
    },
  });
  const result = await generate(request, deps);
  expect(result.costLogged).toBeUndefined();
  expect(result.generationId).toBe("row-1");
  expect(result.warning).toMatch(/latest database update/);
  expect(inserted[0]).toHaveProperty("provider_generation_id", "gen-measuredtext0001");
  expect(inserted[1]).not.toHaveProperty("provider_generation_id");
  expect(inserted[1]).toMatchObject({ cost_usd: 0.012345 });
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
  ];
  for (const options of cases) {
    const { deps, inserted, requests, rpcCalls } = setup(options);
    const error = await generate(request, deps).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(GatewayError);
    expect(error).not.toBeInstanceOf(SpendCapError);
    expect(inserted).toHaveLength(0);
    expect(requests.length).toBeLessThanOrEqual(1);
    expect(rpcCalls.map((call) => call.name)).toEqual(["reserve_spend", "release_spend"]);
  }
});

test("the log insert failure does not call OpenRouter again", async () => {
  const spies = consoleSpies();
  try {
    const { deps, requests, inserted, rpcCalls } = setup({ insertError: "disk full" });
    const result = await generate(request, deps);
    expect(requests).toHaveLength(1);
    expect(inserted).toHaveLength(3);
    expect(rpcCalls.map((call) => call.name)).toEqual(["reserve_spend", "release_spend"]);
    expect(result.costLogged).toBe(false);
    expect(result.costUsd).toBe(0.012345);
    expect(result.warning).toMatch(/could not be saved to the generation log/);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("saves the generation log on the first try", async () => {
  const spies = consoleSpies();
  try {
    const { deps, inserted, requests } = setup();
    const result = await generate(request, deps);
    expect(requests).toHaveLength(1);
    expect(inserted).toHaveLength(1);
    expect(result.generationId).toBe("gen-1");
    expect(result.costUsd).toBe(0.012345);
    expect(result.costLogged).toBeUndefined();
    expect(result.warning).toBeUndefined();
    expect(JSON.stringify(spies.map((spy) => spy.mock.calls))).not.toContain("generation_cost_unlogged");
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("saves the generation log when an earlier insert fails", async () => {
  const spies = consoleSpies();
  try {
    const { deps, inserted, requests } = setup({
      insertOutcomes: [{ error: "timeout" }, { error: "timeout" }, { id: "gen-retry" }],
    });
    const result = await generate(request, deps);
    expect(requests).toHaveLength(1);
    expect(inserted).toHaveLength(3);
    expect(inserted.every((row) => row.id === inserted[0]?.id)).toBe(true);
    expect(result.generationId).toBe("gen-retry");
    expect(result.costUsd).toBe(0.012345);
    expect(result.reply).toBe("Hello there");
    expect(result.costLogged).toBeUndefined();
    expect(result.warning).toBeUndefined();
    expect(JSON.stringify(spies.map((spy) => spy.mock.calls))).not.toContain("generation_cost_unlogged");
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("a duplicate key means the cost was already saved", async () => {
  const spies = consoleSpies();
  try {
    const { deps, inserted, requests } = setup({
      insertOutcomes: [{ error: "duplicate key value", code: "23505" }],
    });
    const result = await generate(request, deps);
    expect(requests).toHaveLength(1);
    expect(inserted).toHaveLength(1);
    expect(result.generationId).toBe(inserted[0]?.id);
    expect(result.costLogged).toBeUndefined();
    expect(result.warning).toBeUndefined();
    expect(JSON.stringify(spies.map((spy) => spy.mock.calls))).not.toContain("generation_cost_unlogged");
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("records the cost when every generation log insert fails, without leaking the key", async () => {
  const spies = consoleSpies();
  try {
    const { deps, inserted, requests } = setup({
      insertError: `disk full ${KEY}`,
      body: {
        choices: [{ message: { content: `echo ${KEY}` } }],
        usage: { prompt_tokens: 11, completion_tokens: 4, cost: 0.012345 },
      },
    });
    const paid = { ...request, prompt: `  hello ${KEY}  ` };
    const result = await generate(paid, deps);
    expect(requests).toHaveLength(1);
    expect(inserted).toHaveLength(3);
    expect(inserted.every((row) => row.id === inserted[0]?.id)).toBe(true);
    expect(result.generationId).toBe("");
    expect(result.costLogged).toBe(false);
    expect(result.costUsd).toBe(0.012345);
    expect(result.modelId).toBe("example/named-model");
    expect(result.inputTokens).toBe(11);
    expect(result.outputTokens).toBe(4);
    expect(result.reply).toBe("echo [redacted]");
    expect(result.warning).toMatch(/This call was paid \(\$0\.012345\)/);
    expect(result.warning).toMatch(/could not be saved to the generation log after 3 tries/);
    expect(result.warning).toMatch(/has not been counted toward the monthly cap/);
    expect(result.warning).not.toContain(KEY);

    const errorLines = spies
      .find((spy) => spy.mock.calls.some((call) => String(call[0]).includes("generation_cost_unlogged")))
      ?.mock.calls.map((call) => call.map(String).join(" "))
      .filter((line) => line.includes("generation_cost_unlogged"));
    expect(errorLines).toHaveLength(1);
    const logged = JSON.parse(String(errorLines?.[0]).slice(String(errorLines?.[0]).indexOf("{")));
    expect(logged).toMatchObject({
      event: "generation_cost_unlogged",
      generationId: inserted[0]?.id,
      workspaceId,
      userId,
      modelId: "example/named-model",
      prompt: "hello [redacted]",
      inputTokens: 11,
      outputTokens: 4,
      imageCount: null,
      costUsd: 0.012345,
      attempts: 3,
    });
    expect(logged.error).toContain("[redacted]");
    expect(logged.error).not.toContain(KEY);
    expect(JSON.stringify(spies.map((spy) => spy.mock.calls))).not.toContain(KEY);
    expect(JSON.stringify(result)).not.toContain(KEY);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("the key is sent to OpenRouter and never returned or logged", async () => {
  const spies = consoleSpies();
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

const moderationMetadata = {
  reasons: ["violence"],
  flagged_input: "FLAGGED-SNIPPET",
  provider_name: "Microsoft",
  model_slug: "microsoft/mai-image-2.7",
  error_type: "content_policy_violation",
};

function refusalBody(extra: Record<string, unknown> = {}, cost?: number) {
  return {
    error: {
      code: 403,
      message: "Content policy violation",
      metadata: moderationMetadata,
    },
    ...(cost === undefined ? {} : { usage: { prompt_tokens: 4, completion_tokens: 0, cost } }),
    ...extra,
  };
}

const fallbackImage = {
  data: [{ url: "https://example.test/generated/fallback.png", media_type: "image/png" }],
  usage: { prompt_tokens: 6, completion_tokens: 0, cost: 0.0412 },
};

const imagePair = [maiRow(), gptImageRow()];

function requestBody(index: { init?: RequestInit } | undefined): Record<string, unknown> {
  return JSON.parse(String(index?.init?.body)) as Record<string, unknown>;
}

function warnedLines(spies: ReturnType<typeof consoleSpies>): string[] {
  return (
    spies
      .find((spy) => spy.mock.calls.some((call) => String(call[0]).includes("generation_moderation_refused")))
      ?.mock.calls.map((call) => call.map(String).join(" "))
      .filter((line) => line.includes("generation_moderation_refused")) ?? []
  );
}

function outcomeLines(spies: ReturnType<typeof consoleSpies>): string[] {
  return spies
    .flatMap((spy) => spy.mock.calls.map((call) => call.map(String).join(" ")))
    .filter((line) => line.includes("generation_provider_outcome"));
}

function outcomePayload(line: string): Record<string, unknown> {
  return JSON.parse(line.slice(line.indexOf("{"))) as Record<string, unknown>;
}

test("a moderation fallback stores each picture's X-Generation-Id", async () => {
  const refusedId = "gen-img-1796594944-Refused0001";
  const madeId = "gen-img-1796594944-Made0000001";
  const { deps, requests, inserted } = setup({
    models: imagePair,
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    responses: [
      { status: 403, headers: { "X-Generation-Id": refusedId }, body: refusalBody({}, 0.02) },
      { headers: { "X-Generation-Id": madeId }, body: fallbackImage },
    ],
  });
  const result = await generate(
    { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf" },
    deps,
  );
  expect(requests).toHaveLength(2);
  expect(inserted[0]).toMatchObject({
    provider_generation_id: refusedId,
    cost_usd: 0.02,
    refused: true,
    model_id: "microsoft/mai-image-2.7",
  });
  expect(inserted[1]).toMatchObject({
    provider_generation_id: madeId,
    cost_usd: 0.0412,
    fallback_from_model_id: "microsoft/mai-image-2.7",
    model_id: "openai/gpt-image-2.6-sunburst",
  });
  expect(result.providerGenerationId).toBe(madeId);
  expect(result.chargedRefusal?.providerGenerationId).toBe(refusedId);
  expect(JSON.stringify(inserted)).not.toContain(KEY);
});

test("a charged moderation refusal and the fallback each store the OpenRouter id", async () => {
  const { deps, requests, inserted } = setup({
    models: imagePair,
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    responses: [
      { status: 403, body: { ...refusalBody({}, 0.02), id: "gen-refusedimage0001" } },
      { body: { ...fallbackImage, id: "gen-fallbackimage001" } },
    ],
  });
  const result = await generate(
    { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf" },
    deps,
  );
  expect(requests).toHaveLength(2);
  expect(inserted[0]).toMatchObject({
    model_id: "microsoft/mai-image-2.7",
    cost_usd: 0.02,
    cost_is_actual: true,
    provider_generation_id: "gen-refusedimage0001",
    refused: true,
  });
  expect(inserted[1]).toMatchObject({
    model_id: "openai/gpt-image-2.6-sunburst",
    cost_usd: 0.0412,
    cost_is_actual: true,
    provider_generation_id: "gen-fallbackimage001",
    fallback_from_model_id: "microsoft/mai-image-2.7",
  });
  expect(result.chargedRefusal).toMatchObject({
    providerGenerationId: "gen-refusedimage0001",
    costUsd: 0.02,
    costIsActual: true,
  });
  expect(result.providerGenerationId).toBe("gen-fallbackimage001");
  expect(result.costIsActual).toBe(true);
});

test("the cost migration adds the OpenRouter columns and does not delete rows", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../../supabase/migrations/20261206050000_generation_openrouter_cost.sql"),
    "utf8",
  );
  expect(sql).toContain("provider_generation_id");
  expect(sql).toContain("cost_is_actual");
  expect(sql).toContain("ceiling_usd");
  expect(sql).toContain("private.is_workspace_member(workspace_id)");
  expect(sql.toLowerCase()).not.toMatch(/delete\s+from/);
  expect(sql).not.toMatch(/drop\s+table/i);
  expect(sql).not.toMatch(/drop\s+column/i);
  expect(sql.toLowerCase()).not.toMatch(/\btruncate\b/);
});

test("a moderation refusal retries once on the fallback model and says who made the image", async () => {
  const spies = consoleSpies();
  try {
    const { deps, requests, inserted } = setup({
      models: imagePair,
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [{ status: 403, body: refusalBody({}, 0.02) }, { body: fallbackImage }],
    });
    const result = await generate(
      { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf" },
      deps,
    );
    expect(requests).toHaveLength(2);
    expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/images");
    expect(requests[1]?.url).toBe("https://openrouter.ai/api/v1/images");
    expect(requestBody(requests[0])).toMatchObject({ model: "microsoft/mai-image-2.7", aspect_ratio: "1:1" });
    expect(requestBody(requests[0]).quality).toBeUndefined();
    expect(requestBody(requests[1])).toEqual({
      model: "openai/gpt-image-2.6-sunburst",
      prompt: "a red maple leaf",
      n: 1,
      response_format: "url",
      quality: "high",
    });
    expect(result).toMatchObject({
      modelId: "openai/gpt-image-2.6-sunburst",
      costUsd: 0.0412,
      imageCount: 1,
      fallbackFromModelId: "microsoft/mai-image-2.7",
      fallbackNote: "Made by openai/gpt-image-2.6-sunburst because microsoft/mai-image-2.7 declined this prompt.",
    });
    expect(result.warning).toMatch(/reported a charge of \$0\.02/);
    expect(result.warning).toMatch(/That cost was logged/);
    expect(inserted).toHaveLength(2);
    expect(inserted[0]).toMatchObject({
      model_id: "microsoft/mai-image-2.7",
      cost_usd: 0.02,
      image_count: 0,
      refused: true,
      prompt: "a red maple leaf",
    });
    expect(inserted[0]?.fallback_from_model_id).toBeUndefined();
    expect(inserted[1]).toMatchObject({
      model_id: "openai/gpt-image-2.6-sunburst",
      cost_usd: 0.0412,
      image_count: 1,
      fallback_from_model_id: "microsoft/mai-image-2.7",
      prompt: "a red maple leaf",
    });
    expect(inserted[1]?.refused).toBeUndefined();
    const stored = JSON.stringify(inserted);
    expect(stored).not.toContain("FLAGGED-SNIPPET");
    expect(stored).not.toContain("fallback.png");
    expect(stored).not.toContain("iVBORw0KGgo");
    expect(warnedLines(spies)).toHaveLength(0);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("an uncharged moderation refusal is not written to the ledger, and the fallback cost is", async () => {
  const spies = consoleSpies();
  try {
    const bytes = "iVBORw0KGgoREFUSAL";
    const { deps, requests, inserted } = setup({
      models: imagePair,
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [
        {
          status: 403,
          body: {
            error: {
              code: 403,
              message: `Content policy violation ${KEY}`,
              metadata: moderationMetadata,
            },
            data: [{ b64_json: bytes, url: "https://example.test/secret.png" }],
            usage: { cost: 0 },
          },
        },
        { body: fallbackImage },
      ],
    });
    const result = await generate(
      { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf" },
      deps,
    );
    expect(requests).toHaveLength(2);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      model_id: "openai/gpt-image-2.6-sunburst",
      cost_usd: 0.0412,
      fallback_from_model_id: "microsoft/mai-image-2.7",
    });
    expect(result.fallbackNote).toBe(
      "Made by openai/gpt-image-2.6-sunburst because microsoft/mai-image-2.7 declined this prompt.",
    );
    expect(result.warning).toBeUndefined();
    const lines = warnedLines(spies);
    expect(lines).toHaveLength(1);
    const logged = JSON.parse(String(lines[0]).slice(String(lines[0]).indexOf("{")));
    expect(logged).toMatchObject({
      event: "generation_moderation_refused",
      modelId: "microsoft/mai-image-2.7",
      charged: false,
      costUsd: 0,
      prompt: "a red maple leaf",
    });
    const visible = `${JSON.stringify(inserted)} ${JSON.stringify(logged)} ${outcomeLines(spies).join("\n")} ${JSON.stringify(result)}`;
    expect(visible).not.toContain(bytes);
    expect(visible).not.toContain("FLAGGED-SNIPPET");
    expect(visible).not.toContain("secret.png");
    expect(visible).not.toContain(KEY);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("best falls back to MAI at 1:1, and a second refusal does not try a third model", async () => {
  const spies = consoleSpies();
  try {
    const succeeded = setup({
      models: imagePair,
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [{ status: 403, body: refusalBody() }, { body: fallbackImage }],
    });
    const made = await generate(
      { ...request, assetType: "image", qualityTier: "best", prompt: "a red maple leaf" },
      succeeded.deps,
    );
    expect(succeeded.requests).toHaveLength(2);
    expect(requestBody(succeeded.requests[0])).toMatchObject({
      model: "openai/gpt-image-2.6-sunburst",
      quality: "high",
    });
    expect(requestBody(succeeded.requests[0]).aspect_ratio).toBeUndefined();
    expect(requestBody(succeeded.requests[1])).toEqual({
      model: "microsoft/mai-image-2.7",
      prompt: "a red maple leaf",
      n: 1,
      response_format: "url",
      aspect_ratio: "1:1",
    });
    expect(made.modelId).toBe("microsoft/mai-image-2.7");
    expect(made.fallbackNote).toBe(
      "Made by microsoft/mai-image-2.7 because openai/gpt-image-2.6-sunburst declined this prompt.",
    );

    const both = setup({
      models: imagePair,
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [{ status: 403, body: refusalBody() }, { status: 403, body: refusalBody() }],
    });
    const error = await generate(
      { ...request, assetType: "image", qualityTier: "best", prompt: "a red maple leaf" },
      both.deps,
    ).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(GatewayError);
    expect((error as Error).message).toBe(
      "openai/gpt-image-2.6-sunburst declined this prompt, and microsoft/mai-image-2.7 declined it too. No image was made.",
    );
    expect(both.requests).toHaveLength(2);
    expect(both.inserted).toHaveLength(0);
    expect(warnedLines(spies)).toHaveLength(3);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("draft has no moderation fallback", async () => {
  const spies = consoleSpies();
  try {
    const { deps, requests, inserted } = setup({
      model: imageApiRow(),
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [{ status: 403, body: refusalBody() }, { body: fallbackImage }],
    });
    await expect(generate({ ...request, assetType: "image", prompt: "a red maple leaf" }, deps)).rejects.toThrow(
      "black-forest-labs/flux-3-1-image declined this prompt. No image was made.",
    );
    expect(requests).toHaveLength(1);
    expect(inserted).toHaveLength(0);
    expect(warnedLines(spies)).toHaveLength(1);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("a requested 16:9 is sent to every image model, and the prompt states 16:9", async () => {
  const prompt = "A jar on a table. Aspect ratio: 16:9";
  const rows = [
    { tier: "draft" as const, model: imageApiRow(), extra: { resolution: "1K", quality: "low" } },
    { tier: "standard" as const, model: maiRow(), extra: {} },
    { tier: "best" as const, model: gptImageRow(), extra: { quality: "high" } },
  ];
  for (const row of rows) {
    const { deps, requests, inserted } = setup({
      model: row.model,
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      body: imageApiBody,
    });
    await generate(
      { ...request, assetType: "image", qualityTier: row.tier, prompt, imageAspectRatio: "16:9" },
      deps,
    );
    const body = requestBody(requests[0]);
    expect(body.aspect_ratio).toBe("16:9");
    expect(body.prompt).toBe(prompt);
    expect(body).toMatchObject(row.extra);
    expect(inserted[0]?.prompt).toBe(prompt);
  }
});

test("4:5 stays 4:5 on GPT Image and FLUX, and MAI uses the recorded 3:4 stand-in", async () => {
  const prompt = "A jar on a table. Aspect ratio: 4:5";
  const exact = [
    { tier: "draft" as const, model: imageApiRow() },
    { tier: "best" as const, model: gptImageRow() },
  ];
  for (const row of exact) {
    const { deps, requests } = setup({
      model: row.model,
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      body: imageApiBody,
    });
    await generate(
      { ...request, assetType: "image", qualityTier: row.tier, prompt, imageAspectRatio: "4:5" },
      deps,
    );
    const body = requestBody(requests[0]);
    expect(body.aspect_ratio).toBe("4:5");
    expect(body.prompt).toBe(prompt);
  }

  const mai = setup({
    model: maiRow(),
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: imageApiBody,
  });
  await generate(
    { ...request, assetType: "image", qualityTier: "standard", prompt, imageAspectRatio: "4:5" },
    mai.deps,
  );
  const mapped = requestBody(mai.requests[0]);
  expect(mapped.aspect_ratio).toBe("3:4");
  expect(mapped.prompt).toBe("A jar on a table. Aspect ratio: 3:4");
  expect(mai.inserted[0]?.prompt).toBe("A jar on a table. Aspect ratio: 3:4");
});

test("the moderation fallback keeps the requested shape instead of the row default", async () => {
  const prompt = "A jar on a table. Aspect ratio: 16:9";
  const { deps, requests } = setup({
    models: imagePair,
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    responses: [{ status: 403, body: refusalBody() }, { body: fallbackImage }],
  });
  await generate(
    { ...request, assetType: "image", qualityTier: "best", prompt, imageAspectRatio: "16:9" },
    deps,
  );
  expect(requestBody(requests[0])).toMatchObject({
    model: "openai/gpt-image-2.6-sunburst",
    aspect_ratio: "16:9",
    quality: "high",
    prompt,
  });
  expect(requestBody(requests[1])).toMatchObject({
    model: "microsoft/mai-image-2.7",
    aspect_ratio: "16:9",
    prompt,
  });
  expect(requestBody(requests[1]).quality).toBeUndefined();
});

test("a chat image row cannot drop a requested picture shape", async () => {
  const { deps, requests } = setup({
    model: {
      ...draft,
      asset_type: "image",
      max_image_usd: "0.040000",
    },
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
  });
  await expect(
    generate(
      { ...request, assetType: "image", prompt: "A jar. Aspect ratio: 16:9", imageAspectRatio: "16:9" },
      deps,
    ),
  ).rejects.toThrow(/picture-shape/);
  expect(requests).toHaveLength(0);
});

test("only a moderation refusal triggers the one retry", async () => {
  const cases: { status?: number; body?: unknown; fetchError?: Error; raw?: string }[] = [
    { status: 400, body: { error: { code: 400, message: "invalid parameter" } } },
    { status: 400, body: { error: { code: 400, message: "resolution is not supported" } } },
    {
      status: 400,
      body: {
        error: {
          code: 400,
          message: "invalid parameter",
          metadata: {
            raw: JSON.stringify({
              prompt: "content moderation in the prompt",
              error: { message: "invalid parameter" },
            }),
          },
        },
      },
    },
    { status: 401, body: { error: { message: `bad key ${KEY}` } } },
    {
      status: 401,
      body: { error: { message: "Azure MAI blocked this request through content moderation." } },
    },
    { status: 429, body: { error: { message: "rate limit", metadata: moderationMetadata } } },
    {
      status: 500,
      body: {
        error: {
          code: "content_filter",
          message: "Azure MAI blocked this request through content moderation.",
          metadata: { provider_code: "ResponsibleAIPolicyViolation" },
        },
      },
    },
    {
      status: 502,
      body: { error: { message: "overloaded", metadata: moderationMetadata }, usage: { cost: 9 } },
    },
    {
      status: 403,
      body: {
        error: {
          code: 403,
          message: "Budget limit exceeded (weekly limit).",
          metadata: { limit_source: "openrouter_key_limit", spend_usd: 50, limit_usd: 50 },
        },
      },
    },
    {
      status: 403,
      body: {
        error: {
          code: 403,
          message: "Budget limit exceeded. Azure MAI blocked this request through content moderation.",
          metadata: { limit_source: "openrouter_key_limit" },
        },
      },
    },
    {
      status: 403,
      body: {
        error: {
          code: 403,
          message: "Request blocked: prompt injection patterns detected",
          metadata: { patterns: ["ignore all previous instructions"] },
        },
      },
    },
    { status: 200, body: { data: [], usage: { prompt_tokens: 1, completion_tokens: 0, cost: 0.01 } } },
    { fetchError: new Error("socket hang up") },
    { status: 200, raw: "not json" },
  ];
  for (const scripted of cases) {
    const spies = consoleSpies();
    try {
      const { deps, requests, inserted } = setup({
        models: imagePair,
        spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
        responses: [scripted, { body: fallbackImage }],
      });
      const error = await generate(
        { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf" },
        deps,
      ).then(
        () => null,
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(GatewayError);
      expect(error).not.toBeInstanceOf(SpendCapError);
      expect(requests).toHaveLength(1);
      expect(inserted).toHaveLength(0);
      expect(String(error)).not.toContain(KEY);
      const lines = outcomeLines(spies);
      expect(lines).toHaveLength(1);
      const logged = outcomePayload(lines[0] ?? "");
      expect(logged.moderation).toBe(false);
      expect(logged.httpStatus).toBe(scripted.fetchError ? null : (scripted.status ?? 200));
      const visible = JSON.stringify(logged);
      expect(visible).not.toContain(KEY);
      expect(visible).not.toContain("Authorization");
      expect(visible).not.toContain("Bearer");
      expect(visible).not.toContain("FLAGGED-SNIPPET");
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  }
});

test("provider moderation codes and a 200 with no image still fall back once", async () => {
  const bodies = [
    { status: 400, body: { error: { code: 400, message: "bad", metadata: { provider_code: "moderation_blocked" } } } },
    { status: 400, body: { error: { code: "content_safety_violation", message: "Blocked by content moderation" } } },
    {
      status: 403,
      body: { error: { code: 403, message: "refused", metadata: { error_type: "refusal", provider_name: "OpenAI" } } },
    },
    {
      status: 200,
      body: {
        data: [],
        usage: { cost: 0 },
        status: "Request Moderated",
        details: { "Moderation Reasons": ["Violence"] },
      },
    },
    {
      status: 200,
      body: {
        data: [{ url: "  " }],
        usage: { cost: 0 },
        error: { message: "Your request was rejected by the safety system." },
      },
    },
  ];
  for (const scripted of bodies) {
    const { deps, requests, inserted } = setup({
      models: imagePair,
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [scripted, { body: fallbackImage }],
    });
    const result = await generate(
      { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf" },
      deps,
    );
    expect(requests).toHaveLength(2);
    expect(requestBody(requests[1])?.model).toBe("openai/gpt-image-2.6-sunburst");
    expect(result.fallbackFromModelId).toBe("microsoft/mai-image-2.7");
    expect(inserted.some((row) => row.refused === true)).toBe(false);
  }
});

test("the fallback is blocked by its own ceiling or by a fresh spend check, with no second call", async () => {
  const ceiling = setup({
    models: [maiRow(), gptImageRow({ max_cost_usd: "0.010000" })],
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    responses: [{ status: 403, body: refusalBody() }, { body: fallbackImage }],
  });
  const ceilingError = await generate(
    { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf" },
    ceiling.deps,
  ).then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(ceilingError).toBeInstanceOf(CostCeilingError);
  expect((ceilingError as Error).message).toMatch(/\$0\.15/);
  expect((ceilingError as Error).message).toMatch(/\$0\.01/);
  expect(ceiling.requests).toHaveLength(1);
  expect(ceiling.inserted).toHaveLength(0);

  const capped = setup({
    models: imagePair,
    spend: { monthly_spend_cap_usd: "0.100000", spend_usd: "0" },
    responses: [{ status: 403, body: refusalBody() }, { body: fallbackImage }],
  });
  const capError = await generate(
    { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf" },
    capped.deps,
  ).then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(capError).toBeInstanceOf(SpendCapError);
  expect(String(capError)).toMatch(/\$0\.15/);
  expect(capped.requests).toHaveLength(1);
  expect(capped.inserted).toHaveLength(0);
  expect(capped.spendReads).toHaveLength(2);

  const reread = setup({
    models: imagePair,
    spendSequence: [
      { monthly_spend_cap_usd: "1.000000", spend_usd: "0" },
      { monthly_spend_cap_usd: "1.000000", spend_usd: "0.900000" },
    ],
    responses: [{ status: 403, body: refusalBody({}, 0.02) }, { body: fallbackImage }],
  });
  const blocked = await generate(
    { ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf" },
    reread.deps,
  ).then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(blocked).toBeInstanceOf(SpendCapError);
  expect(reread.requests).toHaveLength(1);
  expect(reread.spendReads).toHaveLength(2);
  expect(reread.inserted).toHaveLength(1);
  expect(reread.inserted[0]).toMatchObject({ model_id: "microsoft/mai-image-2.7", cost_usd: 0.02, refused: true });
});

test("a fallback that fails for a non-moderation reason is not tried again", async () => {
  const { deps, requests, inserted } = setup({
    models: imagePair,
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    responses: [
      { status: 403, body: refusalBody() },
      { status: 502, body: { error: { message: "overloaded" }, usage: { cost: 4 } } },
      { body: fallbackImage },
    ],
  });
  await expect(
    generate({ ...request, assetType: "image", qualityTier: "standard", prompt: "a red maple leaf" }, deps),
  ).rejects.toThrow(/overloaded/);
  expect(requests).toHaveLength(2);
  expect(requestBody(requests[1])?.model).toBe("openai/gpt-image-2.6-sunburst");
  expect(inserted).toHaveLength(0);
});

// RECONSTRUCTED, NOT CAPTURED.
// The live site showed "Azure MAI blocked this request through content moderation."
// and did not keep OpenRouter's HTTP status or JSON body. The gateway did not
// log either one, so this fixture is not a capture. It uses OpenRouter's
// documented envelope (error.code, error.message, error.metadata) and the
// likely HTTP 400 form: that sentence, with no moderation code. Replace it
// with a generation_provider_outcome line from Vercel when one is pasted in.
const AZURE_MAI_MESSAGE = "Azure MAI blocked this request through content moderation.";

test("the reconstructed Azure MAI refusal falls back, including a 400 with no moderation code", async () => {
  const davePrompt = "young couple on a tropical beach with cocktails in their hands";
  const bytes = `iVBORw0KGgo${"A".repeat(240)}`;
  const note = "Made by openai/gpt-image-2.6-sunburst because microsoft/mai-image-2.7 declined this prompt.";
  const cases: { status: number; body: unknown; errorCode: string | number | null }[] = [
    {
      status: 400,
      errorCode: 400,
      body: {
        error: {
          code: 400,
          message: AZURE_MAI_MESSAGE,
          metadata: { provider_name: "Azure", flagged_input: "FLAGGED-SNIPPET" },
        },
        data: [{ b64_json: bytes, url: "https://example.test/secret.png" }],
      },
    },
    { status: 400, errorCode: null, body: { error: { message: AZURE_MAI_MESSAGE } } },
    { status: 403, errorCode: 403, body: { error: { code: 403, message: AZURE_MAI_MESSAGE, metadata: { provider_name: "Azure" } } } },
    { status: 422, errorCode: 422, body: { error: { code: 422, message: AZURE_MAI_MESSAGE } } },
    {
      status: 200,
      errorCode: null,
      body: { data: [], usage: { cost: 0 }, error: { message: AZURE_MAI_MESSAGE } },
    },
    { status: 400, errorCode: null, body: { error: AZURE_MAI_MESSAGE } },
    {
      status: 400,
      errorCode: 400,
      body: {
        error: {
          code: 400,
          message: "Provider returned error",
          metadata: { provider_name: "Azure", raw: AZURE_MAI_MESSAGE },
        },
      },
    },
    {
      status: 400,
      errorCode: 400,
      body: {
        error: {
          code: 400,
          message: "Provider returned error",
          metadata: {
            provider_name: "Azure",
            raw: JSON.stringify({ error: { message: AZURE_MAI_MESSAGE } }),
          },
        },
      },
    },
    {
      status: 400,
      errorCode: 400,
      body: { error: { code: 400, message: "no", innererror: { code: "ResponsibleAIPolicyViolation" } } },
    },
    {
      status: 400,
      errorCode: 400,
      body: { error: { code: 400, message: "no", metadata: { provider_code: "ResponsibleAIPolicyViolation" } } },
    },
    { status: 400, errorCode: 400, body: { error: { code: 400, message: "Your request was rejected by the safety system." } } },
    { status: 400, errorCode: 400, body: { error: { code: 400, message: "blocked this request for moderation" } } },
    { status: 400, errorCode: null, body: { error: { message: "The content filter rejected this request." } } },
    { status: 400, errorCode: null, body: { error: { message: "Rejected by the content_filter." } } },
    { status: 422, errorCode: null, body: { error: { message: "This prompt was moderated." } } },
    { status: 400, errorCode: null, body: { error: { message: "Blocked by the responsible AI policy." } } },
  ];

  for (const [index, scripted] of cases.entries()) {
    const spies = consoleSpies();
    try {
      const { deps, requests, inserted } = setup({
        models: imagePair,
        spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
        responses: [{ status: scripted.status, body: scripted.body }, { body: fallbackImage }],
      });
      const result = await generate(
        { ...request, assetType: "image", qualityTier: "standard", prompt: davePrompt },
        deps,
      );
      expect(requests).toHaveLength(2);
      expect(requestBody(requests[1])?.model).toBe("openai/gpt-image-2.6-sunburst");
      expect(result.fallbackFromModelId).toBe("microsoft/mai-image-2.7");
      expect(result.fallbackNote).toBe(note);
      expect(inserted.some((row) => row.refused === true)).toBe(false);
      const lines = outcomeLines(spies);
      expect(lines).toHaveLength(1);
      const logged = outcomePayload(lines[0] ?? "");
      expect(logged).toMatchObject({
        event: "generation_provider_outcome",
        moderation: true,
        httpStatus: scripted.status,
        modelId: "microsoft/mai-image-2.7",
        errorCode: scripted.errorCode,
        prompt: davePrompt,
      });
      const visible = JSON.stringify(logged);
      expect(visible).not.toContain(KEY);
      expect(visible).not.toContain("Authorization");
      expect(visible).not.toContain("Bearer");
      expect(visible).not.toContain(bytes);
      expect(visible).not.toContain("FLAGGED-SNIPPET");
      expect(visible).not.toContain("secret.png");
      if (index === 0) {
        expect(logged.message).toBe(AZURE_MAI_MESSAGE);
        expect(logged.bodyKeys).toEqual(["error", "data"]);
        expect(logged.error).toEqual({
          code: 400,
          message: AZURE_MAI_MESSAGE,
          metadata: { provider_name: "Azure", flagged_input: "[omitted]" },
        });
      }
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  }
});

test("a provider error log keeps the status and message and drops the key, the long prompt, and image bytes", async () => {
  const spies = consoleSpies();
  try {
    const prompt = `${"leaf ".repeat(20)}ENDMARKER`;
    const blob = "C".repeat(300);
    const { deps, requests, inserted } = setup({
      models: imagePair,
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [
        {
          status: 400,
          body: {
            error: {
              code: 400,
              message: `invalid parameter ${KEY}`,
              metadata: { raw: blob, prompt: `${"p".repeat(120)}ENDPROMPT` },
            },
          },
        },
        { body: fallbackImage },
      ],
    });
    await expect(
      generate({ ...request, assetType: "image", qualityTier: "standard", prompt }, deps),
    ).rejects.toThrow(/invalid parameter/);
    expect(requests).toHaveLength(1);
    expect(requestBody(requests[0])?.prompt).toContain("ENDMARKER");
    expect(inserted).toHaveLength(0);
    const logged = outcomePayload(outcomeLines(spies)[0] ?? "");
    expect(logged).toMatchObject({
      moderation: false,
      httpStatus: 400,
      errorCode: 400,
      message: "invalid parameter [redacted]",
    });
    const preview = String(logged.prompt);
    expect(preview.startsWith("leaf leaf")).toBe(true);
    expect(preview.endsWith("...")).toBe(true);
    expect(preview).toHaveLength(83);
    expect(preview).not.toContain("ENDMARKER");
    const visible = JSON.stringify(logged);
    expect(visible).not.toContain(KEY);
    expect(visible).not.toContain(blob);
    expect(visible).not.toContain("ENDPROMPT");
    expect(visible).not.toContain("Authorization");
    expect(visible).not.toContain("Bearer");
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("draft still does not fall back when the error is the Azure MAI sentence", async () => {
  const spies = consoleSpies();
  try {
    const { deps, requests, inserted } = setup({
      model: imageApiRow(),
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [
        { status: 400, body: { error: { message: AZURE_MAI_MESSAGE } } },
        { body: fallbackImage },
      ],
    });
    await expect(generate({ ...request, assetType: "image", prompt: "a red maple leaf" }, deps)).rejects.toThrow(
      "black-forest-labs/flux-3-1-image declined this prompt. No image was made.",
    );
    expect(requests).toHaveLength(1);
    expect(inserted).toHaveLength(0);
    expect(outcomePayload(outcomeLines(spies)[0] ?? "").moderation).toBe(true);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("a text model does not fall back on a moderation sentence", async () => {
  const spies = consoleSpies();
  try {
    const { deps, requests } = setup({
      status: 400,
      body: { error: { code: 400, message: AZURE_MAI_MESSAGE } },
    });
    await expect(generate(request, deps)).rejects.toThrow(AZURE_MAI_MESSAGE);
    expect(requests).toHaveLength(1);
    expect(outcomePayload(outcomeLines(spies)[0] ?? "").moderation).toBe(true);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("a spend cap or a price ceiling is not a provider error and is not logged", async () => {
  const spies = consoleSpies();
  try {
    const capped = setup({ spend: { monthly_spend_cap_usd: "0.100000", spend_usd: "0.100000" } });
    await expect(generate(request, capped.deps)).rejects.toBeInstanceOf(SpendCapError);
    expect(capped.requests).toHaveLength(0);

    const ceiling = setup({
      model: imageApiRow({ max_cost_usd: "0.001000" }),
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    });
    await expect(generate({ ...request, assetType: "image" }, ceiling.deps)).rejects.toBeInstanceOf(CostCeilingError);
    expect(ceiling.requests).toHaveLength(0);
    expect(outcomeLines(spies)).toEqual([]);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

const photo =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

test("a photo is reserved before the call and is left out of the generation log", async () => {
  const blocked = setup({ spend: { monthly_spend_cap_usd: "0.000200", spend_usd: "0" } });
  await expect(
    generate({ ...request, prompt: "Hi", images: [{ mediaType: "image/png", base64: photo }] }, blocked.deps),
  ).rejects.toBeInstanceOf(SpendCapError);
  expect(blocked.requests).toHaveLength(0);
  expect(blocked.inserted).toHaveLength(0);

  const tight = setup({
    model: { ...draft, max_cost_usd: "0.000150" },
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
  });
  await expect(
    generate({ ...request, prompt: "Hi", images: [{ mediaType: "image/png", base64: photo }] }, tight.deps),
  ).rejects.toBeInstanceOf(CostCeilingError);
  expect(tight.requests).toHaveLength(0);

  const { deps, requests, inserted } = setup({ spend: { monthly_spend_cap_usd: "1", spend_usd: "0" } });
  await generate({ ...request, prompt: "Hi", images: [{ mediaType: "image/png", base64: photo }] }, deps);
  const body = JSON.parse(String(requests[0]?.init?.body));
  const content = body.messages[0].content;
  expect(content[0]).toEqual({ type: "text", text: "Hi" });
  expect(content[1].image_url.url).toContain(photo);
  expect(inserted[0]?.prompt).toBe("Hi");
  expect(JSON.stringify(inserted)).not.toContain(photo);
});

const shrunkJpeg = Buffer.from(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])).toString("base64");

const sonnet: ModelRow = {
  asset_type: "text",
  quality_tier: "standard",
  model_id: "anthropic/claude-sonnet-5.5",
  max_cost_usd: "0.045600",
  max_output_tokens: 2048,
  max_prompt_usd_per_million: "2.500000",
  max_completion_usd_per_million: "12.500000",
  max_image_usd: "0",
  enabled: true,
};

test("a photo caption reserves the photo, settles the real cost, and releases a failed call", async () => {
  const prompt = "Look";
  const photoRequest: GenerateRequest = {
    ...request,
    assetType: "text",
    qualityTier: "standard",
    prompt,
    images: [{ mediaType: "image/jpeg", base64: shrunkJpeg }],
  };
  const textOnly = setup({
    model: sonnet,
    spend: { monthly_spend_cap_usd: "0.027000", spend_usd: "0" },
  });
  await generate({ ...photoRequest, images: undefined }, textOnly.deps);
  expect(textOnly.rpcCalls.map((call) => call.name)).toEqual(["reserve_spend", "settle_spend"]);

  const over = setup({
    model: sonnet,
    spend: { monthly_spend_cap_usd: "0.027000", spend_usd: "0" },
  });
  await expect(generate(photoRequest, over.deps)).rejects.toBeInstanceOf(SpendCapError);
  expect(over.requests).toHaveLength(0);
  expect(over.inserted).toHaveLength(0);
  expect(over.rpcCalls.map((call) => call.name)).toEqual(["reserve_spend"]);
  expect(over.rpcCalls[0]?.args.p_ceiling_usd).toBe("0.029610");

  const paid = setup({
    model: sonnet,
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    body: {
      id: "gen-photocaption0001",
      choices: [{ message: { content: "Tomatoes in the backyard." } }],
      usage: { prompt_tokens: 1800, completion_tokens: 40, cost: 0.008 },
    },
  });
  const result = await generate(photoRequest, paid.deps);
  expect(result.costUsd).toBe(0.008);
  expect(result.modelId).toBe("anthropic/claude-sonnet-5.5");
  const body = JSON.parse(String(paid.requests[0]?.init?.body));
  expect(body.messages[0].content[1].image_url.url).toContain(shrunkJpeg);
  expect(paid.inserted[0]?.prompt).toBe(prompt);
  expect(JSON.stringify(paid.inserted)).not.toContain(shrunkJpeg);
  expect(paid.inserted[0]?.cost_usd).toBe(0.008);
  expect(paid.rpcCalls.map((call) => call.name)).toEqual(["reserve_spend", "settle_spend"]);
  expect(paid.rpcCalls[0]?.args.p_ceiling_usd).toBe("0.029610");
  expect(paid.rpcCalls[1]?.args.p_cost_usd).toBe("0.008000");

  const failed = setup({
    model: sonnet,
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    status: 502,
    body: { error: { message: "overloaded" }, usage: { cost: 9 } },
  });
  await expect(generate(photoRequest, failed.deps)).rejects.toBeInstanceOf(GatewayError);
  expect(failed.inserted).toHaveLength(0);
  expect(failed.rpcCalls.map((call) => call.name)).toEqual(["reserve_spend", "release_spend"]);
  expect(failed.rpcCalls.some((call) => call.name === "settle_spend")).toBe(false);
});

test("an image edit sends the picture as an input reference and keeps it out of the log", async () => {
  const spies = consoleSpies();
  try {
    const { deps, requests, inserted } = setup({
      model: gptImageRow(),
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      body: imageApiBody,
    });
    const result = await generate(
      {
        ...request,
        assetType: "image",
        qualityTier: "best",
        prompt: "make the jar blue",
        imageSeed: 424242,
        images: [{ mediaType: "image/png", base64: photo }],
      },
      deps,
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/images");
    expect(requestBody(requests[0])).toEqual({
      model: "openai/gpt-image-2.6-sunburst",
      prompt: "make the jar blue",
      n: 1,
      response_format: "url",
      quality: "high",
      seed: 424242,
      input_references: [{ type: "image_url", image_url: { url: `data:image/png;base64,${photo}` } }],
    });
    expect(inserted[0]?.prompt).toBe("make the jar blue");
    expect(inserted[0]?.ceiling_usd).toBe(0.166);
    expect(result.editSwitched).toBe(false);
    expect(result.editSwitchedFromModelId).toBeUndefined();
    const logged = JSON.stringify(inserted) + spies.map((spy) => spy.mock.calls).flat().join(" ");
    expect(logged).not.toContain(photo);
    expect(logged).not.toContain("data:image");
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("an edit refuses a picture over the size limit before any provider call", async () => {
  const huge = "A".repeat(6_000_001);
  const { deps, requests, inserted } = setup({
    model: gptImageRow(),
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
  });
  await expect(
    generate(
      {
        ...request,
        assetType: "image",
        qualityTier: "best",
        prompt: "make the jar blue",
        images: [{ mediaType: "image/png", base64: huge }],
      },
      deps,
    ),
  ).rejects.toThrow(/could not be read/i);
  expect(requests).toHaveLength(0);
  expect(inserted).toHaveLength(0);
});

test("an edit ceiling includes the input picture, and the cap blocks before the provider call", async () => {
  const blocked = setup({
    model: imageApiRow(),
    spend: { monthly_spend_cap_usd: "0.009375", spend_usd: "0" },
  });
  await expect(
    generate(
      {
        ...request,
        assetType: "image",
        qualityTier: "draft",
        prompt: "make the jar blue",
        images: [{ mediaType: "image/png", base64: photo }],
      },
      blocked.deps,
    ),
  ).rejects.toBeInstanceOf(SpendCapError);
  expect(blocked.requests).toHaveLength(0);
  expect(blocked.inserted).toHaveLength(0);

  const allowed = setup({
    model: imageApiRow(),
    spend: { monthly_spend_cap_usd: "0.020000", spend_usd: "0" },
    body: imageApiBody,
  });
  const result = await generate(
    {
      ...request,
      assetType: "image",
      qualityTier: "draft",
      prompt: "make the jar blue",
      images: [{ mediaType: "image/png", base64: photo }],
    },
    allowed.deps,
  );
  expect(allowed.requests).toHaveLength(1);
  expect(result.ceilingUsd).toBeCloseTo(0.012968, 6);
  expect(allowed.inserted[0]?.ceiling_usd).toBeCloseTo(0.012968, 6);
  expect(requestBody(allowed.requests[0]).input_references).toBeDefined();

  const overRow = setup({
    model: imageApiRow({ max_cost_usd: "0.001000" }),
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
  });
  await expect(
    generate(
      {
        ...request,
        assetType: "image",
        qualityTier: "draft",
        prompt: "make the jar blue",
        images: [{ mediaType: "image/png", base64: photo }],
      },
      overRow.deps,
    ),
  ).rejects.toBeInstanceOf(CostCeilingError);
  expect(overRow.requests).toHaveLength(0);
});

test("editModelFor switches a non-editor before the provider call", async () => {
  const painter = imageApiRow({
    quality_tier: "draft",
    model_id: "vendor/painter",
    max_cost_usd: "0.040000",
    max_image_usd: "0.040000",
    fallback_quality_tier: null,
  });
  const { deps, requests } = setup({
    models: [painter, gptImageRow()],
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: imageApiBody,
  });
  const result = await generate(
    {
      ...request,
      assetType: "image",
      qualityTier: "draft",
      prompt: "make the jar blue",
      images: [{ mediaType: "image/png", base64: photo }],
    },
    deps,
  );
  expect(requests).toHaveLength(1);
  expect(requestBody(requests[0]).model).toBe("openai/gpt-image-2.6-sunburst");
  expect(result).toMatchObject({
    modelId: "openai/gpt-image-2.6-sunburst",
    editSwitched: true,
    editSwitchedFromModelId: "vendor/painter",
  });
  expect(JSON.stringify(requests)).not.toContain("vendor/painter");
});

test("an edit on MAI's tier switches to FLUX and never calls MAI", async () => {
  const { deps, requests } = setup({
    models: [maiRow(), gptImageRow(), imageApiRow()],
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: imageApiBody,
  });
  const result = await generate(
    {
      ...request,
      assetType: "image",
      qualityTier: "standard",
      prompt: "make the jar blue",
      images: [{ mediaType: "image/png", base64: photo }],
    },
    deps,
  );
  expect(requests).toHaveLength(1);
  expect(requestBody(requests[0]).model).toBe("black-forest-labs/flux-3-1-image");
  expect(JSON.stringify(requests)).not.toContain("mai-image");
  expect(result).toMatchObject({
    modelId: "black-forest-labs/flux-3-1-image",
    editSwitched: true,
    editSwitchedFromModelId: "microsoft/mai-image-2.7",
  });
});

test("an edit fallback never reaches MAI", async () => {
  const { deps, requests } = setup({
    models: [maiRow(), gptImageRow(), imageApiRow()],
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    responses: [{ status: 403, body: refusalBody({}, 0) }, { body: imageApiBody }],
  });
  const result = await generate(
    {
      ...request,
      assetType: "image",
      qualityTier: "best",
      prompt: "make the jar blue",
      images: [{ mediaType: "image/png", base64: photo }],
    },
    deps,
  );
  expect(requests).toHaveLength(2);
  expect(requestBody(requests[0]).model).toBe("openai/gpt-image-2.6-sunburst");
  expect(requestBody(requests[1]).model).toBe("black-forest-labs/flux-3-1-image");
  expect(JSON.stringify(requests)).not.toContain("mai-image");
  expect(result.modelId).toBe("black-forest-labs/flux-3-1-image");
  expect(result.fallbackFromModelId).toBe("openai/gpt-image-2.6-sunburst");
});

test("a picture edit can turn the fallback off so a refusal is one call", async () => {
  const { deps, requests } = setup({
    models: [maiRow(), gptImageRow(), imageApiRow()],
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    responses: [{ status: 403, body: refusalBody({}, 0) }, { body: imageApiBody }],
  });
  await expect(
    generate(
      {
        ...request,
        assetType: "image",
        qualityTier: "draft",
        prompt: "make the jar blue",
        images: [{ mediaType: "image/png", base64: photo }],
        retryImageFallback: false,
      },
      deps,
    ),
  ).rejects.toThrow(/declined this prompt/);
  expect(requests).toHaveLength(1);
  expect(requestBody(requests[0]).model).toBe("black-forest-labs/flux-3-1-image");
  expect(JSON.stringify(requests)).not.toContain("mai-image");
  expect(JSON.stringify(requests)).not.toContain("gpt-image");
});

// Documented OpenRouter reply for black-forest-labs/flux-3-1-image, including an
// edit: the request sends input_references and the reply shape is the same.
// Recorded from the image generation guide and the model llms.txt on 2026-12-07
// (https://openrouter.ai/docs/guides/overview/multimodal/image-generation and
// https://openrouter.ai/black-forest-labs/flux-3-1-image/llms.txt).
// The JSON body has no generation id. GET /api/v1/generation documents the id as
// ^gen-[0-9A-Za-z-]+$ and at most 128 characters; its example is used below.
// Image calls carry that id on the X-Generation-Id header.
const FLUX_EDIT_REPLY = {
  created: 1748372400,
  data: [
    {
      url: "https://storage.googleapis.com/openrouter-generated-media-us/v1/example.png",
      media_type: "image/png",
    },
  ],
  expires_at: 1748458800,
  usage: { prompt_tokens: 0, completion_tokens: 4175, total_tokens: 4175, cost: 0.04 },
};
const FLUX_EDIT_ID = "gen-3bhGkxlo4XFrqiabUM7NDtwDzWwG";
const FLUX_EDIT_ID_MAX = `gen-${"a".repeat(124)}`;

function fluxEditRow(): ModelRow {
  return imageApiRow({ max_cost_usd: "0.050000", max_image_usd: "0.050000" });
}

function openRouterIdAllowed(value: string): boolean {
  return value === value.trim() && value.length <= 128 && /^gen-[0-9A-Za-z-]+$/.test(value);
}

const fluxEditRequest: GenerateRequest = {
  ...request,
  assetType: "image",
  qualityTier: "draft",
  prompt: "make the jar blue",
  images: [{ mediaType: "image/png", base64: photo }],
};

test("a FLUX edit id comes from X-Generation-Id and passes the generation check", async () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../../supabase/migrations/20261207190000_provider_generation_id_pattern.sql"),
    "utf8",
  );
  expect(sql).toContain("char_length(provider_generation_id) <= 128");
  expect(sql).toContain("^gen-[0-9A-Za-z-]+$");
  expect(sql.toLowerCase()).not.toMatch(/delete\s+from/);
  expect(openRouterIdAllowed(FLUX_EDIT_ID)).toBe(true);
  expect(openRouterIdAllowed(FLUX_EDIT_ID_MAX)).toBe(true);
  expect(FLUX_EDIT_ID_MAX.length).toBe(128);
  expect(/^gen-[0-9A-Za-z-]{1,120}$/.test(FLUX_EDIT_ID_MAX)).toBe(false);
  expect(openRouterIdAllowed(`gen-${"a".repeat(125)}`)).toBe(false);
  expect(openRouterIdAllowed("gen_img_1")).toBe(false);

  const saved = setup({
    model: fluxEditRow(),
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    responses: [{ headers: { "X-Generation-Id": FLUX_EDIT_ID }, body: FLUX_EDIT_REPLY }],
  });
  const result = await generate(fluxEditRequest, saved.deps);
  expect(saved.requests[0]?.url).toBe("https://openrouter.ai/api/v1/images");
  expect(requestBody(saved.requests[0]).input_references).toEqual([
    { type: "image_url", image_url: { url: `data:image/png;base64,${photo}` } },
  ]);
  expect(result.providerGenerationId).toBe(FLUX_EDIT_ID);
  expect(result.warning).toBeUndefined();
  expect(saved.inserted[0]).toMatchObject({
    provider_generation_id: FLUX_EDIT_ID,
    cost_usd: 0.04,
    cost_is_actual: true,
    model_id: "black-forest-labs/flux-3-1-image",
  });
  expect(openRouterIdAllowed(String(saved.inserted[0]?.provider_generation_id))).toBe(true);

  const longest = setup({
    model: fluxEditRow(),
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    responses: [{ headers: { "X-Generation-Id": FLUX_EDIT_ID_MAX }, body: FLUX_EDIT_REPLY }],
  });
  const longResult = await generate(fluxEditRequest, longest.deps);
  expect(longResult.providerGenerationId).toBe(FLUX_EDIT_ID_MAX);
  expect(longest.inserted[0]?.provider_generation_id).toBe(FLUX_EDIT_ID_MAX);

  const missing = setup({
    model: fluxEditRow(),
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    body: FLUX_EDIT_REPLY,
  });
  const noId = await generate(fluxEditRequest, missing.deps);
  expect(noId.providerGenerationId).toBe("");
  expect(noId.warning).toBeUndefined();
  expect(missing.inserted[0]?.provider_generation_id).toBeNull();
  expect(missing.inserted[0]?.cost_usd).toBe(0.04);
});

test("a FLUX chat reply keeps the generation id on the JSON body", async () => {
  const { deps, requests, inserted } = setup({
    model: imageApiRow({
      request_api: "chat",
      max_cost_usd: "1.000000",
      max_image_usd: "0.050000",
      max_prompt_usd_per_million: "1.000000",
      max_completion_usd_per_million: "1.000000",
      max_output_tokens: 100,
    }),
    spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    body: {
      id: "gen-abc123",
      choices: [{ message: { role: "assistant", content: "", images: [{ image_url: { url: imageUrl } }] } }],
      usage: { prompt_tokens: 12, completion_tokens: 24, total_tokens: 36, cost: 0.02 },
    },
  });
  const result = await generate(fluxEditRequest, deps);
  expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/chat/completions");
  const content = requestBody(requests[0]).messages as { content: { type: string }[] }[];
  expect(content[0]?.content.some((part) => part.type === "image_url")).toBe(true);
  expect(result.providerGenerationId).toBe("gen-abc123");
  expect(inserted[0]).toMatchObject({ provider_generation_id: "gen-abc123", cost_usd: 0.02 });
  expect(openRouterIdAllowed("gen-abc123")).toBe(true);
});

test("a missing cost column still asks for the database update", async () => {
  const { deps, inserted } = setup({
    model: fluxEditRow(),
    spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
    responses: [{ headers: { "X-Generation-Id": FLUX_EDIT_ID }, body: FLUX_EDIT_REPLY }],
    insertOutcomes: [
      {
        error: 'column "provider_generation_id" of relation "generations" does not exist',
        code: "42703",
      },
      { id: "row-1" },
    ],
  });
  const result = await generate(fluxEditRequest, deps);
  expect(result.warning).toMatch(/latest database update/);
  expect(result.warning).not.toMatch(/wasn't saved/);
  expect(result.costUsd).toBe(0.04);
  expect(inserted[1]).toMatchObject({ cost_usd: 0.04 });
  expect(inserted[1]).not.toHaveProperty("provider_generation_id");
});

test("a generation-id check failure keeps the cost and says so", async () => {
  const spies = consoleSpies();
  try {
    const { deps, inserted } = setup({
      model: fluxEditRow(),
      spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
      responses: [{ headers: { "X-Generation-Id": FLUX_EDIT_ID, Authorization: `Bearer ${KEY}` }, body: FLUX_EDIT_REPLY }],
      insertOutcomes: [
        {
          error: 'new row for relation "generations" violates check constraint "generations_provider_generation_id_check"',
          code: "23514",
          details: `Failing row contains (${KEY}, data:image/png;base64,${photo}, ${photo})`,
          hint: "Check the column provider_generation_id.",
        },
        { id: "row-kept" },
      ],
    });
    const result = await generate(fluxEditRequest, deps);
    expect(result.warning).toBe("The picture's tracking ID wasn't saved, but its cost was recorded.");
    expect(result.warning).not.toMatch(/database update/);
    expect(result.costLogged).toBeUndefined();
    expect(inserted).toHaveLength(2);
    expect(inserted[0]?.provider_generation_id).toBe(FLUX_EDIT_ID);
    expect(inserted[1]).toMatchObject({
      provider_generation_id: null,
      cost_usd: 0.04,
      cost_is_actual: true,
    });
    expect(inserted[1]?.ceiling_usd).toBeGreaterThan(0);
    const logged = spies
      .flatMap((spy) => spy.mock.calls.map((call) => String(call[0])))
      .filter((line) => line.includes("generation_id_save_failed"));
    expect(logged).toHaveLength(1);
    const line = logged[0] ?? "";
    expect(line).toContain("23514");
    expect(line).toContain("generations_provider_generation_id_check");
    expect(line).toContain(FLUX_EDIT_ID);
    expect(line).toContain("gen-openrouter");
    expect(line).toContain(`"providerGenerationIdLength":${FLUX_EDIT_ID.length}`);
    expect(line).not.toContain(KEY);
    expect(line).not.toContain(photo);
    expect(line).not.toContain("data:image");
    expect(line).not.toContain("iVBORw0KGgo");
    expect(line.toLowerCase()).not.toContain("bearer");
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

function reservedUsd(error: unknown): number {
  const message = error instanceof Error ? error.message : "";
  return Number(/up to \$([0-9.]+)/.exec(message)?.[1] ?? "0");
}

test("a picture with reference photos never reserves less than the same picture without them", async () => {
  const one = [{ mediaType: "image/png" as const, base64: photo }];
  const four = [photo, photo, photo, photo].map((base64) => ({ mediaType: "image/png" as const, base64 }));

  async function capReserve(
    model: ReturnType<typeof maiRow>,
    spend: { monthly_spend_cap_usd: string; spend_usd: string },
    images?: { mediaType: "image/png"; base64: string }[],
  ): Promise<number> {
    const run = setup({ model, spend });
    const tier = model.quality_tier === "best" ? "best" : "standard";
    try {
      await generate(
        {
          ...request,
          assetType: "image",
          qualityTier: tier,
          prompt: "a jar",
          ...(images ? { imageInput: "reference" as const, images } : {}),
        },
        run.deps,
      );
    } catch (error) {
      expect(error).toBeInstanceOf(SpendCapError);
      expect(run.requests).toHaveLength(0);
      return reservedUsd(error);
    }
    throw new Error("the monthly cap should have refused this picture");
  }

  const bare = await capReserve(maiRow(), { monthly_spend_cap_usd: "0.060000", spend_usd: "0" });
  const withOne = await capReserve(maiRow(), { monthly_spend_cap_usd: "0.060000", spend_usd: "0" }, one);
  const withFour = await capReserve(maiRow(), { monthly_spend_cap_usd: "0.050000", spend_usd: "0" }, four);
  expect(withOne).toBeGreaterThanOrEqual(bare);
  expect(withFour).toBeGreaterThanOrEqual(bare);
  expect(withOne).toBe(0.07);
  expect(withFour).toBe(0.07);

  const bestBare = await capReserve(gptImageRow(), { monthly_spend_cap_usd: "0.100000", spend_usd: "0" });
  const bestPhoto = await capReserve(gptImageRow(), { monthly_spend_cap_usd: "0.100000", spend_usd: "0" }, one);
  expect(bestPhoto).toBeGreaterThanOrEqual(bestBare);
  expect(bestPhoto).toBe(0.15);
});

test("a reference photo is reserved with its input cost and stays out of the log", async () => {
  const spies = consoleSpies();
  try {
    const photos = [photo, photo, photo, photo].map((base64) => ({ mediaType: "image/png" as const, base64 }));
    const tight = setup({
      model: maiRow(),
      spend: { monthly_spend_cap_usd: "0.050000", spend_usd: "0" },
    });
    await expect(
      generate(
        { ...request, assetType: "image", qualityTier: "standard", prompt: "a jar", imageInput: "reference", images: photos },
        tight.deps,
      ),
    ).rejects.toThrow(/up to \$0\.07/);
    expect(tight.requests).toHaveLength(0);

    const over = setup({
      model: maiRow(),
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
    });
    await expect(
      generate(
        {
          ...request,
          assetType: "image",
          qualityTier: "standard",
          prompt: "a jar",
          imageInput: "reference",
          images: [...photos, photos[0]],
        },
        over.deps,
      ),
    ).rejects.toThrow(PHOTO_OVER_CEILING_MESSAGE);
    expect(over.requests).toHaveLength(0);

    const { deps, requests, inserted } = setup({
      model: maiRow(),
      spend: { monthly_spend_cap_usd: "1", spend_usd: "0" },
      body: imageApiBody,
    });
    const result = await generate(
      { ...request, assetType: "image", qualityTier: "standard", prompt: "a jar", imageInput: "reference", images: photos },
      deps,
    );
    expect(result.modelId).toBe("microsoft/mai-image-2.7");
    expect(result.editSwitched).toBeUndefined();
    const body = requestBody(requests[0]);
    expect(body.model).toBe("microsoft/mai-image-2.7");
    expect(body.input_references).toHaveLength(4);
    expect(JSON.stringify(inserted)).not.toContain(photo);
    expect(outcomeLines(spies).join("\n")).not.toContain(photo);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});

test("a reference-photo refusal keeps the charge, and a fallback drops a photo it cannot take", async () => {
  const spies = consoleSpies();
  try {
    const one = [{ mediaType: "image/png" as const, base64: photo }];
    const charged = setup({
      model: maiRow({ fallback_quality_tier: null }),
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [{ status: 400, body: refusalBody({}, 0.02) }],
    });
    await expect(
      generate(
        { ...request, assetType: "image", qualityTier: "standard", prompt: "a child in the garden", imageInput: "reference", images: one },
        charged.deps,
      ),
    ).rejects.toThrow(/declined this prompt/);
    expect(charged.inserted.some((row) => row.refused === true && row.cost_usd === 0.02)).toBe(true);
    expect(JSON.stringify(charged.inserted)).not.toContain(photo);

    const dropped = setup({
      models: [maiRow({ fallback_quality_tier: "draft" }), imageApiRow()],
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [{ status: 403, body: refusalBody({}, 0.01) }, { body: imageApiBody }],
    });
    const made = await generate(
      { ...request, assetType: "image", qualityTier: "standard", prompt: "a jar", imageInput: "reference", images: one },
      dropped.deps,
    );
    expect(requestBody(dropped.requests[0]).input_references).toHaveLength(1);
    expect(requestBody(dropped.requests[1]).input_references).toBeUndefined();
    expect(requestBody(dropped.requests[1]).model).toBe("black-forest-labs/flux-3-1-image");
    expect(made.fallbackNote).toContain(PHOTO_FALLBACK_DROPPED);

    const kept = setup({
      models: imagePair,
      spend: { monthly_spend_cap_usd: "10", spend_usd: "0" },
      responses: [{ status: 403, body: refusalBody({}, 0.01) }, { body: imageApiBody }],
    });
    const retry = await generate(
      { ...request, assetType: "image", qualityTier: "standard", prompt: "a jar", imageInput: "reference", images: one },
      kept.deps,
    );
    expect(requestBody(kept.requests[1]).input_references).toHaveLength(1);
    expect(requestBody(kept.requests[1]).model).toBe("openai/gpt-image-2.6-sunburst");
    expect(retry.fallbackNote).not.toContain(PHOTO_FALLBACK_DROPPED);
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
});
