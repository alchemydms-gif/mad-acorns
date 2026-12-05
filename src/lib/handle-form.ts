// Checks and sentences for the Handles screen.
// Limits and wording come from the handle helpers. This file does not save anything.

import {
  DUPLICATE_HANDLE_MESSAGE,
  HandleDataError,
  parseAudience,
  parseDefaultTones,
  parseExamples,
  parseHandleName,
  parseLearnedSummary,
  parseWordsToAvoid,
} from "@/lib/handles";
import { parseScreenshotByteLength, parseScreenshotContentType } from "@/lib/handle-screenshots";

export const EMPTY_LEARNED_STYLE =
  "Nothing yet, and that's fine. It learns from the posts you keep, or from a few examples below.";

export const EMPTY_HANDLE_NAME = "Type the handle or page name first.";
export const EMPTY_AVOID_WORD = "Type a word first.";
export const DUPLICATE_AVOID_WORD = "That word is already on the list.";

export type HandleField =
  | "name"
  | "platform"
  | "form"
  | "learnedSummary"
  | "examples"
  | "audience"
  | "defaultTones"
  | "wordsToAvoid"
  | "file"
  | "learn";

export type ProfileField = "learnedSummary" | "examples" | "audience" | "defaultTones" | "wordsToAvoid";

export type HandleActionState = {
  error?: string;
  field?: HandleField;
  saved?: boolean;
  learned?: {
    summary: string;
    examples: string;
    learnedFrom: string;
    lastLearnedAt: string;
    notice: string;
  };
};

export const emptyHandleAction: HandleActionState = {};

export type ProfileInput = {
  learnedSummary?: string;
  examples: string;
  audience: string;
  defaultTones: readonly string[];
  wordsToAvoid: readonly string[];
};

const profileOrder: readonly ProfileField[] = [
  "learnedSummary",
  "examples",
  "audience",
  "defaultTones",
  "wordsToAvoid",
];

export function learnedStyleNote(keptPostCount: number, hasExamples: boolean): string {
  const posts = keptPostCount === 1 ? "1 post" : `${keptPostCount} posts`;
  const examples = hasExamples ? " and your examples" : "";
  return `From ${posts} you kept${examples}. It updates as you keep more. Fix anything that's off.`;
}

export function handleActionMessage(error: unknown): string {
  if (error instanceof HandleDataError) return error.message;
  return "Couldn't save that. Try again.";
}

export function nameProblem(name: string): string | null {
  if (name.trim().length === 0) return EMPTY_HANDLE_NAME;
  try {
    parseHandleName(name);
    return null;
  } catch (error) {
    return handleActionMessage(error);
  }
}

export function avoidWordProblem(word: string, existing: readonly string[]): string | null {
  if (word.trim().length === 0) return EMPTY_AVOID_WORD;
  const trimmed = word.trim();
  if (existing.some((item) => item === trimmed)) return DUPLICATE_AVOID_WORD;
  try {
    parseWordsToAvoid([...existing, word]);
    return null;
  } catch (error) {
    return handleActionMessage(error);
  }
}

export function screenshotFileProblem(type: string, byteLength: number): string | null {
  try {
    parseScreenshotContentType(type);
    parseScreenshotByteLength(byteLength);
    return null;
  } catch (error) {
    return handleActionMessage(error);
  }
}

export function firstProfileProblem(
  input: ProfileInput,
): { field: ProfileField; error: string } | null {
  const problems: Partial<Record<ProfileField, string>> = {};
  const check = (field: ProfileField, run: () => void) => {
    try {
      run();
    } catch (error) {
      problems[field] = handleActionMessage(error);
    }
  };
  if (input.learnedSummary !== undefined) {
    check("learnedSummary", () => parseLearnedSummary(input.learnedSummary ?? ""));
  }
  check("examples", () => parseExamples(input.examples));
  check("audience", () => parseAudience(input.audience));
  check("defaultTones", () => parseDefaultTones(input.defaultTones));
  check("wordsToAvoid", () => parseWordsToAvoid(input.wordsToAvoid));
  for (const field of profileOrder) {
    const error = problems[field];
    if (error) return { field, error };
  }
  return null;
}

export function labelSaveField(error: unknown): HandleField {
  const message = handleActionMessage(error);
  if (message === DUPLICATE_HANDLE_MESSAGE) return "form";
  if (message === "Unknown platform.") return "platform";
  return "name";
}
