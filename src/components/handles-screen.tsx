"use client";

import { useRef, useState, useTransition, type ChangeEvent } from "react";
import Link from "next/link";
import { useActionState } from "react";
import {
  addHandleAction,
  addScreenshotAction,
  deleteHandleAction,
  learnStyleAction,
  removeScreenshotAction,
  renameHandleAction,
  saveProfileAction,
} from "@/app/handles/actions";
import { HandleLogoForm, LogosSection, type LogoPreview } from "@/components/logos-panel";
import { prepareScreenshotUpload } from "@/lib/client-image-shrink";
import {
  EMPTY_LEARNED_STYLE,
  avoidWordProblem,
  emptyHandleAction,
  learnedStyleNote,
  type HandleField,
} from "@/lib/handle-form";
import { DEFAULT_TONES, PLATFORMS, type Handle } from "@/lib/handles";
import {
  EXAMPLE_LIMIT,
  EXAMPLES_CHANGED,
  SCREENSHOT_LIMIT,
  examplesChangedSinceLearn,
} from "@/lib/style-source";

export type ScreenshotCard = { id: string; url: string };

const control = "w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink";
const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-[18px] py-2.5 font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;
const small = "min-h-9 px-3 py-1.5 text-sm";
const ghost =
  "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-[10px] px-3 py-1.5 text-sm font-semibold text-oak";
const PREPARING_SCREENSHOT = "Preparing screenshot…";

function chipClass(on: boolean) {
  return `inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 py-[9px] font-medium ${
    on ? "border-oak bg-leaf text-ink shadow-[inset_0_0_0_1px_var(--oak)]" : "border-line bg-bg text-ink"
  }`;
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-sm text-danger">
      {message}
    </p>
  );
}

function AddHandleForm({ workspaceId }: { workspaceId: string }) {
  const [state, action, pending] = useActionState(addHandleAction, emptyHandleAction);
  const [platform, setPlatform] = useState<string>(PLATFORMS[0]);
  const [name, setName] = useState("");
  const nameError = state.field === "name" ? state.error : undefined;
  const platformError = state.field === "platform" ? state.error : undefined;
  return (
    <form action={action} aria-label="Add a handle" className="mt-2.5 grid gap-4">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <div className="grid gap-1.5">
        <label className="text-sm font-semibold" htmlFor="add-platform">
          Platform
        </label>
        <select
          id="add-platform"
          name="platform"
          value={platform}
          onChange={(event) => setPlatform(event.target.value)}
          className={control}
          aria-invalid={Boolean(platformError)}
        >
          {PLATFORMS.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <FieldError id="add-platform-error" message={platformError} />
      </div>
      <div className="grid gap-1.5">
        <label className="text-sm font-semibold" htmlFor="add-name">
          Handle or page name
        </label>
        <input
          id="add-name"
          name="name"
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="@yourname"
          autoComplete="off"
          aria-invalid={Boolean(nameError)}
          aria-describedby={nameError ? "add-name-error" : undefined}
          className={control}
        />
        <FieldError id="add-name-error" message={nameError} />
      </div>
      <div>
        <button type="submit" className={`${button} ${small}`} disabled={pending}>
          {pending ? "Adding…" : "Add handle"}
        </button>
        <FieldError id="add-form-error" message={state.field === "form" ? state.error : undefined} />
      </div>
      <p className="text-sm text-muted">
        A label for tagging posts. MadAcorns never signs in to your accounts or posts for you.
      </p>
    </form>
  );
}

function RenameForm({
  workspaceId,
  handle,
  onCancel,
}: {
  workspaceId: string;
  handle: Handle;
  onCancel: () => void;
}) {
  const [state, action, pending] = useActionState(renameHandleAction, emptyHandleAction);
  const [platform, setPlatform] = useState<string>(handle.platform);
  const [name, setName] = useState(handle.name);
  const nameError = state.field === "name" ? state.error : undefined;
  const platformError = state.field === "platform" ? state.error : undefined;
  return (
    <form action={action} aria-label="Change this handle" className="grid gap-4 rounded-[14px] bg-panel p-4">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="handleId" value={handle.id} />
      <div className="grid gap-1.5">
        <label className="text-sm font-semibold" htmlFor="edit-platform">
          Platform
        </label>
        <select
          id="edit-platform"
          name="platform"
          value={platform}
          onChange={(event) => setPlatform(event.target.value)}
          className={control}
          aria-invalid={Boolean(platformError)}
        >
          {PLATFORMS.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <FieldError id="edit-platform-error" message={platformError} />
      </div>
      <div className="grid gap-1.5">
        <label className="text-sm font-semibold" htmlFor="edit-name">
          Handle or page name
        </label>
        <input
          id="edit-name"
          name="name"
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="off"
          aria-invalid={Boolean(nameError)}
          aria-describedby={nameError ? "edit-name-error" : undefined}
          className={control}
        />
        <FieldError id="edit-name-error" message={nameError} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={`${primary} ${small}`} disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" className={`${button} ${small}`} onClick={onCancel}>
          Cancel
        </button>
      </div>
      <FieldError id="edit-form-error" message={state.field === "form" ? state.error : undefined} />
    </form>
  );
}

function HandleDetail({
  workspaceId,
  workspaceName,
  handle,
  screenshots,
  screenshotError,
  logos,
}: {
  workspaceId: string;
  workspaceName: string;
  handle: Handle;
  screenshots: readonly ScreenshotCard[];
  screenshotError: string;
  logos: readonly LogoPreview[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const [summary, setSummary] = useState(handle.learnedSummary);
  const [examples, setExamples] = useState(handle.examples);
  const [audience, setAudience] = useState(handle.audience);
  const [tones, setTones] = useState<string[]>(handle.defaultTones);
  const [words, setWords] = useState<string[]>(handle.wordsToAvoid);
  const [word, setWord] = useState("");
  const [wordError, setWordError] = useState("");
  const [fileError, setFileError] = useState("");
  const [dismissedSave, setDismissedSave] = useState(false);
  const [hadSummary] = useState(handle.learnedSummary.trim().length > 0);
  const [learnedFrom, setLearnedFrom] = useState(handle.learnedFrom);
  const [lastLearnedAt, setLastLearnedAt] = useState(handle.lastLearnedAt);
  const [state, save, pending] = useActionState(saveProfileAction, emptyHandleAction);
  const [seenState, setSeenState] = useState(state);
  const [learnState, learn, learning] = useActionState(learnStyleAction, emptyHandleAction);
  const [seenLearn, setSeenLearn] = useState(learnState);
  const [uploading, startUpload] = useTransition();
  const [preparing, setPreparing] = useState(false);
  if (learnState !== seenLearn) {
    setSeenLearn(learnState);
    if (learnState.learned) {
      setSummary(learnState.learned.summary);
      setExamples(learnState.learned.examples);
      setLearnedFrom(learnState.learned.learnedFrom);
      setLastLearnedAt(learnState.learned.lastLearnedAt);
    }
  }
  const hasExamples = examples.trim().length > 0 || screenshots.length > 0;
  const showSummary = hadSummary || summary.trim().length > 0;
  const stale = examplesChangedSinceLearn({
    lastLearnedAt,
    learnedFrom,
    examples,
    screenshotIds: screenshots.map((shot) => shot.id),
  });
  const learnNotice =
    learnState.learned && !stale && summary === learnState.learned.summary ? learnState.learned.notice : "";
  const shownFileError = fileError || screenshotError;
  if (state !== seenState) {
    setSeenState(state);
    if (state.saved) setDismissedSave(false);
  }
  const notice = state.saved && !dismissedSave ? "Saved." : "";

  function markDirty() {
    setDismissedSave(true);
  }

  function fieldMessage(field: HandleField): string | undefined {
    return state.field === field ? state.error : undefined;
  }

  function addWord() {
    const problem = avoidWordProblem(word, words);
    if (problem) {
      setWordError(problem);
      return;
    }
    setWords((current) => [...current, word.trim()]);
    setWord("");
    setWordError("");
    markDirty();
  }

  function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const files = [...(input.files ?? [])];
    input.value = "";
    if (files.length === 0) return;
    setFileError("");
    setPreparing(true);
    void uploadPrepared(files);
  }

  async function uploadPrepared(files: File[]) {
    const ready: File[] = [];
    try {
      for (const file of files) {
        let prepared: Awaited<ReturnType<typeof prepareScreenshotUpload>>;
        try {
          prepared = await prepareScreenshotUpload(file);
        } catch {
          setFileError(`${file.name}: Couldn't prepare this image. Try a PNG or JPEG.`);
          return;
        }
        if ("error" in prepared) {
          setFileError(`${file.name}: ${prepared.error}`);
          return;
        }
        ready.push(prepared.file);
      }
    } finally {
      setPreparing(false);
    }
    if (ready.length !== files.length) return;
    startUpload(async () => {
      for (let index = 0; index < ready.length; index += 1) {
        const file = ready[index];
        const original = files[index];
        if (!file) continue;
        const body = new FormData();
        body.set("workspaceId", workspaceId);
        body.set("handleId", handle.id);
        body.set("file", file);
        const result = await addScreenshotAction(body);
        if (result.error) {
          setFileError(`${original?.name ?? file.name}: ${result.error}`);
          return;
        }
      }
    });
  }

  function onRemoveScreenshot(screenshotId: string) {
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("handleId", handle.id);
    body.set("screenshotId", screenshotId);
    setFileError("");
    startUpload(async () => {
      const result = await removeScreenshotAction(body);
      if (result.error) setFileError(result.error);
    });
  }

  return (
    <div className="grid gap-5 rounded-[14px] border border-line bg-bg p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-semibold">{handle.name}</h2>
          <p className="mt-1 text-sm text-muted">{handle.platform}</p>
        </div>
        <div className="flex gap-1">
          <button type="button" className={ghost} onClick={() => setEditing((open) => !open)}>
            {editing ? "Close" : "Edit"}
          </button>
          <button type="button" className={`${ghost} text-danger`} onClick={() => dialogRef.current?.showModal()}>
            Remove
          </button>
        </div>
      </div>
      {editing ? <RenameForm workspaceId={workspaceId} handle={handle} onCancel={() => setEditing(false)} /> : null}

      <form action={save} aria-label="Handle profile" className="grid gap-6">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <input type="hidden" name="handleId" value={handle.id} />
        {tones.map((tone, index) => (
          <input key={`${tone}-${index}`} type="hidden" name="tone" value={tone} />
        ))}
        {words.map((item, index) => (
          <input key={`${item}-${index}`} type="hidden" name="avoid" value={item} />
        ))}

        <section className="grid gap-2">
          <h3 className="text-[17px] font-semibold">What MadAcorns has picked up</h3>
          {showSummary ? (
            <>
              <label className="sr-only" htmlFor="learned-style">
                Learned style
              </label>
              <textarea
                id="learned-style"
                name="learnedSummary"
                value={summary}
                onChange={(event) => {
                  setSummary(event.target.value);
                  markDirty();
                }}
                aria-invalid={Boolean(fieldMessage("learnedSummary"))}
                className={`${control} min-h-48 resize-y`}
              />
              <FieldError id="learned-error" message={fieldMessage("learnedSummary")} />
              <p className="text-sm text-muted">{learnedStyleNote(handle.keptPostCount, hasExamples)}</p>
            </>
          ) : (
            <p className="text-sm">{EMPTY_LEARNED_STYLE}</p>
          )}
        </section>

        <section className="grid gap-2">
          <h3 className="text-[17px] font-semibold">
            Learn it from examples <span className="text-sm font-normal text-muted">(optional)</span>
          </h3>
          <p className="text-sm text-muted">
            Paste a few past posts or links to them, or add screenshots. Instagram and TikTok links usually
            can&apos;t be read, so screenshots work better.
          </p>
          <p className="text-sm text-muted">
            One learn reads up to {EXAMPLE_LIMIT} posts and the {SCREENSHOT_LIMIT} newest screenshots.
          </p>
          <label className="sr-only" htmlFor="examples">
            Examples
          </label>
          <textarea
            id="examples"
            name="examples"
            value={examples}
            onChange={(event) => {
              setExamples(event.target.value);
              markDirty();
            }}
            placeholder="Paste past posts or links, one per line"
            aria-invalid={Boolean(fieldMessage("examples"))}
            className={`${control} min-h-[90px] resize-y`}
          />
          <FieldError id="examples-error" message={fieldMessage("examples")} />
          <div className="flex flex-wrap items-center gap-3">
            <label className={`${button} ${small}`} htmlFor="screenshots">
              Add screenshots
            </label>
            <input
              id="screenshots"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif"
              multiple
              className="sr-only"
              disabled={uploading || preparing || learning}
              onChange={onFiles}
            />
            <button
              type="submit"
              formAction={learn}
              className={`${primary} ${small}`}
              disabled={learning || uploading || preparing || pending}
            >
              {learning ? "Learning…" : "Learn from these"}
            </button>
          </div>
          {preparing ? (
            <p role="status" className="text-sm text-muted">
              {PREPARING_SCREENSHOT}
            </p>
          ) : null}
          {stale ? (
            <p role="status" className="text-sm text-acorn">
              {EXAMPLES_CHANGED}
            </p>
          ) : null}
          {learnNotice ? (
            <p role="status" className="text-sm text-oak">
              {learnNotice}
            </p>
          ) : null}
          <FieldError id="learn-error" message={learnState.field === "learn" ? learnState.error : undefined} />
          {screenshots.length > 0 ? (
            <ul className="flex flex-wrap gap-3">
              {screenshots.map((shot, index) => (
                <li key={shot.id} className="grid justify-items-start gap-1">
                  {/* Signed URLs expire. The image optimizer must not rewrite them. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={shot.url}
                    alt={`Screenshot ${index + 1} for ${handle.name}`}
                    className="size-[72px] rounded-[10px] border border-line object-cover"
                  />
                  <button
                    type="button"
                    className={ghost}
                    disabled={uploading || preparing || learning}
                    onClick={() => onRemoveScreenshot(shot.id)}
                  >
                    Remove screenshot {index + 1}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <FieldError id="screenshot-error" message={shownFileError || undefined} />
        </section>

        <section className="grid gap-2">
          <h3 className="text-[17px] font-semibold">
            Default tone <span className="text-sm font-normal text-muted">(optional)</span>
          </h3>
          <p className="text-sm text-muted">Pre-selected on new posts. You can always change it per post.</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Default tone">
            {DEFAULT_TONES.map((tone) => {
              const on = tones.includes(tone);
              return (
                <button
                  key={tone}
                  type="button"
                  className={chipClass(on)}
                  aria-pressed={on}
                  onClick={() => {
                    setTones((current) =>
                      current.includes(tone) ? current.filter((item) => item !== tone) : [...current, tone],
                    );
                    markDirty();
                  }}
                >
                  {tone}
                </button>
              );
            })}
          </div>
          <FieldError id="tone-error" message={fieldMessage("defaultTones")} />
        </section>

        <details className="border-t border-line pt-3">
          <summary className="cursor-pointer font-semibold">
            More (optional): who it&apos;s for, words to avoid
          </summary>
          <div className="mt-3 grid gap-4">
            <div className="grid gap-1.5">
              <label className="text-sm font-semibold" htmlFor="audience">
                Who it&apos;s for
              </label>
              <input
                id="audience"
                name="audience"
                type="text"
                value={audience}
                onChange={(event) => {
                  setAudience(event.target.value);
                  markDirty();
                }}
                placeholder="For example: friends, family and other gardeners"
                aria-invalid={Boolean(fieldMessage("audience"))}
                className={control}
              />
              <FieldError id="audience-error" message={fieldMessage("audience")} />
            </div>
            <div className="grid gap-2">
              <label className="text-sm font-semibold" htmlFor="avoid-word">
                Words to avoid
              </label>
              {words.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {words.map((item, index) => (
                    <li
                      key={`${item}-${index}`}
                      className="inline-flex items-center gap-1 rounded-full bg-panel py-1 pr-1.5 pl-3 text-sm"
                    >
                      {item}
                      <button
                        type="button"
                        className="grid size-7 cursor-pointer place-items-center rounded-full text-muted"
                        aria-label={`Remove ${item}`}
                        onClick={() => {
                          setWords((current) => current.filter((_, itemIndex) => itemIndex !== index));
                          markDirty();
                        }}
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="flex flex-wrap items-center gap-3">
                <input
                  id="avoid-word"
                  type="text"
                  value={word}
                  onChange={(event) => {
                    setWord(event.target.value);
                    setWordError("");
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    addWord();
                  }}
                  placeholder="Add a word"
                  aria-invalid={Boolean(wordError || fieldMessage("wordsToAvoid"))}
                  className={`${control} min-w-[12rem] flex-1`}
                />
                <button type="button" className={`${button} ${small}`} onClick={addWord}>
                  Add
                </button>
              </div>
              <FieldError id="avoid-error" message={wordError || fieldMessage("wordsToAvoid")} />
            </div>
          </div>
        </details>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={`${primary} ${small}`} disabled={pending || learning}>
            {pending ? "Saving…" : "Save"}
          </button>
          {notice ? (
            <p role="status" className="text-sm text-oak">
              {notice}
            </p>
          ) : null}
          <FieldError id="profile-error" message={state.field === "form" ? state.error : undefined} />
        </div>
      </form>

      <HandleLogoForm workspaceId={workspaceId} handle={handle} logos={logos} />

      <dialog
        ref={dialogRef}
        aria-labelledby="remove-handle-title"
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-[14px] border border-line bg-bg p-5 text-ink shadow-[0_6px_24px_rgba(0,0,0,0.25)] backdrop:bg-black/40"
      >
        <h2 id="remove-handle-title" className="text-[22px] font-semibold">
          Remove {handle.name}?
        </h2>
        <p className="mt-2 text-sm text-muted">
          This removes the {handle.platform} label from {workspaceName}. MadAcorns never signed in to this
          account, and nothing gets posted.
        </p>
        <form action={deleteHandleAction} className="mt-4 flex flex-wrap gap-2">
          <input type="hidden" name="workspaceId" value={workspaceId} />
          <input type="hidden" name="handleId" value={handle.id} />
          <button type="submit" className={`${button} ${small} border-danger text-danger`}>
            Remove handle
          </button>
          <button type="button" className={`${button} ${small}`} onClick={() => dialogRef.current?.close()}>
            Cancel
          </button>
        </form>
      </dialog>
    </div>
  );
}

export function HandlesScreen({
  workspaceName,
  workspaceId,
  handles,
  selectedId,
  screenshots,
  screenshotError,
  removeFailed,
  logos,
  logoError,
}: {
  workspaceName: string;
  workspaceId: string;
  handles: readonly Handle[];
  selectedId: string | null;
  screenshots: readonly ScreenshotCard[];
  screenshotError: string;
  removeFailed: boolean;
  logos: readonly LogoPreview[];
  logoError: string;
}) {
  const selected = handles.find((handle) => handle.id === selectedId) ?? null;
  return (
    <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
      <h1>Handles</h1>
      <p className="mt-2 mb-6 text-muted">
        The accounts {workspaceName} makes posts for. Nothing here is required: MadAcorns picks up each
        handle&apos;s style from the posts you keep.
      </p>
      {removeFailed ? (
        <p role="alert" className="mb-4 text-sm text-danger">
          Couldn&apos;t remove that handle. Try again.
        </p>
      ) : null}
      <div className="grid items-start gap-6 min-[860px]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <aside className="rounded-[14px] bg-panel p-5">
          <h3 className="text-[17px] font-semibold">Handles</h3>
          {handles.length > 0 ? (
            <ul className="my-3 mb-6 grid gap-2">
              {handles.map((handle) => {
                const on = handle.id === selected?.id;
                return (
                  <li key={handle.id}>
                    <Link
                      href={`/handles?handle=${handle.id}`}
                      aria-current={on ? "true" : undefined}
                      className={`grid gap-0.5 rounded-[14px] border p-3 text-ink no-underline ${
                        on ? "border-oak bg-leaf" : "border-line bg-bg hover:border-oak"
                      }`}
                    >
                      <span className="font-semibold">{handle.name}</span>
                      <span className="text-sm text-muted">{handle.platform}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="my-3 mb-6 text-sm text-muted">None yet.</p>
          )}
          <h3 className="text-[17px] font-semibold">Add a handle</h3>
          <AddHandleForm workspaceId={workspaceId} />
        </aside>
        {selected ? (
          <HandleDetail
            key={selected.id}
            workspaceId={workspaceId}
            workspaceName={workspaceName}
            handle={selected}
            screenshots={screenshots}
            screenshotError={screenshotError}
            logos={logos}
          />
        ) : (
          <div className="rounded-[14px] border border-line bg-bg p-5">
            <h2 className="text-[22px] font-semibold">No handles yet</h2>
            <p className="mt-2 text-sm text-muted">
              Add a handle when you want posts tagged to an account. Nothing here is required.
            </p>
          </div>
        )}
      </div>
      <LogosSection workspaceId={workspaceId} workspaceName={workspaceName} logos={logos} logoError={logoError} />
    </main>
  );
}
