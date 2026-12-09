// Whether a photo chosen at the end of an idea belongs with that idea.
// The judgment is one field on the vision caption call. There is no second model call.
// Lenient on purpose: only a photo that clearly has nothing to do with the idea is a mismatch.
// A missing field, a messy value, or a failed call counts as a fit. The draft is never blocked.
// The false judgment is stored on the caption's calls list, next to the picture match.
// The person's choice (keep the idea, or write from the photo) is stored on the draft's calls list.
// Those lists already exist, so this does not add a column.

import type { CreativeBrief } from "@/lib/brief-schema";
import { PHOTO_NOTE_MAX, PHOTO_START_SOURCE, buildPhotoStartBrief, parsePhotoNote } from "@/lib/photo-start";
import type { PictureSource } from "@/lib/user-photo";

export const PHOTO_FIT_WARNING = "Your photo doesn't match this idea. Write from the photo instead?";
export const WRITE_FROM_PHOTO = "Write from the photo";
export const KEEP_MY_IDEA = "Keep my idea";
export const WRITING_FROM_PHOTO = "Writing from your photo";
export const WRITING_FROM_PHOTO_HINT = "The caption, hashtags, and alt text are rewritten from your photo.";
export const KEEPING_IDEA = "Keeping your idea";
export const KEEPING_IDEA_HINT = "The caption stays as it is. This does not call a model.";

export const PHOTO_FIT_INSTRUCTION = [
  "photo_fits_idea is true or false.",
  "Set photo_fits_idea to false only when the photo clearly has nothing to do with the idea.",
  "A football tailgate idea with a photo of a cat on a couch, and no connection between them, is false.",
  "A photo that is loosely related, partly related, related only by mood, or ambiguous is true.",
  "If you are unsure, set photo_fits_idea to true.",
].join(" ");

export type PhotoFitChoice = "open" | "kept" | "photo";

export type PhotoFitNotice = {
  note: string;
  costHeading: string | null;
};

export function asksPhotoFit(brief: { pictureSource?: string; idea: { source: string } }): boolean {
  return brief.pictureSource === "user_photo" && brief.idea.source !== PHOTO_START_SOURCE;
}

export function photoFitNoteFromTitle(title: string): string {
  return Array.from(title.replace(/\s+/g, " ").trim()).slice(0, PHOTO_NOTE_MAX).join("");
}

/** True unless the reply clearly says the photo does not fit. Anything messy counts as a fit. */
export function parsePhotoFitsIdea(reply: string): boolean {
  const parsed = jsonObject(reply);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>;
    if ("photo_fits_idea" in record || "photoFitsIdea" in record) {
      return !explicitMismatch(record.photo_fits_idea ?? record.photoFitsIdea);
    }
    return true;
  }
  const lines = reply.split(/\n/);
  for (const line of lines) {
    if (/only when/i.test(line)) continue;
    const match = line.match(/photo[_ ]?fits[_ ]?idea["']?\s*[:=]\s*["']?([A-Za-z0-9]+)/);
    if (match && explicitMismatch(match[1])) return false;
  }
  return true;
}

export function photoFitsFromCalls(calls: unknown): boolean {
  if (!Array.isArray(calls)) return true;
  let fits = true;
  for (const item of calls) {
    if (!item || typeof item !== "object" || !("photoFit" in item)) continue;
    const marker = (item as { photoFit?: unknown }).photoFit;
    if (!marker || typeof marker !== "object") continue;
    fits = !explicitMismatch((marker as { fits?: unknown }).fits);
  }
  return fits;
}

export function photoFitChoiceFromCalls(calls: unknown): { choice: PhotoFitChoice; note: string } {
  if (!Array.isArray(calls)) return { choice: "open", note: "" };
  let found: { choice: PhotoFitChoice; note: string } = { choice: "open", note: "" };
  for (const item of calls) {
    if (!item || typeof item !== "object" || !("photoFitChoice" in item)) continue;
    const choice = (item as { photoFitChoice?: unknown }).photoFitChoice;
    if (choice === "kept") found = { choice: "kept", note: "" };
    if (choice === "photo") {
      const raw = (item as { note?: unknown }).note;
      const parsed = typeof raw === "string" ? parsePhotoNote(raw) : { note: "" };
      found = { choice: "photo", note: "error" in parsed ? "" : parsed.note };
    }
  }
  return found;
}

export function callsWithPhotoFitChoice(calls: unknown, choice: "kept" | "photo", note = ""): unknown[] {
  const list = Array.isArray(calls) ? calls : [];
  const kept = list.filter((item) => !item || typeof item !== "object" || !("photoFitChoice" in item));
  if (choice === "photo") {
    const parsed = parsePhotoNote(note);
    return [...kept, { photoFitChoice: "photo", note: "error" in parsed ? "" : parsed.note }];
  }
  return [...kept, { photoFitChoice: "kept" }];
}

export function photoFitNotice(input: {
  pictureSource: PictureSource;
  ideaSource: string;
  choice: PhotoFitChoice;
  fits: boolean;
  ideaTitle: string;
  costHeading: string | null;
}): PhotoFitNotice | null {
  if (input.pictureSource !== "user_photo") return null;
  if (input.ideaSource === PHOTO_START_SOURCE) return null;
  if (input.choice !== "open") return null;
  if (input.fits) return null;
  return { note: photoFitNoteFromTitle(input.ideaTitle), costHeading: input.costHeading };
}

/** The photo-first brief: same photo and handles, caption driven by the note and each handle's voice. */
export function briefForPhotoNote(brief: CreativeBrief, note: string): CreativeBrief | null {
  if (brief.pictureSource !== "user_photo" || !brief.userPhoto) return null;
  const parsed = parsePhotoNote(note);
  if ("error" in parsed) return null;
  return buildPhotoStartBrief({
    ideaId: brief.idea.id,
    note: parsed.note,
    handles: brief.handles,
    photo: brief.userPhoto,
    tones: brief.tones,
  });
}

export function captionBriefForChoice(brief: CreativeBrief, choice: PhotoFitChoice, note: string): CreativeBrief {
  if (choice !== "photo") return brief;
  return briefForPhotoNote(brief, note) ?? brief;
}

function explicitMismatch(value: unknown): boolean {
  if (value === false || value === 0) return true;
  if (typeof value !== "string") return false;
  const text = value.trim().toLowerCase();
  return text === "false" || text === "no" || text === "0";
}

function jsonObject(reply: string): unknown | null {
  const trimmed = reply.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}
