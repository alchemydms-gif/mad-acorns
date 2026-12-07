import { expect, test } from "vitest";
import { GatewayError, SpendCapError } from "@/lib/ai/gateway";
import { altHintFrom, buildAltTextRequest, describePicture, parseAltText } from "@/lib/alt-text";
import { altForPicture, altRewriteLabel, POST_CAP_MESSAGE } from "@/lib/post-view";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const photo = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const image = { mediaType: "image/png" as const, base64: photo };

test("the alt-text request is a short cheap read of the picture", () => {
  expect(altHintFrom("A jar on a ledge. Aspect ratio: 4:5")).toBe("A jar on a ledge.");
  const request = buildAltTextRequest({
    workspaceId,
    userId,
    image,
    hint: "make the jar blue\n\nAspect ratio: 4:5",
  });
  expect(request).toMatchObject({ assetType: "text", qualityTier: "draft" });
  expect(request.images).toEqual([image]);
  expect(request.prompt).toContain("Look at the attached picture");
  expect(request.prompt).toContain("someone who cannot see it");
  expect(request.prompt).toContain("make the jar blue");
  expect(request.prompt).not.toContain("Aspect ratio:");
  expect(request.prompt).not.toContain(photo);
  expect(request.prompt.length).toBeLessThan(2_000);
  expect(parseAltText("A blue glass jar of hot sauce on a wooden table.")).toBe(
    "A blue glass jar of hot sauce on a wooden table.",
  );
  expect(parseAltText('{"altText":"A blue jar."}')).toBe("A blue jar.");
  expect(parseAltText("Image of a blue jar on a table.")).toBe("a blue jar on a table.");
  expect(altForPicture({ altText: "A blue jar on a table." }, "The old jar.")).toBe("A blue jar on a table.");
  expect(altForPicture({ altText: "  " }, "The old jar.")).toBe("The old jar.");
  expect(altRewriteLabel(0.00114)).toBe("Rewrite alt text · up to $0.001");
  expect(parseAltText('{"imagePrompt":"not alt"}')).toBeNull();
  expect(parseAltText("Hi")).toBeNull();
});

test("a failed read keeps the previous alt text and does not throw", async () => {
  const failed = await describePicture({
    workspaceId,
    userId,
    image,
    previousAlt: "A jar of red sauce on a wooden table.",
    hint: "make the jar blue",
    generateImpl: async () => {
      throw new GatewayError("The alt text didn't come back.", 502);
    },
  });
  expect(failed.stale).toBe(true);
  expect(failed.altText).toBe("A jar of red sauce on a wooden table.");
  expect(failed.calls).toEqual([]);
  expect(failed.warning).toBe("");

  const capped = await describePicture({
    workspaceId,
    userId,
    image,
    previousAlt: "A jar of red sauce on a wooden table.",
    hint: "",
    generateImpl: async () => {
      throw new SpendCapError("This call could cost up to $0.001 and $0.00 is left this month.");
    },
  });
  expect(capped.stale).toBe(true);
  expect(capped.altText).toBe("A jar of red sauce on a wooden table.");
  expect(capped.warning).toBe(POST_CAP_MESSAGE);

  const wrote = await describePicture({
    workspaceId,
    userId,
    image,
    previousAlt: "A jar of red sauce on a wooden table.",
    hint: "make the jar blue",
    generateImpl: async (request) => {
      expect(request.prompt).not.toContain(photo);
      return {
        generationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        modelId: "anthropic/claude-haiku-5.5",
        reply: "A blue glass jar of hot sauce on a wooden table.",
        inputTokens: 20,
        outputTokens: 12,
        imageCount: null,
        costUsd: 0.001,
      };
    },
  });
  expect(wrote.stale).toBe(false);
  expect(wrote.altText).toBe("A blue glass jar of hot sauce on a wooden table.");
  expect(wrote.calls[0]?.costUsd).toBe(0.001);
  expect(wrote.calls[0]?.prompt).not.toContain(photo);
});
