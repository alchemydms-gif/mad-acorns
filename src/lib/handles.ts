// Workspace handles and the optional profile on the Handles screen.
// Callers pass a Supabase client. This module does not call a platform or a model.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_LOGO_CORNER,
  DEFAULT_LOGO_MARGIN,
  DEFAULT_LOGO_SIZE,
  type LogoCorner,
  parseLogoCorner,
  parseLogoMargin,
  parseLogoSize,
} from "@/lib/logo-copy";
import { parseWorkspaceId } from "@/lib/workspace-choice";

export const PLATFORMS = [
  "Instagram",
  "Threads",
  "Facebook",
  "TikTok",
  "X",
  "Pinterest",
  "Bluesky",
  "YouTube Shorts",
  "LinkedIn",
] as const;

export const DEFAULT_TONES = [
  "Funny",
  "Irreverent",
  "Sarcastic",
  "Informative",
  "Heartfelt",
  "Inspiring",
  "Nostalgic",
  "Calm",
  "Excited",
  "Matter-of-fact",
] as const;

// Length limits match supabase/migrations/20261205020000_handles.sql.
export const HANDLE_NAME_MAX = 80;
export const LEARNED_SUMMARY_MAX = 2000;
export const EXAMPLES_MAX = 10000;
export const LEARNED_FROM_MAX = 40000;
export const AUDIENCE_MAX = 200;
export const AVOID_WORD_MAX = 40;
export const AVOID_WORDS_MAX = 100;

export const DUPLICATE_HANDLE_MESSAGE = "This workspace already has that handle on this platform.";

export type Platform = (typeof PLATFORMS)[number];
export type DefaultTone = (typeof DEFAULT_TONES)[number];

export type Handle = {
  id: string;
  workspaceId: string;
  platform: Platform;
  name: string;
  learnedSummary: string;
  keptPostCount: number;
  defaultTones: DefaultTone[];
  audience: string;
  wordsToAvoid: string[];
  examples: string;
  lastLearnedAt: string | null;
  learnedFrom: string;
  defaultLogoId: string | null;
  logoCorner: LogoCorner;
  logoSizePercent: number;
  logoMarginPercent: number;
  createdAt: string;
  updatedAt: string;
};

export type NewHandle = {
  workspaceId: string;
  platform: string;
  name: string;
};

export type HandleChanges = {
  platform?: string;
  name?: string;
  learnedSummary?: string;
  keptPostCount?: number;
  defaultTones?: readonly string[];
  audience?: string;
  wordsToAvoid?: readonly string[];
  examples?: string;
  lastLearnedAt?: string;
  learnedFrom?: string;
  defaultLogoId?: string | null;
  logoCorner?: string;
  logoSizePercent?: number;
  logoMarginPercent?: number;
};

export class HandleDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HandleDataError";
  }
}

const columns =
  "id, workspace_id, platform, name, learned_summary, kept_post_count, default_tones, audience, words_to_avoid, examples, last_learned_at, learned_from, default_logo_id, logo_corner, logo_size_percent, logo_margin_percent, created_at, updated_at";

function isPlatform(value: string): value is Platform {
  return (PLATFORMS as readonly string[]).includes(value);
}

function isDefaultTone(value: string): value is DefaultTone {
  return (DEFAULT_TONES as readonly string[]).includes(value);
}

export function parsePlatform(value: string): Platform {
  const platform = value.trim();
  if (!isPlatform(platform)) throw new HandleDataError("Unknown platform.");
  return platform;
}

export function parseHandleName(value: string): string {
  const name = value.trim();
  if (name.length < 1 || name.length > HANDLE_NAME_MAX || /[\r\n]/.test(name)) {
    throw new HandleDataError(`Handle name must be 1 to ${HANDLE_NAME_MAX} characters on one line.`);
  }
  return name;
}

export function parseDefaultTones(values: readonly string[]): DefaultTone[] {
  const tones: DefaultTone[] = [];
  for (const value of values) {
    const tone = value.trim();
    if (!isDefaultTone(tone)) throw new HandleDataError("Unknown default tone.");
    if (tones.includes(tone)) throw new HandleDataError("Default tones cannot repeat.");
    tones.push(tone);
  }
  return tones;
}

export function parseAudience(value: string): string {
  const audience = value.trim();
  if (audience.length > AUDIENCE_MAX || /[\r\n]/.test(audience)) {
    throw new HandleDataError(`Audience must be ${AUDIENCE_MAX} characters or fewer, on one line.`);
  }
  return audience;
}

export function parseWordsToAvoid(values: readonly string[]): string[] {
  if (values.length > AVOID_WORDS_MAX) {
    throw new HandleDataError(`At most ${AVOID_WORDS_MAX} words to avoid.`);
  }
  return values.map((value) => {
    const word = value.trim();
    if (word.length < 1 || word.length > AVOID_WORD_MAX || /[\r\n]/.test(word)) {
      throw new HandleDataError(
        `Each word to avoid must be 1 to ${AVOID_WORD_MAX} characters on one line.`,
      );
    }
    return word;
  });
}

export function parseLearnedSummary(value: string): string {
  const summary = value.trim();
  if (summary.length > LEARNED_SUMMARY_MAX) {
    throw new HandleDataError(`Learned style must be ${LEARNED_SUMMARY_MAX} characters or fewer.`);
  }
  return summary;
}

export function parseExamples(value: string): string {
  const examples = value.trim();
  if (examples.length > EXAMPLES_MAX) {
    throw new HandleDataError(`Examples must be ${EXAMPLES_MAX} characters or fewer.`);
  }
  return examples;
}

export function parseLearnedFrom(value: string): string {
  if (value.length > LEARNED_FROM_MAX) {
    throw new HandleDataError("Couldn't save what was learned. Try again.");
  }
  return value;
}

export function parseLastLearnedAt(value: string): string {
  const time = Date.parse(value);
  if (Number.isNaN(time)) throw new HandleDataError("Couldn't save what was learned. Try again.");
  return new Date(time).toISOString();
}

export function parseKeptPostCount(value: number): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new HandleDataError("Kept post count must be a whole number, zero or more.");
  }
  return value;
}

function uuidOf(value: string, label: "workspace" | "handle"): string {
  const id = parseWorkspaceId(value);
  if (!id) throw new HandleDataError(label === "workspace" ? "Unknown workspace." : "Unknown handle.");
  return id;
}

type HandleRow = {
  id?: unknown;
  workspace_id?: unknown;
  platform?: unknown;
  name?: unknown;
  learned_summary?: unknown;
  kept_post_count?: unknown;
  default_tones?: unknown;
  audience?: unknown;
  words_to_avoid?: unknown;
  examples?: unknown;
  last_learned_at?: unknown;
  learned_from?: unknown;
  default_logo_id?: unknown;
  logo_corner?: unknown;
  logo_size_percent?: unknown;
  logo_margin_percent?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
};

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function learnedAt(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value === "string" && value.trim()) return value;
  return undefined;
}

function stringList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) return null;
  return value;
}

function wholeNumber(value: unknown): number | null {
  const numeric = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof numeric !== "number" || !Number.isInteger(numeric) || numeric < 0) return null;
  return numeric;
}

function optionalLogoId(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  return parseWorkspaceId(value) ?? undefined;
}

function logoCornerFromRow(value: unknown): LogoCorner | null {
  if (value === undefined || value === null) return DEFAULT_LOGO_CORNER;
  if (typeof value !== "string") return null;
  try {
    return parseLogoCorner(value);
  } catch {
    return null;
  }
}

function logoPercentFromRow(value: unknown, fallback: number, parse: (value: number) => number): number | null {
  if (value === undefined || value === null) return fallback;
  const numeric = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof numeric !== "number" || !Number.isFinite(numeric)) return null;
  try {
    return parse(numeric);
  } catch {
    return null;
  }
}

function handleFromRow(value: unknown): Handle {
  if (!value || typeof value !== "object") throw new HandleDataError("Handle row was incomplete.");
  const row = value as HandleRow;
  const id = text(row.id);
  const workspaceId = text(row.workspace_id);
  const platform = text(row.platform);
  const name = text(row.name);
  const learnedSummary = text(row.learned_summary);
  const audience = text(row.audience);
  const examples = text(row.examples);
  const learnedFrom = text(row.learned_from);
  const lastLearnedAt = learnedAt(row.last_learned_at);
  const createdAt = text(row.created_at);
  const updatedAt = text(row.updated_at);
  const keptPostCount = wholeNumber(row.kept_post_count);
  const defaultToneValues = stringList(row.default_tones);
  const wordsToAvoid = stringList(row.words_to_avoid);
  const defaultLogoId = optionalLogoId(row.default_logo_id);
  const logoCorner = logoCornerFromRow(row.logo_corner);
  const logoSizePercent = logoPercentFromRow(row.logo_size_percent, DEFAULT_LOGO_SIZE, parseLogoSize);
  const logoMarginPercent = logoPercentFromRow(row.logo_margin_percent, DEFAULT_LOGO_MARGIN, parseLogoMargin);
  const parsedId = id ? parseWorkspaceId(id) : null;
  const parsedWorkspaceId = workspaceId ? parseWorkspaceId(workspaceId) : null;
  if (
    !parsedId ||
    !parsedWorkspaceId ||
    !platform ||
    !isPlatform(platform) ||
    name === null ||
    learnedSummary === null ||
    audience === null ||
    examples === null ||
    learnedFrom === null ||
    lastLearnedAt === undefined ||
    !createdAt ||
    !updatedAt ||
    keptPostCount === null ||
    !defaultToneValues ||
    !wordsToAvoid ||
    defaultLogoId === undefined ||
    !logoCorner ||
    logoSizePercent === null ||
    logoMarginPercent === null
  ) {
    throw new HandleDataError("Handle row was incomplete.");
  }
  return {
    id: parsedId,
    workspaceId: parsedWorkspaceId,
    platform,
    name,
    learnedSummary,
    keptPostCount,
    defaultTones: parseDefaultTones(defaultToneValues),
    audience,
    wordsToAvoid: parseWordsToAvoid(wordsToAvoid),
    examples,
    lastLearnedAt,
    learnedFrom,
    defaultLogoId,
    logoCorner,
    logoSizePercent,
    logoMarginPercent,
    createdAt,
    updatedAt,
  };
}

function saveError(error: { message: string; code?: string } | null): void {
  if (!error) return;
  if (error.code === "23505") throw new HandleDataError(DUPLICATE_HANDLE_MESSAGE);
  throw new HandleDataError(`Handle save failed: ${error.message}`);
}

export async function listHandles(supabase: SupabaseClient, workspaceId: string): Promise<Handle[]> {
  const id = uuidOf(workspaceId, "workspace");
  const { data, error } = await supabase
    .from("handles")
    .select(columns)
    .eq("workspace_id", id)
    .order("created_at", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw new HandleDataError(`Handle lookup failed: ${error.message}`);
  if (!Array.isArray(data)) throw new HandleDataError("Handle lookup failed.");
  return data.map(handleFromRow);
}

export async function getHandle(supabase: SupabaseClient, handleId: string): Promise<Handle | null> {
  const id = uuidOf(handleId, "handle");
  const { data, error } = await supabase.from("handles").select(columns).eq("id", id).maybeSingle();
  if (error) throw new HandleDataError(`Handle lookup failed: ${error.message}`);
  if (!data) return null;
  return handleFromRow(data);
}

export async function createHandle(supabase: SupabaseClient, input: NewHandle): Promise<Handle> {
  const workspaceId = uuidOf(input.workspaceId, "workspace");
  const platform = parsePlatform(input.platform);
  const name = parseHandleName(input.name);
  const { data, error } = await supabase
    .from("handles")
    .insert({ workspace_id: workspaceId, platform, name })
    .select(columns)
    .single();
  saveError(error);
  if (!data) throw new HandleDataError("Handle save failed.");
  return handleFromRow(data);
}

export async function updateHandle(
  supabase: SupabaseClient,
  handleId: string,
  changes: HandleChanges,
): Promise<Handle> {
  const id = uuidOf(handleId, "handle");
  const row: Record<string, string | number | string[] | null> = {};
  if (changes.platform !== undefined) row.platform = parsePlatform(changes.platform);
  if (changes.name !== undefined) row.name = parseHandleName(changes.name);
  if (changes.learnedSummary !== undefined) row.learned_summary = parseLearnedSummary(changes.learnedSummary);
  if (changes.examples !== undefined) row.examples = parseExamples(changes.examples);
  if (changes.learnedFrom !== undefined) row.learned_from = parseLearnedFrom(changes.learnedFrom);
  if (changes.lastLearnedAt !== undefined) row.last_learned_at = parseLastLearnedAt(changes.lastLearnedAt);
  if (changes.audience !== undefined) row.audience = parseAudience(changes.audience);
  if (changes.defaultTones !== undefined) row.default_tones = parseDefaultTones(changes.defaultTones);
  if (changes.wordsToAvoid !== undefined) row.words_to_avoid = parseWordsToAvoid(changes.wordsToAvoid);
  if (changes.keptPostCount !== undefined) row.kept_post_count = parseKeptPostCount(changes.keptPostCount);
  if (changes.defaultLogoId !== undefined) {
    if (changes.defaultLogoId === null) {
      row.default_logo_id = null;
    } else {
      const logoId = parseWorkspaceId(changes.defaultLogoId);
      if (!logoId) throw new HandleDataError("Pick a logo from this workspace.");
      row.default_logo_id = logoId;
    }
  }
  if (changes.logoCorner !== undefined) row.logo_corner = parseLogoCorner(changes.logoCorner);
  if (changes.logoSizePercent !== undefined) row.logo_size_percent = parseLogoSize(changes.logoSizePercent);
  if (changes.logoMarginPercent !== undefined) row.logo_margin_percent = parseLogoMargin(changes.logoMarginPercent);
  if (Object.keys(row).length === 0) throw new HandleDataError("Nothing to save.");

  const { data, error } = await supabase
    .from("handles")
    .update(row)
    .eq("id", id)
    .select(columns)
    .maybeSingle();
  saveError(error);
  if (!data) throw new HandleDataError("No handle with that id.");
  return handleFromRow(data);
}

export async function deleteHandle(supabase: SupabaseClient, handleId: string): Promise<void> {
  const id = uuidOf(handleId, "handle");
  const { data, error } = await supabase.from("handles").delete().eq("id", id).select("id");
  if (error) throw new HandleDataError(`Handle delete failed: ${error.message}`);
  if (!Array.isArray(data) || data.length === 0) throw new HandleDataError("No handle with that id.");
}
