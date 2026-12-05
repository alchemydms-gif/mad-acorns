// The model, prompt, and cost copied onto a caption or picture when it is saved.
// The generation log already has the same facts. This copy is what ties them to the piece.
// A post made before the column existed stores an empty list.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODEL_MAX = 200;
const PROMPT_MAX = 16_000;
const CALLS_MAX = 4;
const JSON_MAX = 70_000;

export type HistoryCall = {
  generationId: string;
  modelId: string;
  prompt: string;
  costUsd: number;
  logged: boolean;
  fallbackFromModelId: string;
};

type CallSource = {
  generationId: string;
  modelId: string;
  costUsd: number;
  costLogged?: false;
  fallbackFromModelId?: string;
};

function clip(value: string, max: number): string {
  return Array.from(value).slice(0, max).join("");
}

function money(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function pieceCall(result: CallSource, prompt: string): HistoryCall {
  const generationId = UUID.test(result.generationId) ? result.generationId : "";
  return {
    generationId,
    modelId: clip(result.modelId.trim(), MODEL_MAX),
    prompt: clip(prompt, PROMPT_MAX),
    costUsd: money(result.costUsd),
    logged: generationId.length > 0 && result.costLogged !== false,
    fallbackFromModelId: clip((result.fallbackFromModelId ?? "").trim(), MODEL_MAX),
  };
}

export function callsPayload(calls: readonly HistoryCall[]): HistoryCall[] {
  const next = calls.slice(0, CALLS_MAX).map((call) => ({
    ...pieceCall(call, call.prompt),
    logged: call.logged && UUID.test(call.generationId),
  }));
  while (JSON.stringify(next).length > JSON_MAX && next.length > 0) {
    const last = next[next.length - 1];
    if (!last) break;
    if (last.prompt.length > 400) {
      last.prompt = clip(last.prompt, Math.floor(last.prompt.length / 2));
      continue;
    }
    next.pop();
  }
  return next;
}

export function parseCalls(value: unknown): HistoryCall[] {
  if (!Array.isArray(value)) return [];
  const calls: HistoryCall[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const modelId = typeof row.modelId === "string" ? clip(row.modelId.trim(), MODEL_MAX) : "";
    const prompt = typeof row.prompt === "string" ? clip(row.prompt, PROMPT_MAX) : "";
    if (!modelId && !prompt) continue;
    const rawCost = typeof row.costUsd === "number" ? row.costUsd : typeof row.costUsd === "string" ? Number(row.costUsd) : 0;
    const generationId = typeof row.generationId === "string" && UUID.test(row.generationId) ? row.generationId : "";
    calls.push({
      generationId,
      modelId,
      prompt,
      costUsd: money(rawCost),
      logged: row.logged === true && generationId.length > 0,
      fallbackFromModelId: typeof row.fallbackFromModelId === "string" ? clip(row.fallbackFromModelId.trim(), MODEL_MAX) : "",
    });
    if (calls.length >= CALLS_MAX) break;
  }
  return calls;
}

export function loggedMicros(calls: readonly HistoryCall[]): number {
  return calls.reduce((sum, call) => sum + (call.logged ? Math.round(call.costUsd * 1_000_000) : 0), 0);
}
