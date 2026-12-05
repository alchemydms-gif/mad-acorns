"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  clearSavedIdeasAction,
  differentIdeasAction,
  moreIdeasAction,
  pickIdeaAction,
  remixIdeaAction,
  setIdeaSavedAction,
} from "@/app/ideas/actions";
import {
  EMPTY_REMIX_MESSAGE,
  LONG_STEER_MESSAGE,
  STEER_MAX,
  ideasHeading,
  ideasIntro,
  type IdeaCard,
  type IdeaMode,
} from "@/lib/idea-view";

const control = "w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink";
const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-[18px] py-2.5 font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;
const small = "min-h-9 px-3 py-1.5 text-sm";
const ghost =
  "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-[10px] px-3 py-1.5 text-sm font-semibold text-oak disabled:cursor-not-allowed disabled:opacity-50";

export function IdeasScreen({
  workspaceId,
  mode,
  imageCount,
  linkCount,
  notices,
  savedCount,
  ideas,
}: {
  workspaceId: string;
  mode: IdeaMode;
  imageCount: number;
  linkCount: number;
  notices: readonly string[];
  savedCount: number;
  ideas: readonly IdeaCard[];
}) {
  const [error, setError] = useState("");
  const [steer, setSteer] = useState("");
  const [steerError, setSteerError] = useState("");
  const [remixFor, setRemixFor] = useState("");
  const [change, setChange] = useState("");
  const [changeError, setChangeError] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const router = useRouter();
  const [pending, start] = useTransition();

  function run(task: () => Promise<{ error?: string }>) {
    setError("");
    start(async () => {
      const result = await task();
      if (result.error) setError(result.error);
    });
  }

  function onDifferent() {
    const next = steer.replace(/\s+/g, " ").trim();
    if (next.length > STEER_MAX) {
      setSteerError(LONG_STEER_MESSAGE);
      return;
    }
    setSteerError("");
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("steer", next);
    run(() => differentIdeasAction(body));
  }

  function onSave(idea: IdeaCard) {
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("ideaId", idea.id);
    body.set("saved", idea.saved ? "0" : "1");
    run(() => setIdeaSavedAction(body));
  }

  function onClear() {
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    run(async () => {
      const result = await clearSavedIdeasAction(body);
      if (!result.error) setConfirmClear(false);
      return result;
    });
  }

  function onRemix(ideaId: string) {
    const next = change.replace(/\s+/g, " ").trim();
    if (!next) {
      setChangeError(EMPTY_REMIX_MESSAGE);
      return;
    }
    if (next.length > STEER_MAX) {
      setChangeError(LONG_STEER_MESSAGE);
      return;
    }
    setChangeError("");
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("ideaId", ideaId);
    body.set("change", next);
    run(async () => {
      const result = await remixIdeaAction(body);
      if (!result.error) {
        setRemixFor("");
        setChange("");
      }
      return result;
    });
  }

  return (
    <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1>{ideasHeading(mode)}</h1>
          <p className="mt-2 text-muted">{ideasIntro(mode, imageCount, linkCount)}</p>
          {savedCount > 0 ? (
            <div className="mt-3">
              {confirmClear ? (
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Clear saved ideas">
                  <p className="text-sm">Clear every idea you saved for later?</p>
                  <button type="button" className={`${button} ${small}`} disabled={pending} onClick={onClear}>
                    Clear them
                  </button>
                  <button
                    type="button"
                    className={ghost}
                    disabled={pending}
                    onClick={() => setConfirmClear(false)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={`${button} ${small}`}
                  disabled={pending}
                  onClick={() => setConfirmClear(true)}
                >
                  Clear saved ideas
                </button>
              )}
            </div>
          ) : null}
        </div>
        <Link href="/" className={`${button} no-underline`}>
          Change what I shared
        </Link>
      </div>
      {notices.length > 0 ? (
        <ul className="mt-4 grid gap-1 text-sm text-acorn" role="status">
          {notices.map((notice) => (
            <li key={notice}>{notice}</li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-4">
        {ideas.map((idea) => (
          <article key={idea.id} className="grid content-start gap-2.5 rounded-[14px] border border-line bg-bg p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-fit rounded-full bg-leaf px-2 py-0.5 text-xs font-semibold text-oak">{idea.source}</span>
              {idea.saved ? (
                <span className="w-fit rounded-full border border-oak px-2 py-0.5 text-xs font-semibold text-oak">Saved</span>
              ) : null}
            </div>
            <h3 className="text-[17px]">{idea.title}</h3>
            <p className="font-display text-xl leading-tight font-semibold">&ldquo;{idea.hook}&rdquo;</p>
            <p className="text-sm text-muted">{idea.why}</p>
            {idea.remix ? (
              <p className="text-sm">
                <b>Remixed:</b> {idea.remix}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={`${primary} ${small}`}
                disabled={pending}
                onClick={() => {
                  const body = new FormData();
                  body.set("workspaceId", workspaceId);
                  body.set("ideaId", idea.id);
                  run(async () => {
                    const result = await pickIdeaAction(body);
                    if (!result.error) router.push("/shape");
                    return result;
                  });
                }}
              >
                Use this
              </button>
              <button
                type="button"
                className={`${button} ${small}`}
                disabled={pending}
                onClick={() => {
                  setChangeError("");
                  setChange("");
                  setRemixFor((current) => (current === idea.id ? "" : idea.id));
                }}
              >
                Remix
              </button>
              <button
                type="button"
                className={ghost}
                disabled={pending}
                onClick={() => {
                  const body = new FormData();
                  body.set("workspaceId", workspaceId);
                  body.set("ideaId", idea.id);
                  run(() => moreIdeasAction(body));
                }}
              >
                More like this
              </button>
              <button
                type="button"
                className={idea.saved ? `${button} ${small}` : ghost}
                disabled={pending}
                aria-pressed={idea.saved}
                onClick={() => onSave(idea)}
              >
                {idea.saved ? "Unsave" : "Save for later"}
              </button>
            </div>
            {remixFor === idea.id ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor={`rx-${idea.id}`}>
                  What would you change?
                </label>
                <input
                  id={`rx-${idea.id}`}
                  value={change}
                  onChange={(event) => {
                    setChange(event.target.value);
                    setChangeError("");
                  }}
                  placeholder="For example: make it about my dad's recipe"
                  className={`${control} min-w-[200px] flex-1`}
                />
                <button type="button" className={`${button} ${small}`} disabled={pending} onClick={() => onRemix(idea.id)}>
                  Remix
                </button>
              </div>
            ) : null}
            {changeError && remixFor === idea.id ? (
              <p role="alert" className="text-sm text-danger">
                {changeError}
              </p>
            ) : null}
          </article>
        ))}
        <div className="grid content-start gap-3 rounded-[14px] border border-dashed border-line bg-panel p-5">
          <h3>Not quite?</h3>
          <label className="text-sm font-semibold" htmlFor="steer">
            Steer the ideas
          </label>
          <input
            id="steer"
            value={steer}
            onChange={(event) => {
              setSteer(event.target.value);
              setSteerError("");
            }}
            placeholder="For example: funnier, about the neighbors, no recipes"
            className={control}
          />
          {steerError ? (
            <p role="alert" className="text-sm text-danger">
              {steerError}
            </p>
          ) : null}
          <button type="button" className={`${button} w-fit`} disabled={pending} onClick={onDifferent}>
            {pending ? "Finding ideas…" : "Show different ideas"}
          </button>
        </div>
      </div>
    </main>
  );
}
