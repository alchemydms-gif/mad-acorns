import type { SupabaseClient } from "@supabase/supabase-js";
import { moneyAmount, parseWorkspaceId, type WorkspaceCard } from "@/lib/workspace-choice";

export async function listMyWorkspaces(
  supabase: SupabaseClient,
): Promise<{ ok: true; workspaces: WorkspaceCard[] } | { ok: false }> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return { ok: true, workspaces: [] };

  const memberships = await supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", userData.user.id);
  if (memberships.error) return { ok: false };

  const ids = (memberships.data ?? []).flatMap((row) => {
    const id = parseWorkspaceId(String(row.workspace_id ?? ""));
    return id ? [id] : [];
  });
  if (ids.length === 0) return { ok: true, workspaces: [] };

  const rooms = await supabase
    .from("workspaces")
    .select("id, name, monthly_spend_cap_usd")
    .in("id", ids)
    .order("name");
  if (rooms.error || !rooms.data) return { ok: false };

  const spend = await supabase
    .from("workspace_monthly_spend")
    .select("workspace_id, spend_usd")
    .in("workspace_id", ids);
  if (spend.error) return { ok: false };

  const spentById = new Map<string, number>();
  for (const row of spend.data ?? []) {
    const id = parseWorkspaceId(String(row.workspace_id ?? ""));
    const amount = moneyAmount(row.spend_usd);
    if (id && amount !== null) spentById.set(id, amount);
  }

  const workspaces: WorkspaceCard[] = [];
  for (const room of rooms.data) {
    const id = parseWorkspaceId(String(room.id ?? ""));
    const capUsd = moneyAmount(room.monthly_spend_cap_usd);
    if (!id || capUsd === null || typeof room.name !== "string") return { ok: false };
    workspaces.push({
      id,
      name: room.name,
      spendUsd: spentById.get(id) ?? 0,
      capUsd,
    });
  }
  return { ok: true, workspaces };
}

/** Admin tab is Dave-only. A failed lookup hides it. */
export async function viewerIsAdmin(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.from("app_admins").select("user_id").limit(1);
  if (error || !data) return false;
  return data.length > 0;
}
