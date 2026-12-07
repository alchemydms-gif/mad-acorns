// Plain values for the picture-editing test page.
// This module does not call a model and does not read an API key.

import { IMAGE_EDIT_MODELS, editModelLabel } from "@/lib/ai/image-edit";
import { formatUsdExact } from "@/lib/history-view";

export const EDIT_NOTE_MAX = 500;
export const EDIT_PICTURE_MAX_BYTES = 4 * 1024 * 1024;
export const TEST_EDITS_DENIED = "Only the app admin can run this test.";

export type TestEditTile = {
  modelId: string;
  label: string;
  switched: boolean;
  switchNote: string;
  costLabel: string;
  durationLabel: string;
  imageSrc: string;
  error: string;
};

export type TestEditSource = {
  id: string;
  label: string;
  previewUrl: string;
};

export type EditQuote = {
  modelId: string;
  label: string;
  maxUsd: number;
};

export function noteProblem(note: string): string {
  const text = note.trim();
  if (!text) return "Write a short note first.";
  if (text.length > EDIT_NOTE_MAX) return `Notes are limited to ${EDIT_NOTE_MAX} characters.`;
  return "";
}

export function editPrompt(note: string): string {
  return `${note.trim()}\n\nChange only what this note says. Keep the rest of the picture the same.`;
}

export function durationLabel(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} seconds`;
}

export function editFixtureEnabled(nodeEnv: string | undefined, flag: string | undefined): boolean {
  return flag === "1" && nodeEnv !== "production";
}

const FIXTURE_PNG = {
  "openai/gpt-image-2.6-sunburst":
    "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAQklEQVR4nO3OQQ0AIAwAsUlCBsIRhguOR5MK6Jy9vjL5QEhISKgeCAkJCdUDISEhoXogJCQkVA+EhISE6oGQkNBjF8k+HKb7Z8VwAAAAAElFTkSuQmCC",
  "microsoft/mai-image-2.7":
    "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAQklEQVR4nO3OQQ0AIAwAsSlCCoJQjwuOR5MK6KyzvzL5QEhISKgeCAkJCdUDISEhoXogJCQkVA+EhISE6oGQkNBjF276pnldtfccAAAAAElFTkSuQmCC",
  "black-forest-labs/flux-3-1-image":
    "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAQklEQVR4nO3OQQ0AIAwAsUlCEAKRiQuOR5MK6Kx9vjL5QEhISKgeCAkJCdUDISEhoXogJCQkVA+EhISE6oGQkNBjF2Na1Jc3eM6vAAAAAElFTkSuQmCC",
} as const;

const FIXTURE_COST: Record<string, number> = {
  "openai/gpt-image-2.6-sunburst": 0.0412,
  "microsoft/mai-image-2.7": 0.0349,
  "black-forest-labs/flux-3-1-image": 0.0075,
};

const FIXTURE_MS: Record<string, number> = {
  "openai/gpt-image-2.6-sunburst": 2400,
  "microsoft/mai-image-2.7": 3100,
  "black-forest-labs/flux-3-1-image": 1800,
};

export function fixtureTiles(): TestEditTile[] {
  return IMAGE_EDIT_MODELS.map((modelId) => ({
    modelId,
    label: editModelLabel(modelId),
    switched: false,
    switchNote: "",
    costLabel: formatUsdExact(FIXTURE_COST[modelId] ?? 0),
    durationLabel: durationLabel(FIXTURE_MS[modelId] ?? 0),
    imageSrc: `data:image/png;base64,${FIXTURE_PNG[modelId]}`,
    error: "",
  }));
}

export function quoteTotalLabel(quotes: readonly EditQuote[]): string {
  const micros = quotes.reduce((sum, quote) => sum + Math.round(quote.maxUsd * 1_000_000), 0);
  return formatUsdExact(micros / 1_000_000);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseSourceId(value: string): { kind: "draft" | "picture"; id: string } | null {
  const [kind, id] = value.split(":");
  if ((kind !== "draft" && kind !== "picture") || !id || !UUID.test(id)) return null;
  return { kind, id };
}

export function mediaTypeForPicture(bytes: Uint8Array, hinted: string): "image/png" | "image/jpeg" | "image/webp" | null {
  if (bytes.byteLength >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  const hint = hinted.trim().toLowerCase();
  if (hint === "image/png" || hint === "image/jpeg" || hint === "image/webp") return hint;
  if (hint === "image/jpg") return "image/jpeg";
  return null;
}
