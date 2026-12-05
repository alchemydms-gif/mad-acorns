import { connection } from "next/server";
import { generate } from "@/lib/ai/gateway";
import { tryGenerationResponse, type MemberCheck } from "@/lib/ai/try-generation";
import { createClient } from "@/lib/supabase/server";
import { viewerIsAdmin } from "@/lib/workspaces";

export async function POST(request: Request) {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const userId = data.user?.id ?? null;
  // Only an app admin can use this route. Refusal happens before any model call.
  return tryGenerationResponse(request, {
    userId,
    isAdmin: userId ? await viewerIsAdmin(supabase) : false,
    memberOf: (workspaceId) => membership(supabase, workspaceId, userId),
    generate,
  });
}

async function membership(
  supabase: Awaited<ReturnType<typeof createClient>>,
  workspaceId: string,
  userId: string | null,
): Promise<MemberCheck> {
  if (!userId) return "no";
  const member = await supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();
  if (member.error) return "error";
  return member.data ? "yes" : "no";
}
