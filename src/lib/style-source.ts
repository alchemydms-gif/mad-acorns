// Turns pasted posts and screenshots into one style-learning request, and
// turns the model's reply into the short summary stored on the handle.
// No network, no keys, and no Storage. The server module calls the gateway.

export const EXAMPLE_LIMIT = 6;
export const EXAMPLE_CHARS = 400;
export const SCREENSHOT_LIMIT = 2;
// text/standard allows 8000 prompt characters before its output reservation.
// The gateway counts each screenshot as 1600 of those characters.
export const STYLE_PROMPT_BUDGET = 8000;
export const STYLE_IMAGE_TOKENS = 1600;
// The model is asked for about 150 characters. This is the safety cap above that.
export const FIELD_CHAR_MAX = 200;
// handles.learned_summary allows 2000 characters
// (handles_learned_summary_length and LEARNED_SUMMARY_MAX).
export const SUMMARY_MAX = 1200;

export const NO_EXAMPLES_MESSAGE = "Paste a post or link, or add a screenshot, first.";
export const CEILING_MESSAGE =
  "That's too much for one style pass. Shorten the examples or remove a screenshot, then try again.";
export const REFUSAL_MESSAGE =
  "The model declined these examples. Try different posts or screenshots, then learn again.";
export const FAILURE_MESSAGE = "The style didn't come back. Try again in a moment.";
export const BAD_REPLY_MESSAGE = "The model didn't return a style summary. Try again.";
export const CAP_MESSAGE = "This would go over the monthly budget. Ask Dave to raise the cap.";
export const CAP_OFF_MESSAGE = "This workspace's monthly cap is $0, so learning is turned off.";
export const SCREENSHOT_READ_MESSAGE = "Couldn't open a screenshot, so nothing was learned. Try again.";
export const UNKNOWN_WORKSPACE_MESSAGE = "Unknown workspace.";
export const UNKNOWN_HANDLE_MESSAGE = "No handle with that id.";
export const EXAMPLES_CHANGED =
  "These examples changed since MadAcorns last learned this style. Learn again to update the summary.";

const FIELD_MAX = {
  voice: FIELD_CHAR_MAX,
  typicalLength: FIELD_CHAR_MAX,
  emojiAndHashtags: FIELD_CHAR_MAX,
  structure: FIELD_CHAR_MAX,
  recurringPhrases: FIELD_CHAR_MAX,
  avoid: FIELD_CHAR_MAX,
} as const;

const INSTRUCTIONS = [
  "Describe this account's style from the example posts and any attached screenshots.",
  "Return JSON only, no markdown.",
  '{"voice":"","typicalLength":"","emojiAndHashtags":"","structure":"","recurringPhrases":"","avoid":""}',
  "Each field is one sentence of about 150 characters, or empty if the examples do not show it.",
  "voice is how it sounds. typicalLength is how long a post usually is.",
  "emojiAndHashtags is emoji and hashtag habits. structure is how a post is built.",
  "recurringPhrases are words that come back. avoid is what it does not do.",
  "Do not invent details. Do not write a new post.",
].join("\n");

export class StyleLearnError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StyleLearnError";
  }
}

export type StyleImage = {
  mediaType: "image/png" | "image/jpeg" | "image/webp";
  base64: string;
};

export type StyleRequest = {
  workspaceId: string;
  userId: string;
  assetType: "text";
  qualityTier: "standard";
  prompt: string;
  images?: StyleImage[];
};

type StyleShot = { id: string; createdAt: string };

export function clipText(value: string, max: number): string {
  return Array.from(value.replace(/\s+/g, " ").trim()).slice(0, max).join("");
}

const ELLIPSIS = "…";

// Shorten to max characters. Prefer the last sentence end that fits, otherwise
// the last whole word. The ellipsis counts toward max, and a word is never cut.
export function trimAtBoundary(value: string, max: number): string {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  const mark = Array.from(ELLIPSIS);
  if (max < mark.length) return "";
  const room = max - mark.length;
  return cutAt(chars, lastSentenceEnd(chars, room)) ?? cutAt(chars, lastWordEnd(chars, room)) ?? ELLIPSIS;
}

function cutAt(chars: readonly string[], end: number): string | null {
  if (end <= 0) return null;
  const body = chars.slice(0, end).join("").trimEnd();
  if (!body) return null;
  return body + ELLIPSIS;
}

function lastSentenceEnd(chars: readonly string[], room: number): number {
  let end = -1;
  const limit = Math.min(room, chars.length);
  for (let index = 0; index < limit; index += 1) {
    const ch = chars[index];
    if (ch !== "." && ch !== "!" && ch !== "?") continue;
    const next = chars[index + 1];
    if (next !== undefined && !/\s/.test(next)) continue;
    end = index + 1;
  }
  return end;
}

function lastWordEnd(chars: readonly string[], room: number): number {
  let end = -1;
  let index = 0;
  const limit = Math.min(room, chars.length);
  while (index < limit) {
    while (index < limit && /\s/.test(chars[index] ?? "")) index += 1;
    const start = index;
    while (index < chars.length && !/\s/.test(chars[index] ?? "")) index += 1;
    if (start >= limit) break;
    if (index > start && index <= room) end = index;
    else break;
  }
  return end;
}

export function pickStyleSources<T extends StyleShot>(
  examples: string,
  shots: readonly T[],
): { lines: string[]; shots: T[]; exampleTotal: number; screenshotTotal: number } {
  const lines = examples
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const ordered = [...shots].sort(
    (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  );
  return {
    lines: lines.slice(0, EXAMPLE_LIMIT).map((line) => clipText(line, EXAMPLE_CHARS)),
    shots: ordered.slice(-SCREENSHOT_LIMIT),
    exampleTotal: lines.length,
    screenshotTotal: shots.length,
  };
}

export function styleSourceKey(examples: string, screenshotIds: readonly string[]): string {
  const text = examples.replace(/\r\n/g, "\n").trim();
  const screenshots = [...new Set(screenshotIds.map((id) => id.trim().toLowerCase()).filter(Boolean))].sort();
  return JSON.stringify({ examples: text, screenshots });
}

export function examplesChangedSinceLearn(input: {
  lastLearnedAt: string | null;
  learnedFrom: string;
  examples: string;
  screenshotIds: readonly string[];
}): boolean {
  if (!input.lastLearnedAt) return false;
  return styleSourceKey(input.examples, input.screenshotIds) !== input.learnedFrom;
}

export function styleRequestSize(request: { prompt: string; images?: readonly unknown[] }): number {
  return request.prompt.length + (request.images?.length ?? 0) * STYLE_IMAGE_TOKENS;
}

export function buildStyleRequest(input: {
  workspaceId: string;
  userId: string;
  handleName: string;
  platform: string;
  lines: readonly string[];
  images: readonly StyleImage[];
}): StyleRequest {
  const posts = input.lines.length ? input.lines.map((line, index) => `${index + 1}. ${line}`).join("\n") : "none";
  const prompt = [
    INSTRUCTIONS,
    `Account: ${input.handleName} on ${input.platform}.`,
    `Example posts:\n${posts}`,
    `Screenshots attached: ${input.images.length}. Read them with the posts. Older first.`,
  ].join("\n");
  return {
    workspaceId: input.workspaceId,
    userId: input.userId,
    assetType: "text",
    qualityTier: "standard",
    prompt,
    ...(input.images.length > 0 ? { images: input.images.map((image) => ({ ...image })) } : {}),
  };
}

export function learnSuccessMessage(used: {
  lines: readonly unknown[];
  shots: readonly unknown[];
  exampleTotal: number;
  screenshotTotal: number;
}): string {
  const base = "Learned from your examples. Check the summary and fix anything off.";
  const notes: string[] = [];
  if (used.exampleTotal > used.lines.length) {
    notes.push(`the first ${used.lines.length} of ${used.exampleTotal} posts`);
  }
  if (used.screenshotTotal > used.shots.length) {
    notes.push(`the ${used.shots.length} newest of ${used.screenshotTotal} screenshots`);
  }
  if (notes.length === 0) return base;
  return `${base} This pass read ${notes.join(" and ")}.`;
}

export function parseStyleSummary(reply: string): string {
  const parsed = jsonValue(reply);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new StyleLearnError(BAD_REPLY_MESSAGE);
  }
  const row = parsed as Record<string, unknown>;
  const parts = [
    sentence("Voice", row.voice, FIELD_MAX.voice),
    sentence("Length", row.typicalLength, FIELD_MAX.typicalLength),
    sentence("Emoji and hashtags", row.emojiAndHashtags, FIELD_MAX.emojiAndHashtags),
    sentence("Structure", row.structure, FIELD_MAX.structure),
    sentence("Often says", row.recurringPhrases, FIELD_MAX.recurringPhrases),
    sentence("Avoid", row.avoid, FIELD_MAX.avoid),
  ].filter((part): part is string => Boolean(part));
  if (parts.length === 0) throw new StyleLearnError(BAD_REPLY_MESSAGE);
  return trimAtBoundary(`${parts.join(". ")}.`, SUMMARY_MAX);
}

function sentence(label: string, value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = trimAtBoundary(value.replace(/\s+/g, " ").trim().replace(/\.+$/, ""), max);
  if (!text) return null;
  return `${label}: ${text}`;
}

function jsonValue(reply: string): unknown {
  const fenced = reply.replace(/```(?:json)?/gi, "").trim();
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start < 0 || end <= start) throw new StyleLearnError(BAD_REPLY_MESSAGE);
  try {
    return JSON.parse(fenced.slice(start, end + 1));
  } catch {
    throw new StyleLearnError(BAD_REPLY_MESSAGE);
  }
}
