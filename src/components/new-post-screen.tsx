"use client";

import { useActionState, useRef, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { startIdeasAction } from "@/app/ideas/actions";
import {
  addLinkAction,
  addPhotoAction,
  continueDraftAction,
  removeInspirationAction,
  saveNoteAction,
} from "@/app/new-post/actions";
import { preparePhotoUpload } from "@/lib/client-image-shrink";
import { emptyIdeaAction } from "@/lib/idea-view";
import { PHOTO_START_LABEL } from "@/lib/photo-start";
import { PhotoStartPanel, type PhotoStartHandle, type PhotoStartReference } from "@/components/photo-start-panel";
import { LocalPhotoThumbnail, PhotoThumbnail, PhotoThumbnailRow } from "@/components/photo-thumbnail";
import {
  emptyPostInputAction,
  linkProblem,
  noteProblem,
  parseNote,
  PHOTO_MAX_COUNT,
  TOO_MANY_PHOTOS_MESSAGE,
  UNREADABLE_LINK_MESSAGE,
} from "@/lib/post-inputs";

export type InspirationView =
  | { id: string; kind: "image"; label: string; url: string }
  | { id: string; kind: "link"; label: string; unreadable: boolean };

const control = "w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink";
const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-line bg-bg px-[18px] py-2.5 font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;
const small = "min-h-9 px-3 py-1.5 text-sm";
const ghost =
  "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-[10px] px-3 py-1.5 text-sm font-semibold text-oak disabled:cursor-not-allowed disabled:opacity-50";
const PREPARING_PHOTO = "Preparing photo…";

function IdeaButtons({
  busy,
  pending,
  photoOpen,
  onPhoto,
}: {
  busy: boolean;
  pending: boolean;
  photoOpen: boolean;
  onPhoto: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      <button type="submit" name="mode" value="shared" className={primary} disabled={busy || pending}>
        {pending ? "Finding ideas…" : "Show me ideas"}
      </button>
      <button type="submit" name="mode" value="inspire" className={button} disabled={busy || pending}>
        {pending ? "Finding ideas…" : "I've got nothing, inspire me"}
      </button>
      <button type="button" className={photoOpen ? primary : button} aria-pressed={photoOpen} disabled={busy || pending} onClick={onPhoto}>
        {PHOTO_START_LABEL}
      </button>
    </div>
  );
}

function FieldError({ id, message }: { id: string; message: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-sm text-danger">
      {message}
    </p>
  );
}

export function NewPostScreen({
  workspaceId,
  note,
  items,
  photoError = "",
  continueDraft = false,
  postInputId = "",
  handles = [],
  referencePhotos = [],
  photoCaptionUsd = null,
}: {
  workspaceId: string;
  note: string;
  items: readonly InspirationView[];
  photoError?: string;
  continueDraft?: boolean;
  postInputId?: string;
  handles?: readonly PhotoStartHandle[];
  referencePhotos?: readonly PhotoStartReference[];
  photoCaptionUsd?: number | null;
}) {
  const [draft, setDraft] = useState(note);
  const [seenNote, setSeenNote] = useState(note);
  const [noteError, setNoteError] = useState("");
  const [noteNotice, setNoteNotice] = useState("");
  const [linkText, setLinkText] = useState("");
  const [linkError, setLinkError] = useState("");
  const [linkNotice, setLinkNotice] = useState("");
  const [fileError, setFileError] = useState("");
  const [linkState, submitLink, linkPending] = useActionState(addLinkAction, emptyPostInputAction);
  const [ideaState, submitIdeas, ideaPending] = useActionState(startIdeasAction, emptyIdeaAction);
  const [seenLink, setSeenLink] = useState(linkState);
  const [savingNote, startNoteSave] = useTransition();
  const [uploading, startUpload] = useTransition();
  const [preparing, setPreparing] = useState(false);
  const [pendingPhotos, setPendingPhotos] = useState<File[]>([]);
  const [photoOpen, setPhotoOpen] = useState(false);
  const skippedPhotos = useRef(new Set<string>());

  if (note !== seenNote) {
    setSeenNote(note);
    setDraft((current) => {
      if (current === seenNote) return note;
      try {
        if (parseNote(current) === note) return note;
      } catch {
        return current;
      }
      return current;
    });
  }
  if (linkState !== seenLink) {
    setSeenLink(linkState);
    if (linkState.added) {
      setLinkText("");
      setLinkError("");
      setLinkNotice(linkState.notice ?? "");
    } else if (linkState.error) {
      setLinkNotice("");
      if (linkState.field === "note") setNoteError(linkState.error);
      else setLinkError(linkState.error);
    }
  }

  const busy = savingNote || linkPending || uploading || preparing;
  const shownFileError = fileError || photoError;
  const showContinue = continueDraft && note.trim() === "" && draft.trim() === "";

  function onNoteBlur() {
    const problem = noteProblem(draft);
    if (problem) {
      setNoteError(problem);
      setNoteNotice("");
      return;
    }
    const parsed = parseNote(draft);
    setDraft(parsed);
    setNoteError("");
    if (parsed === note) return;
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("note", parsed);
    startNoteSave(async () => {
      const result = await saveNoteAction(body);
      if (result.error) {
        setNoteError(result.error);
        setNoteNotice("");
        return;
      }
      setNoteNotice(result.notice ?? "");
    });
  }

  function onIdeas(event: FormEvent<HTMLFormElement>) {
    const problem = noteProblem(draft);
    if (problem) {
      event.preventDefault();
      setNoteError(problem);
      setNoteNotice("");
    }
  }

  function onSubmitLink(event: FormEvent<HTMLFormElement>) {
    const problem = linkProblem(linkText);
    if (problem) {
      event.preventDefault();
      setLinkError(problem);
      setLinkNotice("");
      return;
    }
    const noteIssue = noteProblem(draft);
    if (noteIssue) {
      event.preventDefault();
      setNoteError(noteIssue);
      setNoteNotice("");
      return;
    }
    setLinkError("");
    setDraft(parseNote(draft));
  }

  function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const files = [...(input.files ?? [])];
    input.value = "";
    if (files.length === 0) return;
    const noteIssue = noteProblem(draft);
    if (noteIssue) {
      setNoteError(noteIssue);
      setNoteNotice("");
      return;
    }
    const images = items.filter((item) => item.kind === "image").length;
    if (images + files.length > PHOTO_MAX_COUNT) {
      setFileError(TOO_MANY_PHOTOS_MESSAGE);
      return;
    }
    const parsed = parseNote(draft);
    setDraft(parsed);
    setFileError("");
    setNoteError("");
    setPreparing(true);
    setPendingPhotos(files);
    void uploadPhotos(files, parsed);
  }

  function photoKey(file: File) {
    return `${file.name}:${file.size}:${file.lastModified}`;
  }

  function dropPending(file: File) {
    skippedPhotos.current.add(photoKey(file));
    setPendingPhotos((current) => current.filter((item) => photoKey(item) !== photoKey(file)));
  }

  async function uploadPhotos(files: File[], noteText: string) {
    const ready: { original: File; file: File }[] = [];
    try {
      for (const file of files) {
        if (skippedPhotos.current.has(photoKey(file))) continue;
        let prepared: Awaited<ReturnType<typeof preparePhotoUpload>>;
        try {
          prepared = await preparePhotoUpload(file);
        } catch {
          setFileError(`${file.name}: Couldn't prepare this image. Try a PNG or JPEG.`);
          setPendingPhotos([]);
          return;
        }
        if ("error" in prepared) {
          setFileError(`${file.name}: ${prepared.error}`);
          setPendingPhotos([]);
          return;
        }
        if (skippedPhotos.current.has(photoKey(file))) continue;
        ready.push({ original: file, file: prepared.file });
      }
    } finally {
      setPreparing(false);
    }
    if (ready.length === 0) {
      setPendingPhotos([]);
      return;
    }
    startUpload(async () => {
      try {
        for (const item of ready) {
          if (skippedPhotos.current.has(photoKey(item.original))) continue;
          const body = new FormData();
          body.set("workspaceId", workspaceId);
          body.set("note", noteText);
          body.set("file", item.file);
          const result = await addPhotoAction(body);
          if (result.error) {
            if (result.field === "note") setNoteError(result.error);
            else setFileError(`${item.original.name}: ${result.error}`);
            return;
          }
        }
      } finally {
        setPendingPhotos([]);
        skippedPhotos.current.clear();
      }
    });
  }

  function onRemove(id: string) {
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("inspirationId", id);
    body.set("note", noteProblem(draft) ? draft : parseNote(draft));
    setFileError("");
    startUpload(async () => {
      const result = await removeInspirationAction(body);
      if (!result.error) return;
      if (result.field === "note") setNoteError(result.error);
      else setFileError(result.error);
    });
  }

  return (
    <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
      <div className="grid max-w-3xl gap-3">
        <h1>What&apos;s on your mind?</h1>
        <p className="text-muted">
          Half a thought is fine. Add a photo, a screenshot or a link if something inspired you. Or add nothing at
          all.
        </p>
        {draft.trim() === "" && items.length === 0 ? (
          <p className="text-sm text-muted">
            New here?{" "}
            <Link href="/how-to" className="font-semibold text-oak">
              How-to
            </Link>
          </p>
        ) : null}
        {showContinue ? (
          <form action={continueDraftAction}>
            <input type="hidden" name="workspaceId" value={workspaceId} />
            <button type="submit" className="inline-flex min-h-9 items-center text-sm font-semibold text-oak">
              Continue your last draft
            </button>
          </form>
        ) : null}
        <label className="sr-only" htmlFor="mind">
          What&apos;s on your mind
        </label>
        <textarea
          id="mind"
          name="note"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setNoteError("");
            setNoteNotice("");
          }}
          onBlur={onNoteBlur}
          placeholder="Something that happened, something you saw, something you want to share…"
          aria-invalid={Boolean(noteError)}
          aria-describedby={noteError ? "mind-error" : undefined}
          className={`${control} min-h-[110px] resize-y text-lg`}
        />
        <FieldError id="mind-error" message={noteError} />
        {noteNotice ? (
          <p role="status" className="text-sm text-muted">
            {noteNotice}
          </p>
        ) : null}

        <div className="rounded-[14px] bg-panel p-4">
          <h2 className="text-lg font-semibold">
            Inspiration <span className="text-sm font-normal text-muted">(optional)</span>
          </h2>
          {items.some((item) => item.kind === "image") || pendingPhotos.length > 0 ? (
            <PhotoThumbnailRow label="Selected photos">
              {items.map((item) =>
                item.kind === "image" ? (
                  <li key={item.id}>
                    <PhotoThumbnail src={item.url} name={item.label} disabled={busy} onRemove={() => onRemove(item.id)} />
                  </li>
                ) : null,
              )}
              {pendingPhotos.map((file) => (
                <li key={photoKey(file)}>
                  <LocalPhotoThumbnail file={file} disabled={busy} onRemove={() => dropPending(file)} />
                </li>
              ))}
            </PhotoThumbnailRow>
          ) : null}
          {items.some((item) => item.kind === "link") ? (
            <ul className="mt-3 grid gap-2">
              {items.map((item) =>
                item.kind === "link" ? (
                  <li
                    key={item.id}
                    className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 rounded-[10px] border border-line bg-bg px-2 py-1.5"
                  >
                    <span aria-hidden="true" className="grid size-11 place-items-center rounded-lg bg-leaf text-oak">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" />
                        <path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
                      </svg>
                    </span>
                    <span className="min-w-0 text-sm break-words">
                      {item.label}
                      {item.unreadable ? (
                        <>
                          <br />
                          <span className="text-[13px] font-semibold text-acorn">{UNREADABLE_LINK_MESSAGE}</span>
                        </>
                      ) : null}
                    </span>
                    <button
                      type="button"
                      className={ghost}
                      aria-label={`Remove ${item.label}`}
                      disabled={busy}
                      onClick={() => onRemove(item.id)}
                    >
                      ✕
                    </button>
                  </li>
                ) : null,
              )}
            </ul>
          ) : null}
          <div className="mt-3">
            <label className={`${button} ${small}`} htmlFor="up">
              Add photos or screenshots
            </label>
            <input
              id="up"
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              disabled={busy}
              onChange={onFiles}
            />
          </div>
          {preparing ? (
            <p role="status" className="mt-2 text-sm text-muted">
              {PREPARING_PHOTO}
            </p>
          ) : null}
          <FieldError id="photo-error" message={shownFileError} />
          <form action={submitLink} onSubmit={onSubmitLink} className="mt-2.5 flex flex-wrap items-center gap-2">
            <input type="hidden" name="workspaceId" value={workspaceId} />
            <input type="hidden" name="note" value={noteProblem(draft) ? draft : parseNote(draft)} />
            <label className="sr-only" htmlFor="lnk">
              Paste a link
            </label>
            <input
              id="lnk"
              name="link"
              type="text"
              value={linkText}
              onChange={(event) => {
                setLinkText(event.target.value);
                setLinkError("");
                setLinkNotice("");
              }}
              placeholder="Paste a link to a post or web page"
              autoComplete="off"
              aria-invalid={Boolean(linkError)}
              aria-describedby={linkError ? "link-error" : undefined}
              className={`${control} min-w-[220px] flex-1`}
            />
            <button type="submit" className={`${button} ${small}`} disabled={busy}>
              {linkPending ? "Adding…" : "Add link"}
            </button>
          </form>
          <FieldError id="link-error" message={linkError} />
          {linkNotice ? (
            <p role="status" className="mt-2 text-sm text-muted">
              {linkNotice}
            </p>
          ) : null}
          <p className="mt-2 text-sm text-muted">
            Articles and blogs work best. Instagram and TikTok links usually can&apos;t be read, so a screenshot is
            the safer bet.
          </p>
        </div>

        <form action={submitIdeas} onSubmit={onIdeas} className="grid gap-3">
          <input type="hidden" name="workspaceId" value={workspaceId} />
          <input type="hidden" name="note" value={noteProblem(draft) ? draft : parseNote(draft)} />
          <IdeaButtons
            busy={busy}
            pending={ideaPending}
            photoOpen={photoOpen}
            onPhoto={() => setPhotoOpen((open) => !open)}
          />
          {ideaState.error ? (
            <p id="ideas-error" role="alert" className="text-sm text-danger">
              {ideaState.error}
            </p>
          ) : null}
        </form>
        {photoOpen ? (
          <PhotoStartPanel
            workspaceId={workspaceId}
            postInputId={postInputId}
            handles={handles}
            photos={referencePhotos}
            captionUsd={photoCaptionUsd}
          />
        ) : null}
      </div>
    </main>
  );
}
