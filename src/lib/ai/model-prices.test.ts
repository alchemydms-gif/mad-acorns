import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

// Prices read from the public models listing on 2026-12-04.
// Prompt and completion amounts are USD per million tokens, stored here as
// micro-dollars (millionths of a dollar) per million tokens.
// Image rows also publish an image-output rate per million tokens. OpenRouter
// does not publish a flat per-image dollar amount. imageTokens is the count
// Google publishes for the size that row bounds, so the per-image price is
// imageOutputUsdPerMillion * imageTokens / 1_000_000 dollars.
const MICRO = 1_000_000;
const MARGIN_NUMERATOR = 5;
const MARGIN_DENOMINATOR = 4;

type Pick = {
  assetType: "text" | "image";
  qualityTier: "draft" | "standard" | "best";
  modelId: string;
  promptUsdPerMillionMicros: number;
  completionUsdPerMillionMicros: number;
  imageOutputUsdPerMillion: number;
  imageTokens: number;
  maxOutputTokens: number;
  coveredPromptChars: number;
};

const picks: Pick[] = [
  {
    assetType: "text",
    qualityTier: "draft",
    modelId: "anthropic/claude-haiku-5.5",
    promptUsdPerMillionMicros: 100_000,
    completionUsdPerMillionMicros: 500_000,
    imageOutputUsdPerMillion: 0,
    imageTokens: 0,
    maxOutputTokens: 1024,
    coveredPromptChars: 4000,
  },
  {
    assetType: "text",
    qualityTier: "standard",
    modelId: "anthropic/claude-sonnet-5.5",
    promptUsdPerMillionMicros: 2_000_000,
    completionUsdPerMillionMicros: 10_000_000,
    imageOutputUsdPerMillion: 0,
    imageTokens: 0,
    maxOutputTokens: 2048,
    coveredPromptChars: 8000,
  },
  {
    assetType: "text",
    qualityTier: "best",
    modelId: "anthropic/claude-opus-5.5",
    promptUsdPerMillionMicros: 4_000_000,
    completionUsdPerMillionMicros: 20_000_000,
    imageOutputUsdPerMillion: 0,
    imageTokens: 0,
    maxOutputTokens: 4096,
    coveredPromptChars: 16_000,
  },
  {
    assetType: "image",
    qualityTier: "draft",
    modelId: "google/gemini-3.1-flash-lite-image",
    promptUsdPerMillionMicros: 250_000,
    completionUsdPerMillionMicros: 1_500_000,
    imageOutputUsdPerMillion: 30,
    imageTokens: 1120,
    maxOutputTokens: 2048,
    coveredPromptChars: 4000,
  },
  {
    assetType: "image",
    qualityTier: "standard",
    modelId: "google/gemini-3.1-flash-lite-image",
    promptUsdPerMillionMicros: 250_000,
    completionUsdPerMillionMicros: 1_500_000,
    imageOutputUsdPerMillion: 30,
    imageTokens: 1120,
    maxOutputTokens: 2048,
    coveredPromptChars: 8000,
  },
  {
    assetType: "image",
    qualityTier: "best",
    modelId: "google/gemini-nano-banana-2.1",
    promptUsdPerMillionMicros: 1_500_000,
    completionUsdPerMillionMicros: 7_500_000,
    imageOutputUsdPerMillion: 30,
    imageTokens: 1120,
    maxOutputTokens: 2048,
    coveredPromptChars: 8000,
  },
];

// Same shape as reservationMicros in gateway.ts: prompt characters and the
// output cap are priced at the ceiling, and an image row adds one image.
function reservationMicros(
  promptPerMillionMicros: number,
  completionPerMillionMicros: number,
  imageMicros: number,
  promptChars: number,
  maxOutputTokens: number,
): number {
  const promptCost = Math.ceil((promptPerMillionMicros * promptChars) / MICRO);
  const completionCost = Math.ceil((completionPerMillionMicros * maxOutputTokens) / MICRO);
  return promptCost + completionCost + imageMicros;
}

function withMargin(micros: number): number {
  return Math.ceil((micros * MARGIN_NUMERATOR) / MARGIN_DENOMINATOR);
}

function imageMicros(pick: Pick): number {
  return pick.imageOutputUsdPerMillion * pick.imageTokens;
}

function ceiling(pick: Pick) {
  const prompt = withMargin(pick.promptUsdPerMillionMicros);
  const completion = withMargin(pick.completionUsdPerMillionMicros);
  const image = pick.assetType === "image" ? withMargin(imageMicros(pick)) : 0;
  const maxCost = reservationMicros(prompt, completion, image, pick.coveredPromptChars, pick.maxOutputTokens);
  return { prompt, completion, image, maxCost };
}

type SqlRow = {
  assetType: string;
  qualityTier: string;
  modelId: string;
  maxCostMicros: number;
  maxOutputTokens: number;
  promptMicros: number;
  completionMicros: number;
  imageMicros: number;
  note: string;
};

function dollarsToMicros(text: string): number {
  const [whole, fraction = ""] = text.split(".");
  const padded = `${fraction}000000`.slice(0, 6);
  return Number(whole) * MICRO + Number(padded);
}

function migrationSql(): string {
  return readFileSync(
    join(import.meta.dirname, "../../../supabase/migrations/20261204170000_named_model_prices.sql"),
    "utf8",
  );
}

function rowsFrom(sql: string): SqlRow[] {
  const valuesAt = sql.indexOf("values");
  const endAt = sql.indexOf(") as prices");
  const block = sql.slice(valuesAt, endAt);
  const tuple =
    /\(\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*([0-9.]+),\s*(\d+),\s*([0-9.]+),\s*([0-9.]+),\s*([0-9.]+),\s*'([^']*)'\s*\)/g;
  return [...block.matchAll(tuple)].map((match) => ({
    assetType: match[1] ?? "",
    qualityTier: match[2] ?? "",
    modelId: match[3] ?? "",
    maxCostMicros: dollarsToMicros(match[4] ?? ""),
    maxOutputTokens: Number(match[5]),
    promptMicros: dollarsToMicros(match[6] ?? ""),
    completionMicros: dollarsToMicros(match[7] ?? ""),
    imageMicros: dollarsToMicros(match[8] ?? ""),
    note: match[9] ?? "",
  }));
}

function isRouter(modelId: string): boolean {
  const id = modelId.toLowerCase();
  if (id.startsWith("~") || id.startsWith("openrouter/")) return true;
  if (id.includes("router") || id.includes("pareto")) return true;
  return /(?:^|[/-])auto(?:$|[/-])/.test(id);
}

test("named text and image rows use listed prices plus a 25 percent ceiling", () => {
  const rows = rowsFrom(migrationSql());
  expect(rows).toHaveLength(picks.length);

  for (const pick of picks) {
    const row = rows.find((item) => item.assetType === pick.assetType && item.qualityTier === pick.qualityTier);
    const expected = ceiling(pick);
    expect(row?.modelId).toBe(pick.modelId);
    expect(isRouter(pick.modelId)).toBe(false);
    expect(row?.maxOutputTokens).toBe(pick.maxOutputTokens);
    expect(row?.promptMicros).toBe(expected.prompt);
    expect(row?.completionMicros).toBe(expected.completion);
    expect(row?.imageMicros).toBe(expected.image);
    expect(row?.maxCostMicros).toBe(expected.maxCost);
    expect(row?.promptMicros).toBeGreaterThanOrEqual(pick.promptUsdPerMillionMicros);
    expect(row?.completionMicros).toBeGreaterThanOrEqual(pick.completionUsdPerMillionMicros);
    expect(row?.note.startsWith("Placeholder.")).toBe(false);
    expect(row?.note.includes("2026-12-04") || row?.note.includes("Prices match the draft row")).toBe(true);
    expect(row?.note.length).toBeGreaterThan(0);
    expect(row?.note.length).toBeLessThanOrEqual(280);
    expect(row?.note).toBe(row?.note.trim());
  }
});

test("no enabled row in the migrations is a router, and video and audio stay unpriced", () => {
  const root = join(import.meta.dirname, "../../../supabase/migrations");
  const original = readFileSync(join(root, "20261203013000_model_configs.sql"), "utf8");
  const ceilings = readFileSync(join(root, "20261203180000_model_cost_ceiling.sql"), "utf8");
  const named = migrationSql();
  const imageApi = readFileSync(join(root, "20261204200000_image_api_tiers.sql"), "utf8");
  const standardBest = readFileSync(join(root, "20261204220000_image_standard_best_models.sql"), "utf8");
  const fluxId = /model_id = '([^']+)'/.exec(imageApi)?.[1] ?? "";
  expect(fluxId).toBe("black-forest-labs/flux-3-1-image");
  const seeded = [
    ...original.matchAll(
      /\('([^']+)', '([^']+)', '([^']+)', ([0-9.]+), true, 'Placeholder\./g,
    ),
  ].map((match) => ({
    assetType: match[1] ?? "",
    qualityTier: match[2] ?? "",
    modelId: match[3] ?? "",
  }));
  expect(seeded).toHaveLength(12);

  const updated = rowsFrom(named);
  const replaced = new Map(updated.map((row) => [`${row.assetType}/${row.qualityTier}`, row]));
  const finalIds = seeded.map((row) => {
    if (row.assetType === "image" && row.qualityTier === "draft") return fluxId;
    if (row.assetType === "image" && row.qualityTier === "standard") return "microsoft/mai-image-2.7";
    if (row.assetType === "image" && row.qualityTier === "best") return "openai/gpt-image-2.6-sunburst";
    return replaced.get(`${row.assetType}/${row.qualityTier}`)?.modelId ?? row.modelId;
  });
  expect(finalIds.filter(isRouter)).toEqual([]);
  expect(finalIds).not.toContain("openrouter/auto");
  expect(updated.every((row) => row.assetType === "text" || row.assetType === "image")).toBe(true);
  for (const assetType of ["video", "audio"]) {
    for (const tier of ["draft", "standard", "best"]) {
      const line = ceilings
        .split("\n")
        .find((item) => item.includes(`'${assetType}'`) && item.includes(`'${tier}'`));
      expect(line).toMatch(/, 0, 0, 0\)/);
    }
  }

  expect(named).not.toMatch(/delete\s+from\s+public\.(model_configs|generations)/i);
  expect(named).not.toMatch(/update\s+public\.generations/i);
  expect(imageApi).not.toMatch(/delete\s+from\s+public\.(model_configs|generations)/i);
  expect(imageApi).not.toMatch(/update\s+public\.generations/i);
  expect(standardBest).not.toMatch(/delete\s+from\s+public\.(model_configs|generations)/i);
  expect(standardBest).not.toMatch(/update\s+public\.generations/i);
  expect(executableSql(standardBest)).toContain("microsoft/mai-image-2.7");
  expect(executableSql(standardBest)).toContain("openai/gpt-image-2.6-sunburst");
  expect(executableSql(standardBest)).not.toContain("google/gemini");
  expect(executableSql(standardBest)).not.toContain("nano-banana");
});

test("image draft uses the published FLUX 3.1 per-image price plus 25 percent", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../../supabase/migrations/20261204200000_image_api_tiers.sql"),
    "utf8",
  );
  const publishedMicros = 7_500;
  const ceilingMicros = Math.ceil((publishedMicros * 5) / 4);
  expect(ceilingMicros).toBe(9_375);

  const update = sql.slice(sql.indexOf("update public.model_configs"), sql.indexOf("get diagnostics"));
  expect(update).toContain("asset_type = 'image'");
  expect(update).toContain("quality_tier = 'draft'");
  expect(update).not.toContain("'standard'");
  expect(update).not.toContain("'best'");
  expect(update).not.toContain("'text'");
  expect(update).toContain("'black-forest-labs/flux-3-1-image'");
  expect(update).toContain("'images'");
  expect(update).toContain("'1K'");
  expect(update).toContain("'low'");
  expect(update).not.toContain("'max'");

  const note = /note = '([^']*)'/.exec(update)?.[1] ?? "";
  expect(note).toContain("2026-12-04");
  expect(note).toContain("$0.0075");
  expect(note.length).toBeGreaterThan(0);
  expect(note.length).toBeLessThanOrEqual(280);
  expect(note).toBe(note.trim());

  for (const column of ["max_cost_usd", "max_image_usd"]) {
    const amount = new RegExp(`${column} = ([0-9.]+)`).exec(update)?.[1] ?? "";
    expect(dollarsToMicros(amount)).toBe(ceilingMicros);
  }
  expect(dollarsToMicros(/max_prompt_usd_per_million = ([0-9.]+)/.exec(update)?.[1] ?? "")).toBe(0);
  expect(dollarsToMicros(/max_completion_usd_per_million = ([0-9.]+)/.exec(update)?.[1] ?? "")).toBe(0);
  expect(sql).toContain("add column if not exists request_api");
  expect(sql).not.toMatch(/delete\s+from/i);
});

function executableSql(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
}

test("image standard and best use temporary ceilings and keep a commented Gemini restore", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../../supabase/migrations/20261204220000_image_standard_best_models.sql"),
    "utf8",
  );
  const live = executableSql(sql);
  expect(live).toContain("add column if not exists image_aspect_ratio");
  expect(live).toContain("'1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', 'auto'");
  expect(live).toContain("'microsoft/mai-image-2.7'");
  expect(live).toContain("'openai/gpt-image-2.6-sunburst'");
  expect(live).toContain("request_api = 'images'");
  expect(live).toContain("image_resolution = null");
  expect(live).toContain("'1:1'");
  expect(live).toContain("'high'");
  expect(live).not.toContain("'xhigh'");
  expect(live).not.toContain("'max'");
  expect(live).not.toContain("google/gemini");
  expect(live).not.toContain("nano-banana");
  expect(live).not.toMatch(/delete\s+from/i);

  for (const amount of ["0.100000", "0.300000"]) {
    expect(live).toContain(amount);
  }
  const notes = [...live.matchAll(/'((?:MAI-Image|GPT Image)[^']*)'/g)].map((match) => match[1] ?? "");
  expect(notes).toHaveLength(2);
  for (const note of notes) {
    expect(note.length).toBeGreaterThan(0);
    expect(note.length).toBeLessThanOrEqual(280);
    expect(note).toBe(note.trim());
  }

  const commented = sql
    .split("\n")
    .filter((line) => line.trim().startsWith("--"))
    .join("\n");
  expect(commented).toContain("google/gemini-3.1-flash-lite-image");
  expect(commented).toContain("google/gemini-nano-banana-2.1");
  expect(commented).toContain("0.048340");
  expect(commented).toContain("0.076200");
  expect(commented).toContain("0.042000");
  expect(commented).toContain("0.312500");
  expect(commented).toContain("1.875000");
  expect(commented).toContain("9.375000");
  expect(commented).toContain("2048");
  const restore = /\/\*([\s\S]*?)\*\//.exec(sql)?.[1]?.trim() ?? "";
  expect(restore.startsWith("update public.model_configs as config")).toBe(true);
  expect(restore).toContain("request_api = 'chat'");
  expect(restore).toContain("image_resolution = null");
  expect(restore).toContain("image_quality = null");
  expect(restore).toContain("image_aspect_ratio = null");
  expect(restore.endsWith(";")).toBe(true);
});

test("image standard and best use Dave's final ceilings and leave every other row alone", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../../supabase/migrations/20261204233000_image_final_ceilings.sql"),
    "utf8",
  );
  const live = executableSql(sql);
  const set = live.slice(live.indexOf("set"), live.indexOf("from ("));
  expect(set).toContain("max_cost_usd = prices.max_cost_usd");
  expect(set).toContain("max_image_usd = prices.max_image_usd");
  expect(set).toContain("note = prices.note");
  expect(set).not.toContain("model_id");
  expect(set).not.toContain("request_api");
  expect(set).not.toContain("image_resolution");
  expect(set).not.toContain("image_quality");
  expect(set).not.toContain("image_aspect_ratio");
  expect(live).toContain("0.070000");
  expect(live).toContain("0.150000");
  expect(live).toContain("$0.0349");
  expect(live).toContain("$0.0412");
  expect(live).toContain("microsoft/mai-image-2.7");
  expect(live).toContain("openai/gpt-image-2.6-sunburst");
  expect(live).not.toMatch(/delete\s+from/i);
  const notes = [...live.matchAll(/'([^']*2026-12-04[^']*)'/g)].map((match) => match[1] ?? "");
  expect(notes).toHaveLength(2);
  for (const note of notes) {
    expect(note.length).toBeLessThanOrEqual(280);
    expect(note.toLowerCase()).toContain("dave");
  }
});

test("image moderation fallbacks are data, idempotent, and leave prices alone", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "../../../supabase/migrations/20261205010000_image_moderation_fallback.sql"),
    "utf8",
  );
  const live = executableSql(sql);
  expect(live).toContain("add column if not exists fallback_quality_tier");
  expect(live).toContain("add column if not exists fallback_from_model_id");
  expect(live).toContain("add column if not exists refused boolean not null default false");
  expect(live).toContain("if not exists");
  expect(live).not.toMatch(/delete\s+from/i);
  expect(live).not.toMatch(/update\s+public\.generations/i);
  const assignments = live.split("\n").filter((line) => /^\s*set\s+/i.test(line));
  expect(assignments.length).toBeGreaterThan(0);
  for (const line of assignments) {
    expect(line).toMatch(/fallback_quality_tier/);
    expect(line).not.toMatch(/max_cost_usd|max_image_usd|model_id|note|request_api/);
  }

  const standard = live.slice(live.indexOf("set fallback_quality_tier = 'best'"), live.indexOf("set fallback_quality_tier = 'standard'"));
  expect(standard).toContain("quality_tier = 'standard'");
  expect(standard).toContain("microsoft/mai-image-2.7");
  const best = live.slice(live.indexOf("set fallback_quality_tier = 'standard'"), live.indexOf("set fallback_quality_tier = null"));
  expect(best).toContain("quality_tier = 'best'");
  expect(best).toContain("openai/gpt-image-2.6-sunburst");
  const draft = live.slice(live.indexOf("set fallback_quality_tier = null"));
  expect(draft).toContain("quality_tier = 'draft'");
  expect(draft).toContain("black-forest-labs/flux-3-1-image");
  expect(live).toContain("fallback_quality_tier <> quality_tier");
});
