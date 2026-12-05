// Learns a handle's style from its pasted posts and private screenshots.
// The model call goes through the gateway, on the text/standard row.
// That row is anthropic/claude-sonnet-5.5 with a per-call ceiling of $0.045600.
// Screenshots are downloaded from the private bucket. Their bytes are not
// written into the logged prompt, and no public URL is sent.

import { Buffer } from "node:buffer";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CostCeilingError,
  GatewayError,
  SpendCapError,
  generate,
  type GenerateRequest,
  type GenerateResult,
} from "@/lib/ai/gateway";
import { HANDLE_EXAMPLE_BUCKET, listHandleScreenshots, type HandleExampleScreenshot } from "@/lib/handle-screenshots";
import { HandleDataError, getHandle, parseExamples, updateHandle } from "@/lib/handles";
import {
  CAP_MESSAGE,
  CAP_OFF_MESSAGE,
  CEILING_MESSAGE,
  FAILURE_MESSAGE,
  NO_EXAMPLES_MESSAGE,
  REFUSAL_MESSAGE,
  SCREENSHOT_READ_MESSAGE,
  STYLE_PROMPT_BUDGET,
  StyleLearnError,
  UNKNOWN_HANDLE_MESSAGE,
  UNKNOWN_WORKSPACE_MESSAGE,
  buildStyleRequest,
  learnSuccessMessage,
  parseStyleSummary,
  pickStyleSources,
  styleRequestSize,
  styleSourceKey,
  type StyleImage,
} from "@/lib/style-source";

const MODERATION =
  /declined this prompt|content policy|content moderation|safety system|responsible[ _-]?ai|moderation[ _-]?blocked/i;

export type LearnedStyle = {
  summary: string;
  examples: string;
  learnedFrom: string;
  lastLearnedAt: string;
  notice: string;
};

type GenerateFn = (request: GenerateRequest) => Promise<GenerateResult>;

export function memberWorkspaceProblem(
  memberWorkspaceIds: readonly string[],
  workspaceId: string,
): string | null {
  if (!memberWorkspaceIds.includes(workspaceId)) return UNKNOWN_WORKSPACE_MESSAGE;
  return null;
}

export function styleAccessProblem(input: {
  memberWorkspaceIds: readonly string[];
  workspaceId: string;
  handleWorkspaceId: string | null;
}): string | null {
  const member = memberWorkspaceProblem(input.memberWorkspaceIds, input.workspaceId);
  if (member) return member;
  if (!input.handleWorkspaceId || input.handleWorkspaceId !== input.workspaceId) return UNKNOWN_HANDLE_MESSAGE;
  return null;
}

export function styleErrorMessage(error: unknown): string {
  if (error instanceof StyleLearnError) return error.message;
  if (error instanceof HandleDataError) return error.message;
  if (error instanceof SpendCapError) {
    return /monthly cap is \$0/.test(error.message) ? CAP_OFF_MESSAGE : CAP_MESSAGE;
  }
  if (error instanceof CostCeilingError) return CEILING_MESSAGE;
  if (error instanceof GatewayError && MODERATION.test(error.message)) return REFUSAL_MESSAGE;
  return FAILURE_MESSAGE;
}

async function screenshotImages(
  supabase: SupabaseClient,
  shots: readonly HandleExampleScreenshot[],
): Promise<StyleImage[]> {
  const images: StyleImage[] = [];
  for (const shot of shots) {
    const downloaded = await supabase.storage.from(HANDLE_EXAMPLE_BUCKET).download(shot.path);
    if (downloaded.error || !downloaded.data) throw new StyleLearnError(SCREENSHOT_READ_MESSAGE);
    const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    if (bytes.byteLength < 1) throw new StyleLearnError(SCREENSHOT_READ_MESSAGE);
    images.push({ mediaType: shot.contentType, base64: Buffer.from(bytes).toString("base64") });
  }
  return images;
}

export async function learnHandleStyle(
  supabase: SupabaseClient,
  input: {
    workspaceId: string;
    userId: string;
    handleId: string;
    examples: string;
    memberWorkspaceIds: readonly string[];
    now?: Date;
    generateImpl?: GenerateFn;
  },
): Promise<LearnedStyle> {
  const member = memberWorkspaceProblem(input.memberWorkspaceIds, input.workspaceId);
  if (member) throw new StyleLearnError(member);

  let handle: Awaited<ReturnType<typeof getHandle>>;
  try {
    handle = await getHandle(supabase, input.handleId);
  } catch (error) {
    if (error instanceof HandleDataError) throw new StyleLearnError(UNKNOWN_HANDLE_MESSAGE);
    throw error;
  }
  if (!handle) throw new StyleLearnError(UNKNOWN_HANDLE_MESSAGE);
  const access = styleAccessProblem({
    memberWorkspaceIds: input.memberWorkspaceIds,
    workspaceId: input.workspaceId,
    handleWorkspaceId: handle.workspaceId,
  });
  if (access) throw new StyleLearnError(access);

  const examples = parseExamples(input.examples);
  const shots = await listHandleScreenshots(supabase, input.workspaceId, handle.id);
  if (shots.some((shot) => shot.workspaceId !== input.workspaceId || shot.handleId !== handle.id)) {
    throw new StyleLearnError(UNKNOWN_HANDLE_MESSAGE);
  }
  const picked = pickStyleSources(examples, shots);
  if (picked.lines.length === 0 && picked.shots.length === 0) {
    throw new StyleLearnError(NO_EXAMPLES_MESSAGE);
  }

  const images = await screenshotImages(supabase, picked.shots);
  const request = buildStyleRequest({
    workspaceId: input.workspaceId,
    userId: input.userId,
    handleName: handle.name,
    platform: handle.platform,
    lines: picked.lines,
    images,
  });
  if (styleRequestSize(request) > STYLE_PROMPT_BUDGET) throw new StyleLearnError(CEILING_MESSAGE);

  const result = await (input.generateImpl ?? generate)(request);
  const summary = parseStyleSummary(result.reply);
  const learnedFrom = styleSourceKey(
    examples,
    shots.map((shot) => shot.id),
  );
  const lastLearnedAt = (input.now ?? new Date()).toISOString();
  await updateHandle(supabase, handle.id, {
    learnedSummary: summary,
    examples,
    learnedFrom,
    lastLearnedAt,
  });
  return {
    summary,
    examples,
    learnedFrom,
    lastLearnedAt,
    notice: learnSuccessMessage(picked),
  };
}
