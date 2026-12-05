"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  parseWorkspaceId,
  WORKSPACE_COOKIE,
  workspaceCookieOptions,
} from "@/lib/workspace-choice";
import { listMyWorkspaces } from "@/lib/workspaces";

export async function selectWorkspace(formData: FormData) {
  const id = parseWorkspaceId(String(formData.get("workspaceId") ?? ""));
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const loaded = await listMyWorkspaces(supabase);
  const mine = id && loaded.ok ? loaded.workspaces.some((workspace) => workspace.id === id) : false;
  if (!mine || !id) redirect("/workspaces");

  const jar = await cookies();
  jar.set(WORKSPACE_COOKIE, id, workspaceCookieOptions(process.env.NODE_ENV));
  redirect("/");
}
