import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import { type AssetType, type QualityTier, ModelConfigError, getModel } from "./models";

type Row = {
  asset_type: string;
  quality_tier: string;
  model_id: string;
  max_cost_usd: number | string;
  max_output_tokens: number | string;
  max_prompt_usd_per_million: number | string;
  max_completion_usd_per_million: number | string;
  max_image_usd: number | string;
  enabled: boolean;
  request_api?: string | null;
  image_resolution?: string | null;
  image_quality?: string | null;
  image_aspect_ratio?: string | null;
  fallback_quality_tier?: string | null;
};

const draft: Row = {
  asset_type: "text",
  quality_tier: "draft",
  model_id: "example/named-model",
  max_cost_usd: "0.050000",
  max_output_tokens: 512,
  max_prompt_usd_per_million: "3.000000",
  max_completion_usd_per_million: "15.000000",
  max_image_usd: "0",
  enabled: true,
};

function fakeClient(
  result: { data: Row | null; error: { message: string } | null },
  calls: [string, string | boolean][] = [],
): SupabaseClient {
  const filter = {
    eq(column: string, value: string | boolean) {
      calls.push([column, value]);
      return filter;
    },
    maybeSingle() {
      return Promise.resolve(result);
    },
  };
  return {
    from(table: string) {
      if (table !== "model_configs") throw new Error(`unexpected table ${table}`);
      return { select: () => filter };
    },
  } as unknown as SupabaseClient;
}

test("reads the enabled model and its max cost", async () => {
  const calls: [string, string | boolean][] = [];
  const choice = await getModel(fakeClient({ data: draft, error: null }, calls), "text", "draft");
  expect(choice).toEqual({
    assetType: "text",
    qualityTier: "draft",
    modelId: "example/named-model",
    maxCostUsd: 0.05,
    maxOutputTokens: 512,
    maxPromptUsdPerMillion: 3,
    maxCompletionUsdPerMillion: 15,
    maxImageUsd: 0,
    requestApi: "chat",
    imageResolution: null,
    imageQuality: null,
    imageAspectRatio: null,
    fallbackQualityTier: null,
  });
  expect(calls).toEqual([
    ["asset_type", "text"],
    ["quality_tier", "draft"],
    ["enabled", true],
  ]);
});

test("accepts a numeric max cost", async () => {
  const choice = await getModel(
    fakeClient({ data: { ...draft, max_cost_usd: 0.2 }, error: null }),
    "text",
    "draft",
  );
  expect(choice.maxCostUsd).toBe(0.2);
});

test("rejects an unknown asset type or tier before querying", async () => {
  const supabase = {
    from() {
      throw new Error("should not query");
    },
  } as unknown as SupabaseClient;
  await expect(getModel(supabase, "poster" as AssetType, "draft")).rejects.toThrow(/asset type/);
  await expect(getModel(supabase, "text", "ultra" as QualityTier)).rejects.toThrow(ModelConfigError);
});

test("fails when nothing is enabled for that pair", async () => {
  await expect(getModel(fakeClient({ data: null, error: null }), "image", "best")).rejects.toThrow(
    "No enabled model for image/best.",
  );
});

test("fails when the query returns an error", async () => {
  await expect(
    getModel(fakeClient({ data: null, error: { message: "connection refused" } }), "text", "draft"),
  ).rejects.toThrow("Model config lookup failed: connection refused");
});

test("reads an Image API row's size and quality", async () => {
  const choice = await getModel(
    fakeClient({
      data: {
        ...draft,
        asset_type: "image",
        quality_tier: "draft",
        request_api: "images",
        image_resolution: "1K",
        image_quality: "low",
      },
      error: null,
    }),
    "image",
    "draft",
  );
  expect(choice.requestApi).toBe("images");
  expect(choice.imageResolution).toBe("1K");
  expect(choice.imageQuality).toBe("low");
  expect(choice.imageAspectRatio).toBeNull();
});

test("reads an image aspect ratio", async () => {
  const choice = await getModel(
    fakeClient({
      data: {
        ...draft,
        asset_type: "image",
        quality_tier: "standard",
        request_api: "images",
        image_resolution: null,
        image_quality: null,
        image_aspect_ratio: "1:1",
      },
      error: null,
    }),
    "image",
    "standard",
  );
  expect(choice.imageAspectRatio).toBe("1:1");
  expect(choice.imageResolution).toBeNull();
  expect(choice.imageQuality).toBeNull();
  expect(choice.fallbackQualityTier).toBeNull();
});

test("reads a fallback tier and rejects a tier that points at itself", async () => {
  const choice = await getModel(
    fakeClient({
      data: {
        ...draft,
        asset_type: "image",
        quality_tier: "standard",
        fallback_quality_tier: "best",
      },
      error: null,
    }),
    "image",
    "standard",
  );
  expect(choice.fallbackQualityTier).toBe("best");

  await expect(
    getModel(
      fakeClient({
        data: { ...draft, asset_type: "image", quality_tier: "standard", fallback_quality_tier: "standard" },
        error: null,
      }),
      "image",
      "standard",
    ),
  ).rejects.toThrow(/own tier/);
  await expect(
    getModel(
      fakeClient({
        data: { ...draft, asset_type: "image", quality_tier: "standard", fallback_quality_tier: "ultra" },
        error: null,
      }),
      "image",
      "standard",
    ),
  ).rejects.toThrow(/fallback tier/);
});

test("keeps working when the fallback column is not in the database yet", async () => {
  const imageRow: Row = {
    ...draft,
    asset_type: "image",
    quality_tier: "standard",
    request_api: "images",
    image_aspect_ratio: "1:1",
  };
  let selects = 0;
  const supabase = {
    from(table: string) {
      if (table !== "model_configs") throw new Error(`unexpected table ${table}`);
      return {
        select(columns: string) {
          selects += 1;
          const missingFallback = columns.includes("fallback_quality_tier");
          const result = missingFallback
            ? { data: null, error: { message: "column model_configs.fallback_quality_tier does not exist", code: "42703" } }
            : { data: imageRow, error: null };
          const filter = {
            eq() {
              return filter;
            },
            maybeSingle() {
              return Promise.resolve(result);
            },
          };
          return filter;
        },
      };
    },
  } as unknown as SupabaseClient;

  const choice = await getModel(supabase, "image", "standard");
  expect(selects).toBe(2);
  expect(choice.requestApi).toBe("images");
  expect(choice.imageAspectRatio).toBe("1:1");
  expect(choice.fallbackQualityTier).toBeNull();
});

test("keeps Image API settings when only the aspect-ratio column is missing", async () => {
  const imageRow: Row = {
    ...draft,
    asset_type: "image",
    quality_tier: "draft",
    request_api: "images",
    image_resolution: "1K",
    image_quality: "low",
  };
  let selects = 0;
  const supabase = {
    from(table: string) {
      if (table !== "model_configs") throw new Error(`unexpected table ${table}`);
      return {
        select(columns: string) {
          selects += 1;
          const missingAspect = columns.includes("image_aspect_ratio");
          const result = missingAspect
            ? { data: null, error: { message: "column model_configs.image_aspect_ratio does not exist", code: "42703" } }
            : columns.includes("request_api")
              ? { data: imageRow, error: null }
              : { data: draft, error: null };
          const filter = {
            eq() {
              return filter;
            },
            maybeSingle() {
              return Promise.resolve(result);
            },
          };
          return filter;
        },
      };
    },
  } as unknown as SupabaseClient;

  const choice = await getModel(supabase, "image", "draft");
  expect(selects).toBe(2);
  expect(choice.requestApi).toBe("images");
  expect(choice.imageResolution).toBe("1K");
  expect(choice.imageQuality).toBe("low");
  expect(choice.imageAspectRatio).toBeNull();
});

test("uses chat completions when the call columns are not in the database yet", async () => {
  const results = [
    { data: null, error: { message: "column model_configs.request_api does not exist", code: "42703" } },
    { data: draft, error: null },
  ];
  let call = 0;
  const supabase = {
    from(table: string) {
      if (table !== "model_configs") throw new Error(`unexpected table ${table}`);
      return {
        select() {
          const result = results[call] ?? results[results.length - 1];
          call += 1;
          const filter = {
            eq() {
              return filter;
            },
            maybeSingle() {
              return Promise.resolve(result);
            },
          };
          return filter;
        },
      };
    },
  } as unknown as SupabaseClient;

  const choice = await getModel(supabase, "text", "draft");
  expect(call).toBe(2);
  expect(choice.requestApi).toBe("chat");
  expect(choice.modelId).toBe("example/named-model");
});

test("fails when the row is disabled, blank, or has a bad max cost", async () => {
  await expect(
    getModel(fakeClient({ data: { ...draft, enabled: false }, error: null }), "text", "draft"),
  ).rejects.toThrow(/did not match/);
  await expect(
    getModel(fakeClient({ data: { ...draft, model_id: "  " }, error: null }), "text", "draft"),
  ).rejects.toThrow(/model id/);
  await expect(
    getModel(fakeClient({ data: { ...draft, max_cost_usd: "-1" }, error: null }), "text", "draft"),
  ).rejects.toThrow(/max cost/);
  await expect(
    getModel(fakeClient({ data: { ...draft, max_output_tokens: 0 }, error: null }), "text", "draft"),
  ).rejects.toThrow(/output token/);
});
