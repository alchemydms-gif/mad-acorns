// Which image row Make the post uses. Best is the default.
// An app admin can switch it to standard from the Admin page.
// Everyone signed in can read the tier, because the brief's cost line needs it.
// Only an app admin can change it. The table's update policy checks that too.

import type { SupabaseClient } from "@supabase/supabase-js";

export const PICTURE_TIERS = ["best", "standard"] as const;
export type PictureTier = (typeof PICTURE_TIERS)[number];
export const DEFAULT_PICTURE_TIER: PictureTier = "best";
export const PICTURE_TIER_KEY = "make_post_image_tier";
export const PICTURE_TIER_LABEL = "Make the post picture tier";
export const PICTURE_TIER_HINT = "Best is the default. Standard uses the everyday image row. This applies to every workspace.";
export const PICTURE_TIER_UNAVAILABLE = "The picture tier isn't available yet. The latest database update still needs to be run.";
export const PICTURE_TIER_DENIED = "Not allowed.";
export const PICTURE_TIER_CHOICE = "Pick Best or Standard.";

export function parsePictureTier(value: unknown): PictureTier | null {
  return value === "best" || value === "standard" ? value : null;
}

function missingTable(error: { message?: string; code?: string } | null): boolean {
  const message = error?.message ?? "";
  return error?.code === "42P01" || error?.code === "PGRST205" || /app_settings/i.test(message);
}

export async function readPictureTier(supabase: SupabaseClient): Promise<PictureTier> {
  const read = await supabase.from("app_settings").select("value").eq("key", PICTURE_TIER_KEY).maybeSingle();
  if (read.error || !read.data) return DEFAULT_PICTURE_TIER;
  return parsePictureTier(read.data.value) ?? DEFAULT_PICTURE_TIER;
}

export async function pictureTierAvailable(supabase: SupabaseClient): Promise<boolean> {
  const read = await supabase.from("app_settings").select("value").eq("key", PICTURE_TIER_KEY).maybeSingle();
  if (read.error) return !missingTable(read.error);
  return Boolean(read.data);
}

export async function savePictureTier(input: {
  isAdmin: boolean;
  supabase: SupabaseClient;
  tier: string;
}): Promise<{ error?: string }> {
  if (!input.isAdmin) return { error: PICTURE_TIER_DENIED };
  const tier = parsePictureTier(input.tier);
  if (!tier) return { error: PICTURE_TIER_CHOICE };
  const updated = await input.supabase
    .from("app_settings")
    .update({ value: tier })
    .eq("key", PICTURE_TIER_KEY)
    .select("value");
  if (updated.error) return { error: missingTable(updated.error) ? PICTURE_TIER_UNAVAILABLE : PICTURE_TIER_DENIED };
  if (!Array.isArray(updated.data) || updated.data.length !== 1) return { error: PICTURE_TIER_UNAVAILABLE };
  return {};
}
