import { expect, test, vi } from "vitest";
import { GatewayError, SpendCapError, type GenerateRequest, type GenerateResult } from "@/lib/ai/gateway";
import { imageFromBytes, runTestEdits } from "@/lib/test-edits";
import { editModelLabel } from "@/lib/ai/image-edit";
import {
  TEST_EDITS_DENIED,
  editFixtureEnabled,
  editPrompt,
  fixtureTiles,
  mediaTypeForPicture,
  noteProblem,
  parseSourceId,
  quoteTotalLabel,
} from "@/lib/test-edits-view";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function reply(modelId: string): GenerateResult {
  return {
    generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    modelId,
    reply: "Image ready.",
    inputTokens: 4,
    outputTokens: 0,
    imageCount: 1,
    costUsd: 0.02,
    images: ["data:image/png;base64,aaaa"],
    editSwitched: false,
  };
}

test("a note becomes an edit instruction and a bad note is refused", () => {
  expect(noteProblem("")).toBe("Write a short note first.");
  expect(noteProblem("  make the jar blue  ")).toBe("");
  expect(noteProblem("x".repeat(501))).toMatch(/500/);
  expect(editPrompt("make the jar blue")).toContain("make the jar blue");
  expect(editPrompt("make the jar blue")).toContain("Keep the rest of the picture the same.");
});

test("a picture id and the file bytes are checked before an edit", () => {
  expect(parseSourceId("draft:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")).toEqual({
    kind: "draft",
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  });
  expect(parseSourceId("picture:not-an-id")).toBeNull();
  expect(parseSourceId("../secret")).toBeNull();
  expect(mediaTypeForPicture(png, "")).toBe("image/png");
  const ready = imageFromBytes(png, "");
  expect("image" in ready && ready.image.mediaType).toBe("image/png");
  const empty = imageFromBytes(new Uint8Array(), "");
  const huge = imageFromBytes(new Uint8Array(4 * 1024 * 1024 + 1), "image/png");
  const odd = imageFromBytes(new Uint8Array([1, 2, 3, 4]), "text/plain");
  expect("error" in empty && empty.error).toMatch(/picture/i);
  expect("error" in huge && huge.error).toMatch(/4 MB/);
  expect("error" in odd && odd.error).toMatch(/PNG, JPEG, or WebP/);
});

test("the canned edit page is off in production and on only for the test flag", () => {
  expect(editFixtureEnabled("production", "1")).toBe(false);
  expect(editFixtureEnabled("development", undefined)).toBe(false);
  expect(editFixtureEnabled("development", "1")).toBe(true);
  expect(fixtureTiles().map((tile) => tile.label)).toEqual(["FLUX 3.1 Image", "GPT Image 2.6 Sunburst"]);
  expect(fixtureTiles().map((tile) => tile.modelId).join(" ")).not.toContain("mai-image");
});

test("a non-owner is refused before any model call", async () => {
  const generateImpl = vi.fn();
  const result = await runTestEdits({
    isAdmin: false,
    workspaceId,
    userId,
    note: "make the jar blue",
    image: { mediaType: "image/png", base64: png.toString("base64") },
    generateImpl,
  });
  expect(result).toEqual({ error: TEST_EDITS_DENIED, tiles: [] });
  expect(generateImpl).not.toHaveBeenCalled();
});

test("one edit runs per model, a cap block does not call the provider, and the other models still run", async () => {
  const seen: GenerateRequest[] = [];
  const generateImpl = vi.fn(async (request: GenerateRequest) => {
    seen.push(request);
    if (request.qualityTier === "draft") {
      throw new SpendCapError("This call could cost up to $0.013 and $0.01 is left this month.");
    }
    return reply("openai/gpt-image-2.6-sunburst");
  });
  const image = { mediaType: "image/png" as const, base64: png.toString("base64") };
  const result = await runTestEdits({
    isAdmin: true,
    workspaceId,
    userId,
    note: "make the jar blue",
    image,
    generateImpl,
  });
  expect(seen.map((request) => request.qualityTier)).toEqual(["draft", "best"]);
  for (const request of seen) {
    expect(request.assetType).toBe("image");
    expect(request.retryImageFallback).toBe(false);
    expect(request.images).toEqual([image]);
    expect(request.prompt).toContain("make the jar blue");
    expect(request.prompt).not.toContain(image.base64);
  }
  expect(result.error).toBe("");
  expect(result.tiles.map((tile) => tile.modelId)).toEqual([
    "black-forest-labs/flux-3-1-image",
    "openai/gpt-image-2.6-sunburst",
  ]);
  expect(result.tiles.map((tile) => tile.label)).toEqual([
    editModelLabel("black-forest-labs/flux-3-1-image"),
    editModelLabel("openai/gpt-image-2.6-sunburst"),
  ]);
  expect(result.tiles[0]?.refused).toBe(true);
  expect(result.tiles[0]?.error).toMatch(/\$0\.013/);
  expect(result.tiles[1]?.imageSrc).toContain("data:image/png");
  expect(result.tiles.map((tile) => tile.modelId).join(" ")).not.toContain("mai-image");
});

test("a refused tile shows Refused from exactly one call, and the label is the model that ran", async () => {
  const seen: GenerateRequest[] = [];
  const generateImpl = vi.fn(async (request: GenerateRequest) => {
    seen.push(request);
    if (request.qualityTier === "draft") {
      throw new GatewayError("black-forest-labs/flux-3-1-image declined this edit.", 422);
    }
    return reply("openai/gpt-image-2.6-sunburst");
  });
  const result = await runTestEdits({
    isAdmin: true,
    workspaceId,
    userId,
    note: "make the jar blue",
    image: { mediaType: "image/png", base64: png.toString("base64") },
    generateImpl,
  });
  expect(seen.filter((request) => request.qualityTier === "draft")).toHaveLength(1);
  expect(seen.filter((request) => request.qualityTier === "best")).toHaveLength(1);
  expect(seen.some((request) => request.qualityTier === "standard")).toBe(false);
  const refused = result.tiles[0];
  expect(refused?.refused).toBe(true);
  expect(refused?.error).toMatch(/declined this edit/);
  expect(refused?.label).toBe(editModelLabel("black-forest-labs/flux-3-1-image"));
  expect(refused?.modelId).toBe("black-forest-labs/flux-3-1-image");
  const ranAsGpt = result.tiles[1];
  expect(ranAsGpt?.label).toBe(editModelLabel(ranAsGpt?.modelId ?? ""));
  expect(ranAsGpt?.modelId).toBe("openai/gpt-image-2.6-sunburst");
});

test("a tile names the model that came back, not the model that was asked for", async () => {
  const generateImpl = vi.fn(async (request: GenerateRequest) =>
    reply(request.qualityTier === "draft" ? "openai/gpt-image-2.6-sunburst" : "black-forest-labs/flux-3-1-image"),
  );
  const result = await runTestEdits({
    isAdmin: true,
    workspaceId,
    userId,
    note: "make the jar blue",
    image: { mediaType: "image/png", base64: png.toString("base64") },
    generateImpl,
  });
  expect(result.tiles.map((tile) => tile.modelId)).toEqual([
    "openai/gpt-image-2.6-sunburst",
    "black-forest-labs/flux-3-1-image",
  ]);
  expect(result.tiles.map((tile) => tile.label)).toEqual([
    editModelLabel("openai/gpt-image-2.6-sunburst"),
    editModelLabel("black-forest-labs/flux-3-1-image"),
  ]);
  expect(generateImpl).toHaveBeenCalledTimes(2);
});

test("the fixture returns the editors and does not call a model", async () => {
  const generateImpl = vi.fn();
  const result = await runTestEdits({
    isAdmin: true,
    workspaceId,
    userId,
    note: "make the jar blue",
    image: { mediaType: "image/png", base64: png.toString("base64") },
    generateImpl,
    fixture: true,
  });
  expect(generateImpl).not.toHaveBeenCalled();
  expect(result.tiles).toHaveLength(2);
  expect(result.tiles.every((tile) => tile.imageSrc.startsWith("data:image/png;base64,"))).toBe(true);
  expect(quoteTotalLabel([
    { modelId: "a", label: "A", maxUsd: 0.166 },
    { modelId: "b", label: "B", maxUsd: 0.012968 },
  ])).toBe("$0.178968");
});
