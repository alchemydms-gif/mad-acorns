// Admin lists spend whose sign-in account is gone.
// The dollar amount is the same row the monthly total already counts.

import type { SupabaseClient } from "@supabase/supabase-js";
import { memberLabel, REMOVED_MEMBER } from "@/lib/member-label";
import { formatUsd, moneyAmount, parseWorkspaceId } from "@/lib/workspace-choice";

export type RemovedMemberSpendRow = {
  id: string;
  modelId: string;
  costLabel: string;
  memberLabel: string;
};

export function removedMemberSpendRows(
  rows: readonly { id?: unknown; model_id?: unknown; cost_usd?: unknown; user_id?: unknown }[],
): RemovedMemberSpendRow[] {
  const lines: RemovedMemberSpendRow[] = [];
  for (const row of rows) {
    if (typeof row.id !== "string" || row.user_id !== null) continue;
    const amount = moneyAmount(row.cost_usd);
    if (amount === null) continue;
    lines.push({
      id: row.id,
      modelId: typeof row.model_id === "string" ? row.model_id : "",
      costLabel: formatUsd(amount),
      memberLabel: memberLabel(null),
    });
  }
  return lines;
}

export async function loadRemovedMemberSpend(
  supabase: SupabaseClient,
  workspaceId: string,
): Promise<RemovedMemberSpendRow[]> {
  if (!parseWorkspaceId(workspaceId)) return [];
  const listed = await supabase
    .from("generations")
    .select("id, model_id, cost_usd, user_id")
    .eq("workspace_id", workspaceId)
    .is("user_id", null)
    .order("created_at", { ascending: false });
  if (listed.error || !Array.isArray(listed.data)) return [];
  return removedMemberSpendRows(listed.data);
}

export const REMOVED_MEMBER_SPEND_HEADING = "Spend from people who were removed";

export function removedMemberSpendLine(row: RemovedMemberSpendRow): string {
  return [row.memberLabel || REMOVED_MEMBER, row.modelId, row.costLabel].filter(Boolean).join(" · ");
}
