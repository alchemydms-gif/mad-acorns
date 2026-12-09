// Start from my photo. The note, the photo, and each handle's voice are the brief.
// There is no idea pitch and no shaping step. The photo is the picture.
// The caption uses the same vision call as Use my photo.

import {
  FALLBACK_TONE,
  SUGGESTED_LOOK,
  SUGGESTED_POST_TYPE,
  displayLearnedStyle,
  type BriefHandle,
  type CreativeBrief,
} from "@/lib/brief-schema";
import type { UserPhotoChoice } from "@/lib/user-photo";

export const PHOTO_NOTE_MAX = 200;
export const PHOTO_START_LABEL = "Start from my photo";
export const PHOTO_NOTE_PLACEHOLDER = "Giants tailgate with my daughter";
export const PHOTO_START_HOOK = "From my photo";
export const PHOTO_START_SOURCE = "From my photo";
export const PHOTO_START_WHY = "Started from your photo.";
export const PHOTO_NOTE_LONG = `Keep the note to ${PHOTO_NOTE_MAX} characters or fewer, on one line.`;

function clip(value: string, max: number): string {
  return Array.from(value).slice(0, max).join("").trim();
}

export function parsePhotoNote(value: string): { note: string } | { error: string } {
  if (typeof value !== "string") return { error: PHOTO_NOTE_LONG };
  if (/[\r\n]/.test(value)) return { error: PHOTO_NOTE_LONG };
  const trimmed = value.replace(/\s+/g, " ").trim();
  // The field's placeholder is an example, not a note. An empty field stays empty.
  const note = trimmed === PHOTO_NOTE_PLACEHOLDER ? "" : trimmed;
  if (Array.from(note).length > PHOTO_NOTE_MAX) return { error: PHOTO_NOTE_LONG };
  return { note };
}

export function photoStartIdea(note: string): { title: string; hook: string; why: string; source: string } {
  const clean = note.trim();
  return {
    title: clip(clean, 120) || PHOTO_START_HOOK,
    hook: clip(clean, 280) || PHOTO_START_HOOK,
    why: PHOTO_START_WHY,
    source: PHOTO_START_SOURCE,
  };
}

export function buildPhotoStartBrief(input: {
  ideaId: string;
  note: string;
  handles: readonly BriefHandle[];
  photo: UserPhotoChoice;
  tones: readonly string[];
}): CreativeBrief {
  const note = input.note.trim();
  const idea = photoStartIdea(note);
  const tones = input.tones.length > 0 ? [...input.tones] : [FALLBACK_TONE];
  return {
    idea: {
      id: input.ideaId,
      title: idea.title,
      hook: idea.hook,
      why: idea.why,
      source: idea.source,
      remix: "",
    },
    inspiration: { note, items: [] },
    handles: input.handles.map((handle) => ({
      id: handle.id,
      name: handle.name,
      platform: handle.platform,
      learnedStyle: displayLearnedStyle(handle.learnedStyle),
      wordsToAvoid: handle.wordsToAvoid.map((word) => word.trim()).filter(Boolean),
    })),
    tones,
    postType: SUGGESTED_POST_TYPE,
    look: SUGGESTED_LOOK,
    goal: "",
    takeaway: "",
    mustInclude: note,
    callToAction: "",
    timing: "",
    angle: "",
    keyMessage: note,
    visualConcept: "",
    pictureDirection: "",
    imagePrompt: "",
    imageAspectRatio: "",
    ownPhoto: null,
    variations: 1,
    logos: null,
    pictureSource: "user_photo",
    userPhoto: input.photo,
  };
}
