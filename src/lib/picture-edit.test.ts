import { expect, test } from "vitest";
import { GatewayError, SpendCapError, type GenerateRequest, type GenerateResult } from "@/lib/ai/gateway";
import { ceilingMicros, pictureEditPrompt, resolvePicturePath, runPictureEdit, shouldRetryNotesEdit } from "@/lib/picture-edit";
import { notesEditLabel, pictureNoteProblem, preciseEditLabel } from "@/lib/post-view";

const flux = "black-forest-labs/flux-3-1-image";
const gpt = "openai/gpt-image-2.6-sunburst";
const mai = "microsoft/mai-image-2.7";
const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const photo = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function imageResult(modelId: string): GenerateResult {
  return {
    generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    modelId,
    reply: "Image ready.",
    inputTokens: 4,
    outputTokens: 0,
    imageCount: 1,
    costUsd: 0.01,
    images: ["data:image/png;base64,aaaa"],
  };
}

test("the note is the edit instruction, with one aspect line and no picture bytes", () => {
  expect(pictureNoteProblem("")).toMatch(/note/i);
  expect(pictureNoteProblem("x".repeat(301))).toMatch(/300/);
  expect(pictureNoteProblem("make the jar blue")).toBe("");
  const prompt = pictureEditPrompt("make the jar blue", "4:5");
  expect(prompt).toContain("make the jar blue");
  expect(prompt.match(/Aspect ratio:/g)).toHaveLength(1);
  expect(prompt).toContain("Aspect ratio: 4:5");
  expect(prompt).not.toContain(photo);
});

test("button prices add the real edit ceilings", () => {
  const fluxMicros = ceilingMicros(0.009375, flux);
  const gptMicros = ceilingMicros(0.15, gpt);
  expect(fluxMicros).toBe(12_968);
  expect(gptMicros).toBe(166_000);
  expect(notesEditLabel((fluxMicros + gptMicros) / 1_000_000)).toBe("Change with my notes · up to $0.179");
  expect(preciseEditLabel(gptMicros / 1_000_000)).toBe("Precise edit · up to $0.166");
  const altMicros = 1_140;
  expect(notesEditLabel((fluxMicros + gptMicros + altMicros) / 1_000_000)).toBe("Change with my notes · up to $0.180");
  expect(preciseEditLabel((gptMicros + altMicros) / 1_000_000)).toBe("Precise edit · up to $0.167");
});

test("notes uses FLUX even when the original was GPT Image or MAI, and precise uses GPT Image", async () => {
  for (const original of [gpt, mai, flux]) {
    const sent: GenerateRequest[] = [];
    const notes = await runPictureEdit({
      workspaceId,
      userId,
      note: "make the jar blue",
      ratio: "4:5",
      image: { mediaType: "image/png", base64: photo },
      mode: "notes",
      generateImpl: async (request) => {
        sent.push(request);
        return imageResult(flux);
      },
    });
    expect(notes.ok).toBe(true);
    expect(sent.at(-1)?.qualityTier).toBe("draft");
    expect(sent.at(-1)?.retryImageFallback).toBe(false);
    expect(sent.at(-1)?.imageAspectRatio).toBe("4:5");
    expect(sent.at(-1)?.prompt).not.toContain(original);
    expect(sent.at(-1)?.prompt).not.toContain(photo);
  }
  const preciseSent: GenerateRequest[] = [];
  await runPictureEdit({
    workspaceId,
    userId,
    note: "keep the faces put",
    ratio: "4:5",
    image: { mediaType: "image/png", base64: photo },
    mode: "precise",
    generateImpl: async (request) => {
      preciseSent.push(request);
      return imageResult(gpt);
    },
  });
  expect(preciseSent).toHaveLength(1);
  expect(preciseSent[0]?.qualityTier).toBe("best");
  expect(preciseSent[0]?.retryImageFallback).toBe(false);
});

test("a FLUX refusal retries GPT Image once and does not try a third model", async () => {
  const sent: GenerateRequest[] = [];
  const run = await runPictureEdit({
    workspaceId,
    userId,
    note: "make the swimsuit navy",
    ratio: "4:5",
    image: { mediaType: "image/png", base64: photo },
    mode: "notes",
    generateImpl: async (request) => {
      sent.push(request);
      if (request.qualityTier === "draft") throw new GatewayError("FLUX declined this edit.", 422);
      if (sent.length > 2) throw new Error("third call");
      return imageResult(gpt);
    },
  });
  expect(sent.map((request) => request.qualityTier)).toEqual(["draft", "best"]);
  expect(sent.every((request) => request.retryImageFallback === false)).toBe(true);
  expect(JSON.stringify(sent)).not.toContain(mai);
  expect(run.ok).toBe(true);
  if (run.ok) {
    expect(run.calls.at(-1)?.modelId).toBe(gpt);
    expect(run.calls.at(-1)?.fallbackFromModelId).toBe(flux);
    expect(run.calls.some((call) => call.prompt.includes(photo))).toBe(false);
  }
});

test("a precise edit does not call FLUX, and a cap block is not retried", async () => {
  const precise: GenerateRequest[] = [];
  const failed = await runPictureEdit({
    workspaceId,
    userId,
    note: "keep the faces put",
    ratio: "1:1",
    image: { mediaType: "image/png", base64: photo },
    mode: "precise",
    generateImpl: async (request) => {
      precise.push(request);
      throw new GatewayError("GPT Image declined this edit.", 422);
    },
  });
  expect(precise).toHaveLength(1);
  expect(precise[0]?.qualityTier).toBe("best");
  expect(failed.ok).toBe(false);

  const capped: GenerateRequest[] = [];
  const blocked = await runPictureEdit({
    workspaceId,
    userId,
    note: "make the jar blue",
    ratio: "4:5",
    image: { mediaType: "image/png", base64: photo },
    mode: "notes",
    generateImpl: async (request) => {
      capped.push(request);
      throw new SpendCapError("This call could cost up to $0.013 and $0.00 is left this month.");
    },
  });
  expect(shouldRetryNotesEdit(new SpendCapError("cap"))).toBe(false);
  expect(capped).toHaveLength(1);
  expect(capped[0]?.qualityTier).toBe("draft");
  expect(blocked.ok).toBe(false);
});

test("an earlier picture stays selectable", () => {
  const original = "workspace/draft/picture.png";
  const later = { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", path: "workspace/draft/second.png", createdAt: "2026-12-07T01:00:00Z" };
  const third = { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", path: "workspace/draft/third.png", createdAt: "2026-12-07T02:00:00Z" };
  expect(resolvePicturePath(original, [third, later], "original")).toBe(original);
  expect(resolvePicturePath(original, [third, later], later.id)).toBe(later.path);
  expect(resolvePicturePath(original, [third, later], "")).toBe(third.path);
  expect(resolvePicturePath(original, [later], "not-a-picture")).toBeNull();
});
