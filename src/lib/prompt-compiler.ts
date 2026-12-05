// Builds the caption prompt for one handle from the brief. Plain code, no model call.
// Make the post will send one of these per handle. Kept-post captions are an input.
// No table of kept posts exists yet, so callers pass an empty list until one does.

import type { BriefHandle, CreativeBrief } from "@/lib/brief-schema";
import { captionNorm } from "@/lib/platform-norms";

/** Captions of this handle's kept posts. Pass at most two. Empty until those posts are stored. */
export type KeptPostExamples = readonly string[];

const EXAMPLE_COUNT = 2;
const EXAMPLE_MAX = 500;

function line(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function clip(value: string, max: number): string {
  return Array.from(value).slice(0, max).join("");
}

export function keptPostExamples(examples: KeptPostExamples): string[] {
  const kept: string[] = [];
  for (const example of examples) {
    if (typeof example !== "string") continue;
    const text = clip(line(example), EXAMPLE_MAX);
    if (!text) continue;
    kept.push(text);
    if (kept.length >= EXAMPLE_COUNT) break;
  }
  return kept;
}

export function compileCaptionPrompt(brief: CreativeBrief, handle: BriefHandle, examples: KeptPostExamples): string {
  const norm = captionNorm(handle.platform);
  const kept = keptPostExamples(examples);
  const lines = [
    `Write one caption for ${handle.name} on ${handle.platform}.`,
    `Length: at most ${norm.captionCharacters} characters.`,
    `Hashtags: ${norm.hashtags}`,
  ];
  if (norm.extra) lines.push(norm.extra);
  lines.push(
    "Structure: hook, then body, then payoff, then call to action.",
    `Tone: ${brief.tones.join(", ") || "none"}.`,
    `Learned style: ${line(handle.learnedStyle) || "plain and friendly"}.`,
    `Words to avoid: ${handle.wordsToAvoid.map(line).filter(Boolean).join(", ") || "none"}.`,
    `Must include: ${line(brief.mustInclude) || "nothing extra"}.`,
    `Angle: ${line(brief.angle) || "none"}.`,
    `Key message: ${line(brief.keyMessage) || "none"}.`,
    `Call to action: ${line(brief.callToAction) || "none"}.`,
    `Idea: ${line(brief.idea.title)}.`,
    `Opening hook: ${line(brief.idea.hook)}.`,
  );
  if (kept.length > 0) {
    lines.push("Examples of kept posts:");
    kept.forEach((example, index) => lines.push(`${index + 1}. ${example}`));
  }
  return lines.join("\n");
}
