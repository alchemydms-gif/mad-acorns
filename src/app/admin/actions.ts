"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { savePictureTier } from "@/lib/picture-tier";
import { createClient } from "@/lib/supabase/server";
import { viewerIsAdmin } from "@/lib/workspaces";

export async function setPictureTierAction(tier: string): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  const result = await savePictureTier({
    isAdmin: await viewerIsAdmin(supabase),
    supabase,
    tier,
  });
  if (!result.error) {
    revalidatePath("/admin");
    revalidatePath("/shape");
  }
  return result;
}
