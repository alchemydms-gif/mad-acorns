"use client";

import { useState } from "react";
import Link from "next/link";
import { isDraftImageUrl } from "@/lib/draft-image";
import {
  filterHistory,
  historyCountLabel,
  historyHandleOptions,
  HISTORY_EARLIER,
  HISTORY_EMPTY,
  HISTORY_NONE,
  HISTORY_OLDER_COST,
  HISTORY_PROMPTS_MISSING,
  HISTORY_READ,
  OPEN_IN_DRAFT,
  type HistoryEntry,
  type HistoryFilterStatus,
} from "@/lib/history-view";

function pictureSrc(url: string | null): string | null {
  return url && isDraftImageUrl(url) ? url : null;
}

const chip =
  "inline-flex min-h-11 items-center rounded-full border px-4 py-2 font-medium";
const field =
  "min-h-11 rounded-[10px] border border-line bg-bg px-3 py-2 text-ink";

function PromptBlock({
  label,
  modelLine,
  memberLabel,
  prompt,
  costLabel,
  timeLabel,
  providerLine,
  ceilingLine,
  chargeNote,
}: {
  label: string;
  modelLine: string;
  memberLabel: string;
  prompt: string;
  costLabel: string;
  timeLabel: string;
  providerLine: string;
  ceilingLine: string;
  chargeNote: string;
}) {
  return (
    <div className="mt-3 rounded-[12px] border border-line bg-bg p-3">
      <p className="text-sm font-semibold">{label}</p>
      <p className="mt-1 text-sm text-muted">
        {[modelLine, costLabel, memberLabel].filter(Boolean).join(" · ")}
      </p>
      <p className="mt-1 text-sm text-muted">{timeLabel}</p>
      <p className="mt-1 break-all font-mono text-sm text-ink">{providerLine}</p>
      {ceilingLine ? <p className="mt-1 text-sm text-muted">{ceilingLine}</p> : null}
      {chargeNote ? <p className="mt-1 text-sm text-muted">{chargeNote}</p> : null}
      {prompt ? (
        <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap font-sans text-sm text-ink">{prompt}</pre>
      ) : (
        <p className="mt-2 text-sm text-muted">{HISTORY_PROMPTS_MISSING}</p>
      )}
    </div>
  );
}

function EntryDetail({ entry }: { entry: HistoryEntry }) {
  return (
    <div id={`history-${entry.id}`} className="border-t border-line px-4 py-4" role="region" aria-label={entry.title}>
      <p className="text-sm text-muted">{HISTORY_READ}</p>
      <p className="mt-3 text-sm font-semibold">
        {entry.briefLabel} · {entry.versionLabel}
      </p>
      {entry.hook ? <p className="mt-2">{entry.hook}</p> : null}
      <dl className="mt-3 grid gap-2 text-sm">
        {entry.angle ? (
          <div>
            <dt className="font-semibold">Angle</dt>
            <dd>{entry.angle}</dd>
          </div>
        ) : null}
        {entry.keyMessage ? (
          <div>
            <dt className="font-semibold">Key message</dt>
            <dd>{entry.keyMessage}</dd>
          </div>
        ) : null}
        {entry.visualConcept ? (
          <div>
            <dt className="font-semibold">Visual concept</dt>
            <dd>{entry.visualConcept}</dd>
          </div>
        ) : null}
        {entry.tones ? (
          <div>
            <dt className="font-semibold">Tone</dt>
            <dd>{entry.tones}</dd>
          </div>
        ) : null}
        {entry.postType ? (
          <div>
            <dt className="font-semibold">Post type</dt>
            <dd>{entry.postType}</dd>
          </div>
        ) : null}
        {entry.look ? (
          <div>
            <dt className="font-semibold">Look</dt>
            <dd>{entry.look}</dd>
          </div>
        ) : null}
        {entry.goal ? (
          <div>
            <dt className="font-semibold">Goal</dt>
            <dd>{entry.goal}</dd>
          </div>
        ) : null}
        {entry.takeaway ? (
          <div>
            <dt className="font-semibold">Takeaway</dt>
            <dd>{entry.takeaway}</dd>
          </div>
        ) : null}
        {entry.mustInclude ? (
          <div>
            <dt className="font-semibold">Must include</dt>
            <dd>{entry.mustInclude}</dd>
          </div>
        ) : null}
        {entry.callToAction ? (
          <div>
            <dt className="font-semibold">Call to action</dt>
            <dd>{entry.callToAction}</dd>
          </div>
        ) : null}
        {entry.timing ? (
          <div>
            <dt className="font-semibold">Timing</dt>
            <dd>{entry.timing}</dd>
          </div>
        ) : null}
        {entry.imagePrompt ? (
          <div>
            <dt className="font-semibold">Picture prompt on the brief</dt>
            <dd className="whitespace-pre-wrap">{entry.imagePrompt}</dd>
          </div>
        ) : null}
      </dl>
      <div className="mt-5 grid items-start gap-6 min-[861px]:grid-cols-2">
        <div>
          {pictureSrc(entry.pictureUrl) ? (
            <div className="overflow-hidden rounded-[14px] bg-panel">
              {/* Signed link only. A public object URL is never rendered. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pictureSrc(entry.pictureUrl) ?? ""} alt={entry.pictureAlt} className="max-h-[620px] w-full object-contain" />
            </div>
          ) : (
            <div className="grid min-h-40 place-items-center rounded-[14px] bg-panel p-6 text-center text-sm text-muted">
              {entry.pictureNote || "This post has no picture yet."}
            </div>
          )}
          {entry.yourPhotoLabel ? <p className="mt-2 text-sm font-semibold">{entry.yourPhotoLabel}</p> : null}
          {pictureSrc(entry.pictureUrl) ? (
            <a href={pictureSrc(entry.pictureUrl) ?? ""} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center font-semibold text-oak">
              Open picture
            </a>
          ) : null}
        </div>
        <div className="flex flex-col gap-4">
          {entry.captions.map((caption) => (
            <div key={`${caption.handleName}-${caption.platform}`}>
              <p className="text-sm font-semibold">
                {caption.handleName} <span className="font-normal text-muted">{caption.platform}</span>
              </p>
              <p className="mt-2 whitespace-pre-wrap">{caption.caption}</p>
              {caption.hashtags.length > 0 ? <p className="mt-2 text-sm text-oak">{caption.hashtags.join(" ")}</p> : null}
              {caption.altText ? <p className="mt-2 text-sm text-muted">Alt text: {caption.altText}</p> : null}
            </div>
          ))}
        </div>
      </div>
      <h2 className="mt-6 text-lg font-semibold">Calls</h2>
      <p className="mt-2 text-sm font-semibold">Logged total {entry.costExactLabel}</p>
      {entry.costNote ? <p className="mt-2 text-sm text-muted">{entry.costNote}</p> : null}
      <h2 className="mt-6 text-lg font-semibold">Prompts sent</h2>
      {entry.promptsMissing ? <p className="mt-2 text-sm text-muted">{HISTORY_PROMPTS_MISSING}</p> : null}
      {entry.prompts.map((prompt, index) => (
        <PromptBlock key={`${prompt.label}-${index}`} {...prompt} />
      ))}
      {entry.earlier.length > 0 ? (
        <div className="mt-6">
          <h2 className="text-lg font-semibold">Earlier takes</h2>
          <p className="mt-1 text-sm text-muted">{HISTORY_EARLIER}</p>
          {entry.earlier.map((item) => (
            <div key={item.id} className="mt-4 border-t border-line pt-3">
              <p className="text-sm font-semibold">{item.label}</p>
              {pictureSrc(item.pictureUrl) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={pictureSrc(item.pictureUrl) ?? ""} alt={item.label} className="mt-2 max-h-80 w-full rounded-[12px] object-contain" />
              ) : null}
              {item.caption ? <p className="mt-2 whitespace-pre-wrap">{item.caption}</p> : null}
              {item.hashtags.length > 0 ? <p className="mt-2 text-sm text-oak">{item.hashtags.join(" ")}</p> : null}
              {item.prompts.map((prompt) => (
                <PromptBlock key={`${item.id}-${prompt.label}`} {...prompt} />
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function HistoryScreen({
  entries,
  initialOpen = "",
}: {
  entries: HistoryEntry[];
  initialOpen?: string;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<HistoryFilterStatus>("all");
  const [handle, setHandle] = useState("all");
  const [openId, setOpenId] = useState(initialOpen);
  const shown = filterHistory(entries, { query, status, handle });
  const open = shown.find((entry) => entry.id === openId) ?? null;
  const handles = historyHandleOptions(entries);
  const missingCost = entries.some((entry) => entry.promptsMissing);
  const filters: { id: HistoryFilterStatus; label: string }[] = [
    { id: "all", label: "All" },
    { id: "ready", label: "Ready" },
    { id: "partial", label: "Not finished" },
  ];

  return (
    <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1>History</h1>
        <p className="text-sm text-muted">{historyCountLabel(entries)}</p>
      </div>
      {missingCost ? <p className="mt-2 text-sm text-muted">{HISTORY_OLDER_COST}</p> : null}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <input
          id="hq"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search posts"
          aria-label="Search posts"
          className={`${field} w-full max-w-[360px] flex-1`}
        />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
          {filters.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`${chip} ${status === item.id ? "border-oak bg-leaf" : "border-line bg-bg"}`}
              aria-pressed={status === item.id}
              onClick={() => setStatus(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <select
          aria-label="Filter by handle"
          value={handle}
          onChange={(event) => setHandle(event.target.value)}
          className={field}
        >
          <option value="all">All handles</option>
          {handles.map((label) => (
            <option key={label} value={label}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {entries.length === 0 ? <p className="mt-6 text-muted">{HISTORY_EMPTY}</p> : null}
      {entries.length > 0 && shown.length === 0 ? <p className="mt-6 text-muted">{HISTORY_NONE}</p> : null}
      <div className="mt-4 flex flex-col gap-3">
        {shown.map((entry) => {
          const expanded = open?.id === entry.id;
          return (
            <article key={entry.id} className="overflow-hidden rounded-[14px] border border-line bg-panel">
              <button
                type="button"
                className="flex w-full items-start gap-3 px-4 py-3 text-left"
                aria-expanded={expanded}
                aria-controls={`history-${entry.id}`}
                onClick={() => setOpenId(expanded ? "" : entry.id)}
              >
                {pictureSrc(entry.pictureUrl) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={pictureSrc(entry.pictureUrl) ?? ""} alt="" className="size-14 shrink-0 rounded-[10px] object-cover" />
                ) : (
                  <span className="size-14 shrink-0 rounded-[10px] bg-leaf" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{entry.title}</span>
                  <span className="mt-1 block text-sm text-muted">
                    {[entry.handleLine, entry.versionLabel, entry.dateLabel, entry.costLabel, entry.memberLabel].filter(Boolean).join(" · ")}
                  </span>
                  <span className="mt-1 block text-sm text-muted">
                    {entry.briefLabel}
                    {entry.angle ? ` · Angle: ${entry.angle}` : ""} · {entry.modelLine}
                    {entry.promptCount > 0 ? ` · ${entry.promptCount} ${entry.promptCount === 1 ? "prompt" : "prompts"} saved` : ""}
                  </span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${entry.status === "ready" ? "bg-leaf text-oak" : "bg-acorn-bg text-acorn"}`}>
                  {entry.statusLabel}
                </span>
              </button>
              <div className="border-t border-line px-4 py-2">
                <Link href={`/draft/${entry.id}`} className="inline-flex min-h-11 items-center font-semibold text-oak no-underline">
                  {OPEN_IN_DRAFT}
                </Link>
              </div>
              {expanded ? <EntryDetail entry={entry} /> : null}
            </article>
          );
        })}
      </div>
    </main>
  );
}
