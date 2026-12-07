"use client";

import { useActionState, useRef, useState, type ChangeEvent } from "react";
import { runTestEditsAction, type TestEditState } from "@/app/settings/test-edits/actions";
import type { EditQuote, TestEditSource, TestEditTile } from "@/lib/test-edits-view";
import { EDIT_NOTE_MAX, quoteTotalLabel } from "@/lib/test-edits-view";
import { formatUsdExact } from "@/lib/history-view";

const empty: TestEditState = { error: "", tiles: [] };

export function TestEditsScreen({
  workspaceId,
  sources,
  quotes,
}: {
  workspaceId: string;
  sources: TestEditSource[];
  quotes: EditQuote[];
}) {
  const [state, action, pending] = useActionState(runTestEditsAction, empty);
  const [note, setNote] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [original, setOriginal] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setSourceId("");
    setOriginal(URL.createObjectURL(file));
  }

  function onSource(source: TestEditSource) {
    setSourceId(source.id);
    setOriginal(source.previewUrl);
    if (fileRef.current) fileRef.current.value = "";
  }

  const field = "rounded-[10px] border border-line bg-bg px-3 py-2 font-normal text-ink";

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 rounded-[14px] border border-line bg-panel p-5">
        <p>
          Both editors, up to {quoteTotalLabel(quotes)}. {quotes.map((quote) => `${quote.label} up to ${formatUsdExact(quote.maxUsd)}`).join(". ")}.
          {" "}
          MAI is not an editor. Each edit runs on that model only, with no retry on another model.
        </p>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="workspaceId" value={workspaceId} />
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium" htmlFor="picture">
              Upload a picture
            </label>
            <input
              ref={fileRef}
              id="picture"
              name="picture"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className={field}
              onChange={onFile}
            />
          </div>
          {sources.length > 0 ? (
            <fieldset className="flex flex-col gap-3">
              <legend className="text-sm font-medium">Or pick one from History</legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {sources.map((source) => (
                  <label key={source.id} className="flex flex-col gap-2 text-sm">
                    <input
                      type="radio"
                      name="sourceId"
                      value={source.id}
                      checked={sourceId === source.id}
                      onChange={() => onSource(source)}
                    />
                    {/* Signed History links are not a next/image allow-list. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={source.previewUrl} alt="" className="aspect-square w-full rounded-lg border border-line object-cover" />
                    <span>{source.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <p className="text-sm text-muted">No pictures in History yet. Upload one above.</p>
          )}
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="note">
            Note
            <textarea
              id="note"
              name="note"
              value={note}
              maxLength={EDIT_NOTE_MAX}
              rows={3}
              placeholder="make the jar blue"
              className={field}
              onChange={(event) => setNote(event.target.value)}
            />
            <span className="font-normal text-muted">
              {note.trim().length} / {EDIT_NOTE_MAX}
            </span>
          </label>
          <button
            type="submit"
            disabled={pending}
            className="inline-flex min-h-11 items-center justify-center rounded-[10px] bg-oak px-4 font-semibold text-on-oak disabled:opacity-60"
          >
            {pending ? "Running the two edits…" : "Run the two edits"}
          </button>
        </form>
        {state.error ? (
          <p role="alert" className="text-danger">
            {state.error}
          </p>
        ) : null}
      </section>
      {state.tiles.length > 0 ? <Results original={original} tiles={state.tiles} /> : null}
    </div>
  );
}

function Results({ original, tiles }: { original: string; tiles: TestEditTile[] }) {
  return (
    <section role="region" aria-label="Edit results" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <figure className="flex flex-col gap-2 rounded-[14px] border border-line bg-bg p-3">
        {original ? (
          <>
            {/* The upload preview and signed History links are not a next/image allow-list. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={original} alt="Original picture" className="aspect-square w-full rounded-lg object-cover" />
          </>
        ) : (
          <div className="grid aspect-square place-items-center rounded-lg bg-panel text-sm text-muted">Original</div>
        )}
        <figcaption className="font-semibold">Original</figcaption>
      </figure>
      {tiles.map((tile) => (
        <figure key={tile.modelId} className="flex flex-col gap-2 rounded-[14px] border border-line bg-bg p-3">
          {tile.imageSrc ? (
            <>
              {/* Provider hosts and data URLs are not a next/image allow-list. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={tile.imageSrc} alt={`Edit by ${tile.label}`} className="aspect-square w-full rounded-lg object-cover" />
            </>
          ) : (
            <div role="alert" className="grid aspect-square place-items-center rounded-lg bg-panel p-3 text-sm text-danger">
              <p className="font-semibold">Refused</p>
              {tile.error ? <p>{tile.error}</p> : null}
            </div>
          )}
          <figcaption className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">{tile.label}</span>
            {tile.costLabel ? <span>{tile.costLabel}</span> : null}
            {tile.durationLabel ? <span>{tile.durationLabel}</span> : null}
            {tile.switchNote ? <span>{tile.switchNote}</span> : null}
          </figcaption>
        </figure>
      ))}
    </section>
  );
}
