"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HandleDataError, updateHandle, getHandle } from "@/lib/handles";
import {
  LogoDataError,
  parseLogoCorner,
  parseLogoMargin,
  parseLogoName,
  parseLogoSize,
} from "@/lib/logo-copy";
import {
  assertLogoInWorkspace,
  createWorkspaceLogo,
  deleteLogoVariant,
  deleteWorkspaceLogo,
  renameWorkspaceLogo,
  saveLogoFile,
} from "@/lib/logos";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId } from "@/lib/workspace-choice";
import { listMyWorkspaces } from "@/lib/workspaces";

export type LogoActionState = { error?: string; saved?: boolean };

function message(error: unknown): string {
  if (error instanceof LogoDataError || error instanceof HandleDataError) return error.message;
  return "Couldn't save that. Try again.";
}

async function memberClient(workspaceId: string): Promise<
  { supabase: SupabaseClient; workspaceId: string } | { supabase: SupabaseClient; workspaceId: null }
> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  const id = parseWorkspaceId(workspaceId);
  const loaded = await listMyWorkspaces(supabase);
  if (!id || !loaded.ok || !loaded.workspaces.some((workspace) => workspace.id === id)) {
    return { supabase, workspaceId: null };
  }
  return { supabase, workspaceId: id };
}

function refresh() {
  revalidatePath("/handles");
}

async function fileBytes(formData: FormData): Promise<Uint8Array | LogoActionState> {
  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "Choose a logo file first." };
  return new Uint8Array(await file.arrayBuffer());
}

export async function addLogoAction(formData: FormData): Promise<LogoActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace." };
  const bytes = await fileBytes(formData);
  if (!(bytes instanceof Uint8Array)) return bytes;
  try {
    await createWorkspaceLogo(access.supabase, {
      workspaceId: access.workspaceId,
      name: String(formData.get("name") ?? ""),
      bytes,
    });
  } catch (error) {
    return { error: message(error) };
  }
  refresh();
  return { saved: true };
}

export async function renameLogoAction(formData: FormData): Promise<LogoActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace." };
  try {
    parseLogoName(String(formData.get("name") ?? ""));
    await renameWorkspaceLogo(access.supabase, String(formData.get("logoId") ?? ""), String(formData.get("name") ?? ""));
  } catch (error) {
    return { error: message(error) };
  }
  refresh();
  return { saved: true };
}

export async function replaceLogoFileAction(formData: FormData): Promise<LogoActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace." };
  const bytes = await fileBytes(formData);
  if (!(bytes instanceof Uint8Array)) return bytes;
  try {
    await saveLogoFile(access.supabase, {
      logoId: String(formData.get("logoId") ?? ""),
      role: String(formData.get("role") ?? ""),
      bytes,
    });
  } catch (error) {
    return { error: message(error) };
  }
  refresh();
  return { saved: true };
}

export async function removeLogoVariantAction(formData: FormData): Promise<LogoActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace." };
  try {
    await deleteLogoVariant(
      access.supabase,
      String(formData.get("logoId") ?? ""),
      String(formData.get("role") ?? ""),
    );
  } catch (error) {
    return { error: message(error) };
  }
  refresh();
  return { saved: true };
}

export async function removeLogoAction(formData: FormData): Promise<LogoActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace." };
  try {
    await deleteWorkspaceLogo(access.supabase, String(formData.get("logoId") ?? ""));
  } catch (error) {
    return { error: message(error) };
  }
  refresh();
  return { saved: true };
}

export async function saveHandleLogoAction(
  _previous: LogoActionState,
  formData: FormData,
): Promise<LogoActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace." };
  const handleId = String(formData.get("handleId") ?? "");
  try {
    const existing = await getHandle(access.supabase, handleId);
    if (!existing || existing.workspaceId !== access.workspaceId) return { error: "No handle with that id." };
    const picked = String(formData.get("logoId") ?? "").trim();
    const logoId = await assertLogoInWorkspace(access.supabase, access.workspaceId, picked || null);
    await updateHandle(access.supabase, existing.id, {
      defaultLogoId: logoId,
      logoCorner: parseLogoCorner(String(formData.get("corner") ?? "")),
      logoSizePercent: parseLogoSize(Number(String(formData.get("size") ?? ""))),
      logoMarginPercent: parseLogoMargin(Number(String(formData.get("margin") ?? ""))),
    });
  } catch (error) {
    return { error: message(error) };
  }
  refresh();
  return { saved: true };
}
