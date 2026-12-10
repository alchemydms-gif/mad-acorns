import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import { HOW_TO_SHOT, HOW_TO_TOPICS, howToImageSrcs, howToPieces } from "./how-to";
import { CONSENT_LABEL, LIKENESS_OPTION } from "./reference-photos";

const requiredLabels = [
  "Email me a sign-in link",
  "Which workspace?",
  "Handles",
  "Add handle",
  "Learn from these",
  "Words to avoid",
  "Add logo",
  "What's on your mind?",
  "Show me ideas",
  "I've got nothing, inspire me",
  "Start from my photo",
  "Use this",
  "Skip to the brief",
  "Check the brief",
  "Make the post",
  "Make an AI picture",
  "Use my photo",
  "Change with my notes",
  "Precise edit",
  "Back to my original photo",
  "Adjust photo",
  "Save adjustments",
  "Add text",
  "Move logo",
  "Use this version",
  "Hashtags",
  "Alt text",
  "Redo caption",
  "Redo both",
  "Nothing is posted.",
  "Share",
  "Copy caption",
  "Copy hashtags",
  "Copy alt text",
  "Post on X",
  "Post on Threads",
  "How to post",
  "Download picture",
  "Maximum cost",
  "This would go over the monthly budget. Ask Dave to raise the cap.",
  "Continue your last draft",
  "History",
  "Open in draft",
  "Ask Dave",
];

test("topics are the family flow, with anchors, steps, and balanced labels", () => {
  expect(HOW_TO_TOPICS.map((topic) => topic.id)).toEqual([
    "getting-started",
    "setting-up-a-handle",
    "making-a-new-post",
    "the-picture",
    "captions",
    "posting-it",
    "costs",
    "drafts-and-history",
    "getting-help",
  ]);
  const ids = new Set<string>();
  const prose = HOW_TO_TOPICS.flatMap((topic) => topic.steps).join("\n");
  for (const topic of HOW_TO_TOPICS) {
    expect(topic.id).toMatch(/^[a-z0-9-]+$/);
    expect(ids.has(topic.id)).toBe(false);
    ids.add(topic.id);
    expect(topic.title.length).toBeGreaterThan(0);
    expect(topic.steps.length).toBeGreaterThan(0);
    for (const step of topic.steps) {
      expect(step.length).toBeGreaterThan(0);
      expect((step.match(/\*\*/g) ?? []).length % 2).toBe(0);
      expect(howToPieces(step).some((piece) => piece.text.length > 0)).toBe(true);
    }
  }
  for (const label of requiredLabels) expect(prose).toContain(label);
  const started = HOW_TO_TOPICS.find((topic) => topic.id === "getting-started");
  const picture = HOW_TO_TOPICS.find((topic) => topic.id === "the-picture");
  const privacy =
    "Your words and photos are sent to AI services to write captions and make or edit pictures. Only upload photos of people who are OK with that.";
  expect(started?.steps.join("\n")).toContain(privacy);
  expect(picture?.steps.join("\n")).toContain("Only upload photos of people who are OK with that.");
  expect(picture?.steps.join("\n")).toContain(LIKENESS_OPTION);
  expect(picture?.steps.join("\n")).toContain(CONSENT_LABEL);
});

test("label markers become bold pieces and plain text stays plain", () => {
  expect(howToPieces("Tap **Share** to send it.")).toEqual([
    { kind: "text", text: "Tap " },
    { kind: "label", text: "Share" },
    { kind: "text", text: " to send it." },
  ]);
  expect(howToPieces("Ask Dave.")).toEqual([{ kind: "text", text: "Ask Dave." }]);
  expect(howToPieces("A **broken marker")).toEqual([{ kind: "text", text: "A **broken marker" }]);
});

test("every screenshot is a small phone image with alt text", async () => {
  const srcs = howToImageSrcs();
  expect(new Set(srcs).size).toBe(srcs.length);
  const folder = join(process.cwd(), "public/how-to");
  const files = readdirSync(folder).filter((name) => name.endsWith(".webp"));
  expect(files.sort()).toEqual(srcs.map((src) => src.slice("/how-to/".length)).sort());
  let total = 0;
  for (const topic of HOW_TO_TOPICS) {
    for (const item of topic.images) {
      expect(item.alt.trim().length).toBeGreaterThan(12);
      expect(item.caption.trim().length).toBeGreaterThan(0);
      expect(item.src.startsWith("/how-to/")).toBe(true);
      expect(item.src.endsWith(".webp")).toBe(true);
      const path = join(process.cwd(), "public", item.src);
      const bytes = readFileSync(path);
      total += statSync(path).size;
      const meta = await sharp(bytes).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.width).toBe(HOW_TO_SHOT.width);
      expect(meta.height).toBe(HOW_TO_SHOT.height);
      expect(item.width).toBe(HOW_TO_SHOT.width);
      expect(item.height).toBe(HOW_TO_SHOT.height);
    }
  }
  expect(total).toBeLessThan(2_000_000);
});
