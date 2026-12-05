"use client";

import { useState, type FormEvent } from "react";
import { ASSET_TYPES, QUALITY_TIERS, type AssetType, type QualityTier } from "@/lib/ai/models";

type Room = { id: string; name: string };

type GenerateResponse = {
  ok: boolean;
  reply?: string;
  error?: string;
  modelId?: string;
  costUsd?: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  imageCount?: number | null;
  images?: string[];
  warning?: string;
  fallbackNote?: string;
};

function displayableImage(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value) || /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value);
}

function captionFor(reply: string | undefined, pictures: string[]): string {
  if (!reply || reply === "Image ready.") return "";
  const lines = reply.split("\n");
  if (lines.every((line) => pictures.includes(line))) return "";
  return reply;
}

export function Board({ rooms }: { rooms: Room[] }) {
  const [workspaceId, setWorkspaceId] = useState(rooms[0]?.id ?? "");
  const [assetType, setAssetType] = useState<AssetType>("text");
  const [qualityTier, setQualityTier] = useState<QualityTier>("draft");
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState<GenerateResponse | null>(null);
  const [chatError, setChatError] = useState("");
  const [asking, setAsking] = useState(false);

  if (rooms.length === 0) return null;

  async function onAsk(event: FormEvent) {
    event.preventDefault();
    setAsking(true);
    setChatError("");
    setResult(null);
    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, assetType, qualityTier, prompt }),
        cache: "no-store",
      });
      const payload = (await response.json()) as GenerateResponse;
      if (!response.ok || !payload.ok) {
        setChatError(payload.error || "The gateway did not answer.");
        return;
      }
      setResult(payload);
    } catch {
      setChatError("Could not reach the gateway.");
    } finally {
      setAsking(false);
    }
  }

  const field =
    "rounded-xl border border-zinc-300 bg-transparent px-3 py-2 font-normal dark:border-zinc-700";
  const pictures = (result?.images ?? []).filter(displayableImage);
  const caption = captionFor(result?.reply, pictures);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 pb-12">
      <section className="flex flex-col gap-4 rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
        <h2 className="text-lg font-semibold">Try a generation</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Sends the prompt through the gateway for the workspace you pick. The monthly cap is
          checked first, and a successful call is written to the generation log.
        </p>
        <form className="flex flex-col gap-3" onSubmit={onAsk}>
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="workspace">
            Workspace
            <select
              id="workspace"
              value={workspaceId}
              onChange={(event) => setWorkspaceId(event.target.value)}
              className={field}
            >
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="asset-type">
            Asset type
            <select
              id="asset-type"
              value={assetType}
              onChange={(event) => setAssetType(event.target.value as AssetType)}
              className={field}
            >
              {ASSET_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="quality-tier">
            Quality tier
            <select
              id="quality-tier"
              value={qualityTier}
              onChange={(event) => setQualityTier(event.target.value as QualityTier)}
              className={field}
            >
              {QUALITY_TIERS.map((tier) => (
                <option key={tier} value={tier}>
                  {tier}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="prompt">
            Ask a model
            <textarea
              id="prompt"
              name="prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={3}
              maxLength={1000}
              required
              placeholder="Say hello in one sentence"
              className={field}
            />
          </label>
          <button
            type="submit"
            disabled={asking || !workspaceId}
            className="self-start rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {asking ? "Sending…" : "Send"}
          </button>
          {chatError ? (
            <p role="alert" className="text-sm text-red-600">
              {chatError}
            </p>
          ) : null}
          {result ? (
            <div className="flex flex-col gap-3">
              {pictures.length > 0
                ? pictures.map((src, index) => (
                    // Provider hosts and data URLs are not a next/image allow-list.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={index}
                      src={src}
                      alt="Generated image"
                      className="max-h-[32rem] max-w-full rounded-xl border border-zinc-200 dark:border-zinc-800"
                    />
                  ))
                : null}
              {result.fallbackNote ? <p className="text-sm text-zinc-500">{result.fallbackNote}</p> : null}
              {caption ? <p className="text-sm break-all">{caption}</p> : null}
              {assetType === "image" && pictures.length === 0 && !caption ? (
                <p role="status" className="text-sm">
                  The model did not return an image.
                </p>
              ) : null}
              <p className="text-sm text-zinc-500">
                {result.modelId} · ${(result.costUsd ?? 0).toFixed(6)}
                {result.inputTokens != null
                  ? ` · ${result.inputTokens} in / ${result.outputTokens ?? 0} out`
                  : ""}
                {result.imageCount != null
                  ? ` · ${result.imageCount} image${result.imageCount === 1 ? "" : "s"}`
                  : ""}
              </p>
              {result.warning ? <p className="text-sm text-red-600">{result.warning}</p> : null}
            </div>
          ) : null}
        </form>
      </section>
    </div>
  );
}
