// Wording for making a post and reviewing the draft. Safe to import from the browser.

import { POST_CAP_MESSAGE } from "@/lib/brief-view";
import type { LogoCorner } from "@/lib/logo-copy";
import type { PhotoAdjustments } from "@/lib/photo-adjust";
import type { TextLayer } from "@/lib/picture-text";
import { captionNorm } from "@/lib/platform-norms";
import { formatUsd } from "@/lib/workspace-choice";

export { POST_CAP_MESSAGE };

export const POST_CAP_OFF_MESSAGE = "This workspace's monthly cap is $0, so the post can't be made.";
export const POST_MIGRATION_MESSAGE =
  "Making the post isn't available yet. The latest database update still needs to be run.";
export const POST_SAVE_MESSAGE = "Couldn't save that. Try again.";
export const POST_LOAD_MESSAGE = "We couldn't load the draft.";
export const NO_BRIEF_MESSAGE = "Check the brief first.";
export const NO_IMAGE_PROMPT_MESSAGE = "The picture prompt isn't written yet.";
export const CAPTION_PROVIDER_MESSAGE = "The caption didn't come back. Try again in a moment.";
export const IMAGE_PROVIDER_MESSAGE = "The picture didn't come back. Try again in a moment.";
export const CAPTION_BAD_MESSAGE = "The model didn't return a caption we could use. Try again.";
export const CAPTION_MODERATION_MESSAGE = "The model declined the caption. Change the brief, then try again.";
export const PICTURE_MODERATION_MESSAGE =
  "The model declined the picture. Change the visual concept or the look, then try again.";
export const POST_TOO_BIG_MESSAGE = "That's too long for one caption. Shorten the brief, then try again.";
export const PICTURE_FORMAT_MESSAGE = "The picture came back in a format we can't store. Try again.";
export const COST_UNLOGGED_MESSAGE =
  "The post was made, but a cost could not be written down. It may not count toward this month's cap yet.";
export const GENERATING_TITLE = "Writing captions and making the image…";
export const GENERATING_HINT = "Usually 20 to 40 seconds.";
export const NOTHING_POSTED = "Nothing is posted. Copy the caption and save the picture yourself.";
export const COPY_CAPTION = "Copy caption";
export const COPY_HASHTAGS = "Copy hashtags";
export const COPY_ALT_TEXT = "Copy alt text";
export const COPY_CAPTION_TOAST = "Caption copied";
export const COPY_HASHTAGS_TOAST = "Hashtags copied";
export const COPY_ALT_TOAST = "Alt text copied";
export const COPY_FAILED = "Copy didn't work in this browser. Select the caption and copy it yourself.";
export const POST_ON_X = "Post on X";
export const POST_ON_THREADS = "Post on Threads";
export const HOW_TO_POST_LABEL = "How to post";
export const SHARE_POST = "Share";
export const DOWNLOAD_PICTURE = "Download picture";
export const SHARE_TOAST = "Caption copied, paste it in the app.";
export const SHARE_CLIPBOARD_FAILED = "Couldn't copy the caption. Use Copy caption, then paste it in the app.";
export const SHARE_FAILED = "Sharing didn't open. Download the picture and use Copy caption.";
export const SHARE_PREPARE_FAILED = "The picture isn't ready to share. Refresh the page and try again.";
export const SHARE_PREPARING = "Getting the picture ready.";
export const CHANGE_BRIEF = "Change the brief";
export const FINISH_POST = "Finish the post";
export const REVIEW_DRAFT = "Review the draft";
export const REVIEW_PARTIAL = "Review what's ready";
export const OPEN_PICTURE = "Open picture";
export const PICTURE_LINK_MESSAGE = "The picture link needs a reload. Refresh this page.";
export const PARTIAL_MESSAGE = "Part of this post is still missing.";
export const NO_DRAFT_MESSAGE = "This brief doesn't have a draft yet.";
export const DRAFT_NOT_FOUND_MESSAGE = "That post isn't in this workspace.";
export const PROMPT_SENT = "Prompt sent";
export const PICTURE_PROMPT_SENT = "Prompt sent for the picture";
export const CAPTION_PROMPT_SENT = "Prompt sent for the caption";
export const PROMPT_NOT_SAVED = "The prompt for this piece wasn't saved.";
export const REOPENED_NOTE =
  "This is a saved post. Redo stays on this post and does not change the one you're writing now.";
export const BACK_TO_HISTORY = "Back to history";
export const MAKE_ONE = "Make the post";
export const MAKE_MANY = "Make the posts";
export const REDO_MISSING_MESSAGE = "That piece isn't ready to redo yet.";
export const REDO_IMAGE_TITLE = "Making a new image…";
export const REDO_CAPTION_TITLE = "Writing a new caption…";
export const REDO_BOTH_TITLE = "Writing a new caption and making the image…";
export const REDO_IMAGE_HINT = "The captions stay as they are. Alt text is rewritten from the new picture.";
export const REDO_CAPTION_HINT = "The picture and the other captions stay as they are.";
export const REDO_BOTH_HINT = "The caption is written first. The picture follows the first caption. Alt text is rewritten from the new picture.";
export const CAPTION_PICTURE_DRIFT = "This caption was rewritten, so the picture may no longer match it.";
export const PICTURE_NOTE_MAX = 300;
export const EDIT_PICTURE_TITLE = "Changing the picture…";
export const EDIT_PICTURE_HINT = "The caption stays as it is. Alt text is rewritten from the new picture.";
export const ALT_STALE_NOTE = "Alt text may be out of date.";
export const ALT_RETRY_TITLE = "Writing alt text…";
export const ALT_RETRY_FAILED = "Alt text didn't come back. Try again in a moment.";
export const PICTURE_NOTE_EMPTY = "Write a short note first.";

const VERSION_LETTERS = "ABCDE";

export type DraftProgress = "none" | "partial" | "ready";

export type PiecePrompt = {
  label: string;
  prompt: string;
};

// The exact text that was sent. An empty prompt is left out.
export function piecePrompts(calls: readonly { prompt: string }[]): PiecePrompt[] {
  const kept = calls.filter((call) => call.prompt.trim().length > 0);
  return kept.map((call, index) => ({
    label: kept.length > 1 ? `${PROMPT_SENT} ${index + 1}` : PROMPT_SENT,
    prompt: call.prompt,
  }));
}

export function pictureNoteProblem(note: string): string {
  const text = note.trim();
  if (!text) return PICTURE_NOTE_EMPTY;
  if (Array.from(text).length > PICTURE_NOTE_MAX) return `Notes are limited to ${PICTURE_NOTE_MAX} characters.`;
  return "";
}

export function notesEditLabel(usd: number | null): string | null {
  if (!priced(usd)) return null;
  return `Change with my notes · up to ${formatUpTo(usd)}`;
}

export function preciseEditLabel(usd: number | null): string | null {
  if (!priced(usd)) return null;
  return `Precise edit · up to ${formatUpTo(usd)}`;
}

export function pictureVersionLabel(index: number, count: number): string {
  const shown = index + 1;
  const total = count > 0 ? count : 1;
  return `Version ${shown} of ${total}`;
}

export type PlacedLogoView = {
  key: string;
  name: string;
  corner: LogoCorner;
  sizePercent: number;
  marginPercent: number;
  x: number;
  y: number;
  width: number;
  height: number;
  imageUrl: string;
  lowContrast: boolean;
};

export type PictureVersionView = {
  id: string;
  imageUrl: string | null;
  modelId: string;
  prompts: PiecePrompt[];
  switchNote: string;
  versionNote: string;
  // Which uploaded photos, and which choice, this picture version used.
  photoNote: string;
  // Empty on the first picture, which still uses the caption's alt text.
  altText: string;
  altStale: boolean;
  logoNote?: string;
  logoOverlayFailed?: boolean;
  // Present when this version has logos the person can move. The clean picture
  // is the one under the logos. The finished picture is imageUrl.
  logos?: PlacedLogoView[];
  textLayers?: TextLayer[];
  adjustments?: PhotoAdjustments;
  // Signed link to the untouched shrunk photo, used only for the live preview.
  adjustBaseUrl?: string | null;
  cleanImageUrl?: string | null;
  // ai is the default, including pictures made before this field existed.
  source?: "ai" | "user_photo";
};

export type DraftCaptionView = {
  handleId: string;
  handleName: string;
  platform: string;
  caption: string;
  hashtags: string[];
  altText: string;
  limit: number;
  prompts: PiecePrompt[];
};

export type DraftVariantView = {
  draftId: string;
  variant: number;
  label: string;
  status: "partial" | "ready";
  hasImage: boolean;
  imageUrl: string | null;
  // The one picture's shape, the same frame for every handle on this version.
  ratio: string;
  imagePrompts: PiecePrompt[];
  // Null until someone picks Use this version, and after that version is gone.
  // The screen then shows the newest picture.
  chosenPictureId: string | null;
  pictures: PictureVersionView[];
  captions: DraftCaptionView[];
  // True after a caption redo that is newer than the picture on this version.
  captionAhead: boolean;
  // Set when the photo clearly does not fit the idea and the person has not chosen yet.
  photoFit?: { note: string; costHeading: string | null } | null;
};

export type DraftView = {
  // Set when this screen is one saved post. Empty on /draft, which is the latest.
  draftId: string;
  hook: string;
  notice: string;
  canFinish: boolean;
  pictureNote: string;
  captionRedoLabel: string | null;
  imageRedoLabel: string | null;
  notesEditLabel: string | null;
  preciseEditLabel: string | null;
  redoBothLabel: string;
  altRewriteLabel: string;
  variants: DraftVariantView[];
};

function micros(amount: number): number {
  return Math.round(amount * 1_000_000);
}

function priced(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0;
}

// A whole-cent ceiling stays at two decimals. A fraction of a cent, such as
// the cheap rewrite added to the picture, is shown so the button is not low.
function formatUpTo(amount: number): string {
  const value = micros(amount);
  if (value % 10_000 === 0) return formatUsd(value / 1_000_000);
  return `$${(value / 1_000_000).toFixed(3)}`;
}

export function addUsd(left: number, right: number): number {
  return (micros(left) + micros(right)) / 1_000_000;
}

// The picture button prices the image, the cheap rewrite, and the cheap
// alt-text read. Both extra calls use the same text row, so the ceiling is
// added twice. A missing rewrite ceiling leaves the image price.
export function pictureRedoUsd(imageUsd: number | null, rewriteUsd: number | null): number | null {
  if (!priced(imageUsd)) return null;
  if (!priced(rewriteUsd)) return imageUsd;
  return addUsd(addUsd(imageUsd, rewriteUsd), rewriteUsd);
}

// The price on the button is that model row's ceiling, before the click.
export function redoControlLabel(piece: "image" | "caption", usd: number | null): string | null {
  if (!priced(usd)) return null;
  const name = piece === "image" ? "Redo image" : "Redo caption";
  const shown = piece === "image" ? formatUpTo(usd) : formatUsd(usd);
  return `${name} · up to ${shown}`;
}

export function redoBothLabel(captionUsd: number | null, imageUsd: number | null, rewriteUsd = 0): string {
  if (!priced(captionUsd) || !priced(imageUsd) || !priced(rewriteUsd)) return "Redo both";
  // The rewrite ceiling is also the alt-text read. Both are charged on this button.
  const extra = rewriteUsd > 0 ? addUsd(rewriteUsd, rewriteUsd) : 0;
  const total = (micros(captionUsd) + micros(imageUsd) + micros(extra)) / 1_000_000;
  const shown = rewriteUsd > 0 ? formatUpTo(total) : formatUsd(total);
  return `Redo both · up to ${shown}`;
}

export function altRewriteLabel(usd: number | null): string {
  if (!priced(usd) || usd <= 0) return "Rewrite alt text";
  return `Rewrite alt text · up to ${formatUpTo(usd)}`;
}

// A picture version with its own sentence wins. The first picture has none,
// so the caption's alt text stays on screen.
export function altForPicture(version: { altText: string } | null | undefined, captionAlt: string): string {
  const own = version?.altText.trim() ?? "";
  return own || captionAlt;
}

// A caption redo with no later picture means the picture may no longer match.
// Equal times count as caught up, so a picture saved with the caption does not warn.
export function captionIsAhead(latestCaptionRedoAt: string, latestPictureRedoAt: string): boolean {
  const captionAt = latestCaptionRedoAt.trim();
  if (!captionAt) return false;
  const pictureAt = latestPictureRedoAt.trim();
  if (!pictureAt) return true;
  return captionAt > pictureAt;
}

export function versionLabel(variant: number): string {
  const letter = VERSION_LETTERS[variant - 1];
  return letter ? `Version ${letter}` : `Version ${variant}`;
}

export function makeButtonLabel(variations: number): string {
  return variations > 1 ? MAKE_MANY : MAKE_ONE;
}

// none: nothing stored for this brief version.
// partial: a caption or a picture is still missing, including a version not started.
// ready: every version has its captions and its picture.
const HIDDEN_CAPTION_LINE = /^(altText|alt text|onImageText|on-image text|subject|main subject)\s*:/i;

// YouTube Shorts posts a title and asks for no hashtags. Every other platform
// posts the hashtags with the caption, and they count toward the limit.
export function platformPostsHashtags(platform: string): boolean {
  return !captionNorm(platform).hashtags.startsWith("Do not use hashtags");
}

// The words that belong in the caption box. A photo reply can echo the brief,
// alt text, and the hidden picture fields after the post. Those are not posted.
export function captionBody(caption: string): string {
  let text = caption.replace(/\r\n/g, "\n").trim();
  const briefAt = text.indexOf("\nFollow this brief:");
  if (briefAt >= 0) text = text.slice(0, briefAt).trim();
  const jsonAt = text.search(/\n\{[\s\S]*"(?:altText|onImageText|hashtags)"[\s\S]*\}\s*$/);
  if (jsonAt >= 0) text = text.slice(0, jsonAt).trim();
  const lines = text.split("\n");
  while (lines.length > 0) {
    const last = lines[lines.length - 1]?.trim() ?? "";
    if (last === "" || HIDDEN_CAPTION_LINE.test(last)) {
      lines.pop();
      continue;
    }
    const words = last.split(/\s+/).filter(Boolean);
    if (words.length > 0 && words.every((word) => word.startsWith("#"))) {
      lines.pop();
      continue;
    }
    break;
  }
  return lines.join("\n").trim();
}

// The string the counter measures. Share, Post on X, and Post on Threads prefill this.
// Copy caption is the caption alone; hashtags are copied on their own.
export function postedCaptionText(platform: string, caption: string, hashtags: readonly string[]): string {
  const body = caption.replace(/\r\n/g, "\n").trim();
  if (!platformPostsHashtags(platform)) return body;
  const tags = hashtags.map((tag) => tag.trim()).filter((tag) => tag.startsWith("#"));
  if (tags.length === 0) return body;
  return body ? `${body}\n\n${tags.join(" ")}` : tags.join(" ");
}

export function draftProgress(
  variations: number,
  variants: readonly { status: string }[],
): DraftProgress {
  if (variants.length === 0) return "none";
  const expected = Number.isInteger(variations) && variations > 0 ? variations : 1;
  if (variants.length < expected) return "partial";
  if (variants.some((variant) => variant.status !== "ready")) return "partial";
  return "ready";
}
