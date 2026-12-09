// Change with my notes, and Precise edit, on the draft screen.
// Notes always start on FLUX. If that call refuses or errors, GPT Image runs
// once. Precise edit goes straight to GPT Image. MAI is not an editor.
// generate() checks the monthly cap and the row ceiling, and writes the log.
// This module does not call OpenRouter itself.

import {
  CostCeilingError,
  GatewayError,
  SpendCapError,
  generate,
  type GenerateImageInput,
  type GenerateRequest,
  type GenerateResult,
} from "@/lib/ai/gateway";
import { DEFAULT_IMAGE_EDITOR, editCallCeilingMicros } from "@/lib/ai/image-edit";
import { imageFileFromSrc } from "@/lib/make-post";
import { pieceCall, type HistoryCall } from "@/lib/piece-calls";
import type { LogoCorner } from "@/lib/logo-copy";
import { withClearCorners } from "@/lib/logo-overlay";
import { withNoLettering } from "@/lib/picture-text";
import { composeImagePrompt } from "@/lib/platform-norms";
import { COST_UNLOGGED_MESSAGE, pictureNoteProblem } from "@/lib/post-view";
import { editPrompt } from "@/lib/test-edits-view";

export const ORIGINAL_PICTURE_ID = "original";

type GenerateFn = (request: GenerateRequest) => Promise<GenerateResult>;

export type PictureEditMode = "notes" | "precise";

export type PictureEditRun =
  | { ok: true; calls: HistoryCall[]; imageSrc: string; warning: string }
  | { ok: false; error: unknown };

export function pictureEditPrompt(note: string, ratio: string, corners: readonly LogoCorner[] = [], hasAppText = false): string {
  return withNoLettering(withClearCorners(composeImagePrompt(editPrompt(note.trim()), ratio), corners), hasAppText);
}

export function ceilingMicros(maxCostUsd: number, modelId: string): number {
  return editCallCeilingMicros(Math.round(maxCostUsd * 1_000_000), modelId, 1);
}

export function shouldRetryNotesEdit(error: unknown): boolean {
  if (error instanceof SpendCapError || error instanceof CostCeilingError) return false;
  return true;
}

export function resolvePicturePath(
  originalPath: string | null,
  pictures: readonly { id: string; path: string; createdAt: string }[],
  pictureId: string,
): string | null {
  const ordered = [...pictures].sort(
    (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  );
  if (!pictureId) return ordered.at(-1)?.path ?? originalPath;
  if (pictureId === ORIGINAL_PICTURE_ID) return originalPath;
  return ordered.find((picture) => picture.id === pictureId)?.path ?? null;
}

function requestFor(
  input: {
    workspaceId: string;
    userId: string;
    prompt: string;
    ratio: string;
    image: GenerateImageInput;
  },
  tier: "draft" | "best",
): GenerateRequest {
  return {
    workspaceId: input.workspaceId,
    userId: input.userId,
    assetType: "image",
    qualityTier: tier,
    prompt: input.prompt,
    imageAspectRatio: input.ratio,
    images: [input.image],
    retryImageFallback: false,
  };
}

function callsForEdit(result: GenerateResult, prompt: string, previous: unknown, retried: boolean): HistoryCall[] {
  const calls: HistoryCall[] = [];
  const charged = previous instanceof GatewayError ? previous.chargedRefusal : undefined;
  if (charged && charged.costUsd > 0) {
    calls.push(
      pieceCall(
        {
          generationId: charged.generationId,
          modelId: charged.modelId,
          costUsd: charged.costUsd,
          ...(charged.costLogged === false ? { costLogged: false as const } : {}),
          providerGenerationId: charged.providerGenerationId,
          costIsActual: charged.costIsActual,
          ceilingUsd: charged.ceilingUsd,
          calledAt: charged.calledAt,
          refused: true,
        },
        prompt,
      ),
    );
  }
  calls.push(
    pieceCall(
      {
        ...result,
        fallbackFromModelId: retried ? DEFAULT_IMAGE_EDITOR.modelId : (result.fallbackFromModelId ?? ""),
      },
      prompt,
    ),
  );
  return calls;
}

export async function runPictureEdit(input: {
  workspaceId: string;
  userId: string;
  note: string;
  ratio: string;
  image: GenerateImageInput;
  mode: PictureEditMode;
  logoCorners?: readonly LogoCorner[];
  hasAppText?: boolean;
  generateImpl?: GenerateFn;
}): Promise<PictureEditRun> {
  const problem = pictureNoteProblem(input.note);
  if (problem) return { ok: false, error: new Error(problem) };
  const prompt = pictureEditPrompt(input.note, input.ratio, input.logoCorners ?? [], input.hasAppText === true);
  if (prompt.includes(input.image.base64)) return { ok: false, error: new Error("The note could not be sent.") };
  const call = input.generateImpl ?? generate;
  let tier: "draft" | "best" = input.mode === "precise" ? "best" : "draft";
  let failure: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await call(requestFor({ ...input, prompt }, tier));
      const src = result.images?.[0] ?? "";
      if (!src) throw new GatewayError("The model did not return a picture.", 502);
      return {
        ok: true,
        calls: callsForEdit(result, prompt, failure, failure !== null),
        imageSrc: src,
        warning: result.warning ?? (result.costLogged === false ? COST_UNLOGGED_MESSAGE : ""),
      };
    } catch (error) {
      failure = error;
      const retry = input.mode === "notes" && tier === "draft" && shouldRetryNotesEdit(error);
      if (!retry) return { ok: false, error };
      tier = "best";
    }
  }
  return { ok: false, error: failure ?? new Error("The edit did not run.") };
}

export async function imageFileFromEdit(src: string, fetchImpl: typeof fetch = fetch) {
  return imageFileFromSrc(src, fetchImpl);
}
