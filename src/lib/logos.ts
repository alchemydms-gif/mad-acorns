// The workspace logo library.
// Files live in a private bucket. Postgres keeps the name, the path, and the size.
// Callers pass a Supabase client. SVG bytes are converted before anything is stored.

import type { SupabaseClient } from "@supabase/supabase-js";
import { prepareLogoPng } from "@/lib/logo-file";
import {
  DUPLICATE_LOGO_MESSAGE,
  LogoDataError,
  LOGO_WORKSPACE_MESSAGE,
  type LogoRole,
  parseLogoName,
  isLogoRole,
} from "@/lib/logo-copy";
import { parseWorkspaceId } from "@/lib/workspace-choice";

export const LOGO_BUCKET = "workspace-logos";
export const LOGO_URL_SECONDS = 15 * 60;

export type LogoFile = {
  id: string;
  workspaceId: string;
  logoId: string;
  role: LogoRole;
  path: string;
  sizeBytes: number;
  width: number;
  height: number;
};

export type WorkspaceLogo = {
  id: string;
  workspaceId: string;
  name: string;
  main: LogoFile | null;
  light: LogoFile | null;
  dark: LogoFile | null;
};

const logoColumns = "id, workspace_id, name, created_at, updated_at";
const fileColumns = "id, workspace_id, logo_id, role, path, size_bytes, width_px, height_px";

type LogoRow = { id?: unknown; workspace_id?: unknown; name?: unknown };
type FileRow = {
  id?: unknown;
  workspace_id?: unknown;
  logo_id?: unknown;
  role?: unknown;
  path?: unknown;
  size_bytes?: unknown;
  width_px?: unknown;
  height_px?: unknown;
};

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function uuidOf(value: string, message: string): string {
  const id = parseWorkspaceId(value);
  if (!id) throw new LogoDataError(message);
  return id;
}

function whole(value: unknown): number | null {
  const numeric = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof numeric !== "number" || !Number.isInteger(numeric) || numeric < 1) return null;
  return numeric;
}

function logoFromRow(value: unknown): { id: string; workspaceId: string; name: string } {
  if (!value || typeof value !== "object") throw new LogoDataError("Logo row was incomplete.");
  const row = value as LogoRow;
  const id = text(row.id);
  const workspaceId = text(row.workspace_id);
  const name = text(row.name);
  const parsedId = id ? parseWorkspaceId(id) : null;
  const parsedWorkspace = workspaceId ? parseWorkspaceId(workspaceId) : null;
  if (!parsedId || !parsedWorkspace || name === null) throw new LogoDataError("Logo row was incomplete.");
  return { id: parsedId, workspaceId: parsedWorkspace, name: parseLogoName(name) };
}

function fileFromRow(value: unknown): LogoFile {
  if (!value || typeof value !== "object") throw new LogoDataError("Logo file row was incomplete.");
  const row = value as FileRow;
  const id = text(row.id);
  const workspaceId = text(row.workspace_id);
  const logoId = text(row.logo_id);
  const role = text(row.role);
  const path = text(row.path);
  const sizeBytes = whole(row.size_bytes);
  const width = whole(row.width_px);
  const height = whole(row.height_px);
  const parsedId = id ? parseWorkspaceId(id) : null;
  const parsedWorkspace = workspaceId ? parseWorkspaceId(workspaceId) : null;
  const parsedLogo = logoId ? parseWorkspaceId(logoId) : null;
  if (!parsedId || !parsedWorkspace || !parsedLogo || !role || !isLogoRole(role) || !path || sizeBytes === null || width === null || height === null) {
    throw new LogoDataError("Logo file row was incomplete.");
  }
  return {
    id: parsedId,
    workspaceId: parsedWorkspace,
    logoId: parsedLogo,
    role,
    path,
    sizeBytes,
    width,
    height,
  };
}

function groupLogos(
  logos: { id: string; workspaceId: string; name: string }[],
  files: LogoFile[],
): WorkspaceLogo[] {
  return logos.map((logo) => {
    const mine = files.filter((file) => file.logoId === logo.id && file.workspaceId === logo.workspaceId);
    return {
      ...logo,
      main: mine.find((file) => file.role === "main") ?? null,
      light: mine.find((file) => file.role === "light") ?? null,
      dark: mine.find((file) => file.role === "dark") ?? null,
    };
  });
}

function saveError(error: { message: string; code?: string } | null, fallback: string): void {
  if (!error) return;
  if (error.code === "23505") throw new LogoDataError(DUPLICATE_LOGO_MESSAGE);
  throw new LogoDataError(`${fallback}: ${error.message}`);
}

function logoPath(workspaceId: string, logoId: string, role: LogoRole): string {
  return `${workspaceId}/${logoId}/${role}.png`;
}

async function readLogo(supabase: SupabaseClient, logoId: string) {
  const id = uuidOf(logoId, "No logo with that id.");
  const { data, error } = await supabase.from("workspace_logos").select(logoColumns).eq("id", id).maybeSingle();
  if (error) throw new LogoDataError(`Logo lookup failed: ${error.message}`);
  if (!data) throw new LogoDataError("No logo with that id.");
  return logoFromRow(data);
}

async function readFiles(supabase: SupabaseClient, logoId: string): Promise<LogoFile[]> {
  const { data, error } = await supabase.from("workspace_logo_files").select(fileColumns).eq("logo_id", logoId);
  if (error) throw new LogoDataError(`Logo lookup failed: ${error.message}`);
  if (!Array.isArray(data)) throw new LogoDataError("Logo lookup failed.");
  return data.map(fileFromRow);
}

export async function listWorkspaceLogos(supabase: SupabaseClient, workspaceId: string): Promise<WorkspaceLogo[]> {
  const id = uuidOf(workspaceId, "Unknown workspace.");
  const logos = await supabase
    .from("workspace_logos")
    .select(logoColumns)
    .eq("workspace_id", id)
    .order("created_at", { ascending: true })
    .order("name", { ascending: true });
  if (logos.error) throw new LogoDataError(`Logo lookup failed: ${logos.error.message}`);
  if (!Array.isArray(logos.data)) throw new LogoDataError("Logo lookup failed.");
  const files = await supabase.from("workspace_logo_files").select(fileColumns).eq("workspace_id", id);
  if (files.error) throw new LogoDataError(`Logo lookup failed: ${files.error.message}`);
  if (!Array.isArray(files.data)) throw new LogoDataError("Logo lookup failed.");
  return groupLogos(logos.data.map(logoFromRow), files.data.map(fileFromRow));
}

export async function createWorkspaceLogo(
  supabase: SupabaseClient,
  input: { workspaceId: string; name: string; bytes: Uint8Array },
): Promise<WorkspaceLogo> {
  const workspaceId = uuidOf(input.workspaceId, "Unknown workspace.");
  const name = parseLogoName(input.name);
  const prepared = await prepareLogoPng(input.bytes);
  const inserted = await supabase
    .from("workspace_logos")
    .insert({ workspace_id: workspaceId, name })
    .select(logoColumns)
    .single();
  saveError(inserted.error, "Logo save failed");
  if (!inserted.data) throw new LogoDataError("Logo save failed.");
  const logo = logoFromRow(inserted.data);
  const path = logoPath(logo.workspaceId, logo.id, "main");
  const uploaded = await supabase.storage.from(LOGO_BUCKET).upload(path, prepared.bytes, {
    contentType: "image/png",
    upsert: false,
  });
  if (uploaded.error) {
    await supabase.from("workspace_logos").delete().eq("id", logo.id);
    throw new LogoDataError(`Logo save failed: ${uploaded.error.message}`);
  }
  const file = await supabase
    .from("workspace_logo_files")
    .insert({
      workspace_id: logo.workspaceId,
      logo_id: logo.id,
      role: "main",
      path,
      size_bytes: prepared.bytes.byteLength,
      width_px: prepared.width,
      height_px: prepared.height,
    })
    .select(fileColumns)
    .single();
  if (file.error || !file.data) {
    await supabase.storage.from(LOGO_BUCKET).remove([path]);
    await supabase.from("workspace_logos").delete().eq("id", logo.id);
    saveError(file.error, "Logo save failed");
    throw new LogoDataError("Logo save failed.");
  }
  return { ...logo, main: fileFromRow(file.data), light: null, dark: null };
}

export async function renameWorkspaceLogo(
  supabase: SupabaseClient,
  logoId: string,
  name: string,
): Promise<void> {
  const logo = await readLogo(supabase, logoId);
  const next = parseLogoName(name);
  const updated = await supabase.from("workspace_logos").update({ name: next }).eq("id", logo.id).select("id");
  saveError(updated.error, "Logo save failed");
  if (!Array.isArray(updated.data) || updated.data.length === 0) throw new LogoDataError("No logo with that id.");
}

export async function saveLogoFile(
  supabase: SupabaseClient,
  input: { logoId: string; role: string; bytes: Uint8Array },
): Promise<LogoFile> {
  if (!isLogoRole(input.role)) throw new LogoDataError("Choose the main file, the light version, or the dark version.");
  const logo = await readLogo(supabase, input.logoId);
  const existing = await readFiles(supabase, logo.id);
  const hadRole = existing.some((file) => file.role === input.role);
  const prepared = await prepareLogoPng(input.bytes);
  const path = logoPath(logo.workspaceId, logo.id, input.role);
  const uploaded = await supabase.storage.from(LOGO_BUCKET).upload(path, prepared.bytes, {
    contentType: "image/png",
    upsert: true,
  });
  if (uploaded.error) throw new LogoDataError(`Logo save failed: ${uploaded.error.message}`);
  const saved = await supabase
    .from("workspace_logo_files")
    .upsert(
      {
        workspace_id: logo.workspaceId,
        logo_id: logo.id,
        role: input.role,
        path,
        size_bytes: prepared.bytes.byteLength,
        width_px: prepared.width,
        height_px: prepared.height,
      },
      { onConflict: "logo_id,role" },
    )
    .select(fileColumns)
    .single();
  if (saved.error || !saved.data) {
    if (!hadRole) await supabase.storage.from(LOGO_BUCKET).remove([path]);
    saveError(saved.error, "Logo save failed");
    throw new LogoDataError("Logo save failed.");
  }
  return fileFromRow(saved.data);
}

export async function deleteLogoVariant(supabase: SupabaseClient, logoId: string, role: string): Promise<void> {
  if (role === "main") throw new LogoDataError("The main file stays until you remove the whole logo.");
  if (!isLogoRole(role)) throw new LogoDataError("No logo file with that id.");
  const logo = await readLogo(supabase, logoId);
  const { data, error } = await supabase
    .from("workspace_logo_files")
    .select(fileColumns)
    .eq("logo_id", logo.id)
    .eq("role", role)
    .maybeSingle();
  if (error) throw new LogoDataError(`Logo lookup failed: ${error.message}`);
  if (!data) throw new LogoDataError("No logo file with that id.");
  const file = fileFromRow(data);
  const removed = await supabase.storage.from(LOGO_BUCKET).remove([file.path]);
  if (removed.error) throw new LogoDataError(`Logo delete failed: ${removed.error.message}`);
  const deleted = await supabase.from("workspace_logo_files").delete().eq("id", file.id).select("id");
  if (deleted.error) throw new LogoDataError(`Logo delete failed: ${deleted.error.message}`);
  if (!Array.isArray(deleted.data) || deleted.data.length === 0) throw new LogoDataError("No logo file with that id.");
}

export async function deleteWorkspaceLogo(supabase: SupabaseClient, logoId: string): Promise<void> {
  const logo = await readLogo(supabase, logoId);
  const files = await readFiles(supabase, logo.id);
  if (files.length > 0) {
    const removed = await supabase.storage.from(LOGO_BUCKET).remove(files.map((file) => file.path));
    if (removed.error) throw new LogoDataError(`Logo delete failed: ${removed.error.message}`);
  }
  const deleted = await supabase.from("workspace_logos").delete().eq("id", logo.id).select("id");
  if (deleted.error) throw new LogoDataError(`Logo delete failed: ${deleted.error.message}`);
  if (!Array.isArray(deleted.data) || deleted.data.length === 0) throw new LogoDataError("No logo with that id.");
}

export function isLogoSignedUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.pathname.includes("/object/public/")) return false;
  if (!url.pathname.includes(`/object/sign/${LOGO_BUCKET}/`)) return false;
  const token = url.searchParams.get("token");
  return typeof token === "string" && token.length > 0;
}

export async function signedUrlForLogo(supabase: SupabaseClient, path: string): Promise<string> {
  const signed = await supabase.storage.from(LOGO_BUCKET).createSignedUrl(path, LOGO_URL_SECONDS);
  const url = signed.data?.signedUrl;
  if (signed.error || !url || !isLogoSignedUrl(url)) throw new LogoDataError("Logo link was not private.");
  return url;
}

export async function assertLogoInWorkspace(
  supabase: SupabaseClient,
  workspaceId: string,
  logoId: string | null,
): Promise<string | null> {
  if (!logoId) return null;
  const logo = await readLogo(supabase, logoId);
  const workspace = uuidOf(workspaceId, "Unknown workspace.");
  if (logo.workspaceId !== workspace) throw new LogoDataError(LOGO_WORKSPACE_MESSAGE);
  return logo.id;
}
