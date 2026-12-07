// Which logos a picture should carry, and where the files live.
// Drawing itself is in logo-overlay.ts. This file does not call a model.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CreativeBrief, BriefLogoSlot } from "@/lib/brief-schema";
import { updateHandle, type Handle } from "@/lib/handles";
import {
  DEFAULT_LOGO_CORNER,
  DEFAULT_LOGO_MARGIN,
  DEFAULT_LOGO_SIZE,
  LOGO_CORNERS,
  LogoDataError,
  parseLogoName,
  type LogoCorner,
  type LogoRole,
} from "@/lib/logo-copy";
import { isPngMagic, prepareLogoPng } from "@/lib/logo-file";
import { LOGO_BUCKET, createWorkspaceLogo, listWorkspaceLogos, type WorkspaceLogo } from "@/lib/logos";
import {
  LOGO_HARD_TO_SEE,
  type OverlaySource,
  type StoredLogoPlacement,
} from "@/lib/logo-overlay";
import { INSPIRATION_BUCKET } from "@/lib/post-inputs";
import { referencePhotosFromBrief } from "@/lib/reference-photos";

export const MAX_LOGOS = 4;

export function displayImagePath(clean: string | null | undefined, finished: string | null | undefined): string | null {
  const done = typeof finished === "string" ? finished.trim() : "";
  if (done) return done;
  const base = typeof clean === "string" ? clean.trim() : "";
  return base || null;
}

export function logoNoteFor(placements: readonly { lowContrast?: boolean }[], failed: boolean): string {
  if (failed) return "";
  return placements.some((placement) => placement.lowContrast === true) ? LOGO_HARD_TO_SEE : "";
}

export function exactPhotoIds(brief: CreativeBrief): string[] {
  return referencePhotosFromBrief(brief.inspiration.items)
    .filter((photo) => photo.use === "exact" && photo.id)
    .map((photo) => photo.id);
}

function cloneSlot(slot: BriefLogoSlot): BriefLogoSlot {
  return {
    source: slot.source === "exact" ? "exact" : "library",
    logoId: slot.source === "library" ? slot.logoId : "",
    photoId: slot.source === "exact" ? slot.photoId : "",
    corner: slot.corner,
    sizePercent: slot.sizePercent,
    marginPercent: slot.marginPercent,
    saveToLibrary: slot.source === "exact" && slot.saveToLibrary === true,
  };
}

function firstFreeCorner(used: ReadonlySet<LogoCorner>, prefer: LogoCorner): LogoCorner | null {
  const order = [prefer, ...LOGO_CORNERS.filter((corner) => corner !== prefer)];
  return order.find((corner) => !used.has(corner)) ?? null;
}

// Null means the brief has not chosen yet, so the first handle's usual logo is used.
// An array, even an empty one, is the post's own list. Exact photos take a free corner.
export function normalizeLogoSlots(input: {
  chosen: readonly BriefLogoSlot[] | null;
  exactPhotoIds: readonly string[];
  handle: {
    defaultLogoId: string | null;
    logoCorner: LogoCorner;
    logoSizePercent: number;
    logoMarginPercent: number;
  } | null;
}): BriefLogoSlot[] {
  const prefer = input.handle?.logoCorner ?? DEFAULT_LOGO_CORNER;
  const seeded: BriefLogoSlot[] =
    input.chosen !== null
      ? input.chosen.map(cloneSlot)
      : input.handle?.defaultLogoId
        ? [
            {
              source: "library",
              logoId: input.handle.defaultLogoId,
              photoId: "",
              corner: input.handle.logoCorner,
              sizePercent: input.handle.logoSizePercent,
              marginPercent: input.handle.logoMarginPercent,
              saveToLibrary: false,
            },
          ]
        : [];
  const exact = new Set(input.exactPhotoIds);
  const used = new Set<LogoCorner>();
  const kept: BriefLogoSlot[] = [];
  for (const slot of seeded) {
    if (slot.source === "library" && !slot.logoId) continue;
    if (slot.source === "exact" && !exact.has(slot.photoId)) continue;
    if (used.has(slot.corner) || kept.length >= MAX_LOGOS) continue;
    used.add(slot.corner);
    kept.push(slot);
  }
  const size = input.handle?.logoSizePercent ?? DEFAULT_LOGO_SIZE;
  const margin = input.handle?.logoMarginPercent ?? DEFAULT_LOGO_MARGIN;
  for (const photoId of input.exactPhotoIds) {
    if (kept.some((slot) => slot.source === "exact" && slot.photoId === photoId)) continue;
    const corner = firstFreeCorner(used, prefer);
    if (!corner || kept.length >= MAX_LOGOS) break;
    used.add(corner);
    kept.push({
      source: "exact",
      logoId: "",
      photoId,
      corner,
      sizePercent: size,
      marginPercent: margin,
      saveToLibrary: false,
    });
  }
  return kept;
}

export function cornersOf(slots: readonly { corner: LogoCorner }[]): LogoCorner[] {
  return LOGO_CORNERS.filter((corner) => slots.some((slot) => slot.corner === corner));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRole(value: unknown): value is LogoRole {
  return value === "main" || value === "light" || value === "dark";
}

function isCorner(value: unknown): value is LogoCorner {
  return (LOGO_CORNERS as readonly string[]).includes(String(value));
}

function unit(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 1) return 0;
  return Math.round(numeric * 10000) / 10000;
}

export function parseStoredPlacements(value: unknown): StoredLogoPlacement[] {
  if (!Array.isArray(value)) return [];
  const placements: StoredLogoPlacement[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (!isCorner(row.corner) || !isRole(row.role)) continue;
    const source = row.source === "exact" ? "exact" : "library";
    const logoId = typeof row.logoId === "string" && UUID.test(row.logoId) ? row.logoId : "";
    const photoId = typeof row.photoId === "string" && UUID.test(row.photoId) ? row.photoId : "";
    if (source === "library" && !logoId) continue;
    if (source === "exact" && !photoId) continue;
    const size = Number(row.sizePercent);
    const margin = Number(row.marginPercent);
    placements.push({
      source,
      logoId,
      photoId,
      name: typeof row.name === "string" ? row.name.slice(0, 80) : "",
      role: row.role,
      filePath: typeof row.filePath === "string" ? row.filePath : "",
      corner: row.corner,
      sizePercent: Number.isFinite(size) ? size : DEFAULT_LOGO_SIZE,
      marginPercent: Number.isFinite(margin) ? margin : DEFAULT_LOGO_MARGIN,
      x: unit(row.x),
      y: unit(row.y),
      width: unit(row.width),
      height: unit(row.height),
      lowContrast: row.lowContrast === true,
    });
    if (placements.length >= MAX_LOGOS) break;
  }
  return placements;
}

export function intentPlacements(slots: readonly BriefLogoSlot[]): StoredLogoPlacement[] {
  return slots.map((slot) => ({
    source: slot.source,
    logoId: slot.logoId,
    photoId: slot.photoId,
    name: "",
    role: "main" as const,
    filePath: "",
    corner: slot.corner,
    sizePercent: slot.sizePercent,
    marginPercent: slot.marginPercent,
    x: 0,
    y: 0,
    width: Math.round(slot.sizePercent) / 100,
    height: Math.round(slot.sizePercent) / 100,
    lowContrast: false,
  }));
}

export function slotsFromPlacements(placements: readonly StoredLogoPlacement[]): BriefLogoSlot[] {
  return placements.map((placement) => ({
    source: placement.source,
    logoId: placement.logoId,
    photoId: placement.photoId,
    corner: placement.corner,
    sizePercent: placement.sizePercent,
    marginPercent: placement.marginPercent,
    saveToLibrary: false,
  }));
}

async function downloadBytes(supabase: SupabaseClient, bucket: string, workspaceId: string, path: string): Promise<Uint8Array | null> {
  if (!path.startsWith(`${workspaceId}/`) || path.includes("..")) return null;
  const downloaded = await supabase.storage.from(bucket).download(path);
  if (downloaded.error || !downloaded.data) return null;
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  if (bytes.byteLength < 1 || bytes.byteLength > FINISHED_GUARD) return null;
  return bytes;
}

const FINISHED_GUARD = 8 * 1024 * 1024;

export async function loadOverlaySources(
  supabase: SupabaseClient,
  workspaceId: string,
  brief: CreativeBrief,
  slots: readonly BriefLogoSlot[],
): Promise<OverlaySource[] | null> {
  if (slots.length === 0) return [];
  let library: WorkspaceLogo[] = [];
  try {
    library = await listWorkspaceLogos(supabase, workspaceId);
  } catch {
    return null;
  }
  const sources: OverlaySource[] = [];
  for (const slot of slots) {
    if (slot.source === "library") {
      const logo = library.find((item) => item.id === slot.logoId && item.workspaceId === workspaceId);
      if (!logo?.main) return null;
      const versions = [logo.main, logo.light, logo.dark].flatMap((file) => (file ? [file] : []));
      const loaded = [];
      for (const file of versions) {
        if (file.workspaceId !== workspaceId) return null;
        const bytes = await downloadBytes(supabase, LOGO_BUCKET, workspaceId, file.path);
        if (!bytes) return null;
        loaded.push({ role: file.role, bytes, filePath: file.path });
      }
      sources.push({
        source: "library",
        logoId: logo.id,
        photoId: "",
        name: logo.name,
        corner: slot.corner,
        sizePercent: slot.sizePercent,
        marginPercent: slot.marginPercent,
        versions: loaded,
      });
      continue;
    }
    const photo = referencePhotosFromBrief(brief.inspiration.items).find((item) => item.id === slot.photoId && item.use === "exact");
    if (!photo) return null;
    const bytes = await downloadBytes(supabase, INSPIRATION_BUCKET, workspaceId, photo.path);
    if (!bytes) return null;
    sources.push({
      source: "exact",
      logoId: "",
      photoId: photo.id,
      name: photo.fileName,
      corner: slot.corner,
      sizePercent: slot.sizePercent,
      marginPercent: slot.marginPercent,
      versions: [{ role: "main", bytes, filePath: photo.path }],
    });
  }
  return sources;
}

function libraryName(fileName: string, taken: ReadonlySet<string>): string {
  const stem = fileName.replace(/\.[A-Za-z0-9]+$/, "").replace(/[_-]+/g, " ").trim() || "Logo";
  let name = stem.slice(0, 80);
  try {
    name = parseLogoName(name);
  } catch {
    name = "Logo";
  }
  if (!taken.has(name.toLowerCase())) return name;
  for (let extra = 2; extra < 50; extra += 1) {
    const next = parseLogoName(`${name.slice(0, 70)} ${extra}`.trim());
    if (!taken.has(next.toLowerCase())) return next;
  }
  return parseLogoName(`${name.slice(0, 60)} photo`);
}

export async function pngForLibrary(bytes: Uint8Array): Promise<Uint8Array> {
  if (isPngMagic(bytes)) return (await prepareLogoPng(bytes)).bytes;
  const text = bytes.includes(0) ? "" : new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 200));
  if (/<svg\b/i.test(text)) return (await prepareLogoPng(bytes)).bytes;
  const png = await sharpPng(bytes);
  return (await prepareLogoPng(png)).bytes;
}

async function sharpPng(bytes: Uint8Array): Promise<Uint8Array> {
  const sharp = (await import("sharp")).default;
  try {
    const out = await sharp(Buffer.from(bytes), { animated: false, pages: 1, limitInputPixels: 4096 * 4096, failOn: "error" })
      .png()
      .toBuffer();
    return new Uint8Array(out);
  } catch {
    throw new LogoDataError("That photo couldn't be saved as a logo. Try a PNG.");
  }
}

export async function saveExactLogos(
  supabase: SupabaseClient,
  workspaceId: string,
  brief: CreativeBrief,
  slots: readonly BriefLogoSlot[],
): Promise<BriefLogoSlot[]> {
  const pending = slots.filter((slot) => slot.source === "exact" && slot.saveToLibrary);
  if (pending.length === 0) return slots.map(cloneSlot);
  const library = await listWorkspaceLogos(supabase, workspaceId);
  const taken = new Set(library.map((logo) => logo.name.toLowerCase()));
  const next = slots.map(cloneSlot);
  for (const slot of pending) {
    const photo = referencePhotosFromBrief(brief.inspiration.items).find((item) => item.id === slot.photoId);
    if (!photo) throw new LogoDataError("That photo couldn't be saved as a logo. Try a PNG.");
    const raw = await downloadBytes(supabase, INSPIRATION_BUCKET, workspaceId, photo.path);
    if (!raw) throw new LogoDataError("That photo couldn't be saved as a logo. Try a PNG.");
    const png = await pngForLibrary(raw);
    const created = await createWorkspaceLogo(supabase, {
      workspaceId,
      name: libraryName(photo.fileName, taken),
      bytes: png,
    });
    taken.add(created.name.toLowerCase());
    const index = next.findIndex((item) => item.source === "exact" && item.photoId === slot.photoId);
    if (index >= 0) {
      const current = next[index];
      if (current) next[index] = { ...current, saveToLibrary: false };
    }
  }
  return next;
}

export async function rememberHandleLogo(
  supabase: SupabaseClient,
  brief: CreativeBrief,
  handles: readonly Handle[],
): Promise<void> {
  if (!Array.isArray(brief.logos)) return;
  const handleId = brief.handles[0]?.id ?? "";
  const handle = handles.find((item) => item.id === handleId);
  if (!handle) return;
  const primary = brief.logos.find((slot) => slot.source === "library" && slot.logoId);
  if (!primary) {
    if (handle.defaultLogoId) await updateHandle(supabase, handle.id, { defaultLogoId: null });
    return;
  }
  const same =
    handle.defaultLogoId === primary.logoId &&
    handle.logoCorner === primary.corner &&
    handle.logoSizePercent === primary.sizePercent &&
    handle.logoMarginPercent === primary.marginPercent;
  if (same) return;
  await updateHandle(supabase, handle.id, {
    defaultLogoId: primary.logoId,
    logoCorner: primary.corner,
    logoSizePercent: primary.sizePercent,
    logoMarginPercent: primary.marginPercent,
  });
}
