import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import { ceilingHeading } from "@/lib/brief-edit";
import { loadPostEstimate } from "@/lib/brief-shape";
import {
  PICTURE_TIER_DENIED,
  PICTURE_TIER_UNAVAILABLE,
  readPictureTier,
  savePictureTier,
} from "@/lib/picture-tier";

type Row = {
  asset_type: string;
  quality_tier: string;
  model_id: string;
  max_cost_usd: string;
  max_output_tokens: number;
  max_prompt_usd_per_million: string;
  max_completion_usd_per_million: string;
  max_image_usd: string;
  enabled: boolean;
  request_api: string;
};

function model(asset: string, tier: string, cost: string): Row {
  return {
    asset_type: asset,
    quality_tier: tier,
    model_id: `${asset}/${tier}`,
    max_cost_usd: cost,
    max_output_tokens: asset === "text" ? 4096 : 1,
    max_prompt_usd_per_million: asset === "text" ? "5" : "0",
    max_completion_usd_per_million: asset === "text" ? "25" : "0",
    max_image_usd: asset === "text" ? "0" : cost,
    enabled: true,
    request_api: asset === "text" ? "chat" : "images",
  };
}

const catalog = [
  model("text", "best", "0.182400"),
  model("image", "best", "0.150000"),
  model("image", "standard", "0.070000"),
];

function client(tier: string | null, updates: string[] = []): SupabaseClient {
  return {
    from(table: string) {
      if (table === "app_settings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: tier ? { value: tier } : null, error: null }),
            }),
          }),
          update(row: { value: string }) {
            updates.push(row.value);
            return {
              eq: () => ({
                select: async () => ({ data: tier ? [{ value: row.value }] : [], error: null }),
              }),
            };
          },
        };
      }
      if (table === "model_configs") {
        const filters: Record<string, string> = {};
        const query = {
          eq(column: string, value: string) {
            filters[column] = value;
            return query;
          },
          maybeSingle: async () => ({
            data: catalog.find((row) => row.asset_type === filters.asset_type && row.quality_tier === filters.quality_tier) ?? null,
            error: null,
          }),
        };
        return { select: () => query };
      }
      throw new Error(`unexpected table ${table}`);
    },
  } as unknown as SupabaseClient;
}

test("the picture tier defaults to best, and only an admin can store a choice", async () => {
  expect(await readPictureTier(client(null))).toBe("best");
  expect(await readPictureTier(client("standard"))).toBe("standard");
  expect(await readPictureTier(client("draft"))).toBe("best");

  const writes: string[] = [];
  const denied = await savePictureTier({ isAdmin: false, supabase: client("best", writes), tier: "standard" });
  expect(denied.error).toBe(PICTURE_TIER_DENIED);
  expect(writes).toEqual([]);

  const saved = await savePictureTier({ isAdmin: true, supabase: client("best", writes), tier: "standard" });
  expect(saved.error).toBeUndefined();
  expect(writes).toEqual(["standard"]);

  const missing = await savePictureTier({ isAdmin: true, supabase: client(null, writes), tier: "best" });
  expect(missing.error).toBe(PICTURE_TIER_UNAVAILABLE);

  const sql = readFileSync(
    join(import.meta.dirname, "../../supabase/migrations/20261206020000_make_post_image_tier.sql"),
    "utf8",
  );
  expect(sql).toContain("private.is_app_admin()");
  expect(sql).toContain("on conflict (key) do nothing");
  expect(sql.toLowerCase()).not.toMatch(/delete\s+from/);
  const actions = readFileSync(join(import.meta.dirname, "../app/admin/actions.ts"), "utf8");
  expect(actions).toContain("viewerIsAdmin");
});

test("the brief's maximum uses the selected picture ceiling", async () => {
  const best = await loadPostEstimate(client("best"), 1, 1);
  const standard = await loadPostEstimate(client("standard"), 1, 1);
  const two = await loadPostEstimate(client("standard"), 1, 2);
  if (!best || !standard || !two) throw new Error("estimate missing");
  expect(ceilingHeading(best)).toBe("Up to $0.33 per version");
  expect(ceilingHeading(standard)).toBe("Up to $0.25 per version");
  expect(ceilingHeading(two)).toBe("Up to $0.43 per version");
  expect(best.perVersionUsd).toBeCloseTo(0.3324, 6);
  expect(standard.perVersionUsd).toBeCloseTo(0.2524, 6);
});
