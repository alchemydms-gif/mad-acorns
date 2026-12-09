"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ensurePhotoStartInputAction, startFromPhotoAction, storePhotoStartAction } from "@/app/shape/actions";
import { LocalPhotoThumbnail, PhotoThumbnail } from "@/components/photo-thumbnail";
import { captionOnlyCostSentence, ceilingHeading, estimateCaptionOnlyCost } from "@/lib/brief-edit";
import { COST_UNAVAILABLE_MESSAGE, PICK_HANDLE_MESSAGE } from "@/lib/brief-view";
import { preparePhotoUpload } from "@/lib/client-image-shrink";
import {
  PHOTO_NOTE_MAX,
  PHOTO_NOTE_PLACEHOLDER,
  parsePhotoNote,
} from "@/lib/photo-start";
import { uploadPhotoOriginal } from "@/lib/user-photo-client";
import {
  CHOOSE_PHOTO_MESSAGE,
  NO_PICTURE_COST_NOTE,
  ORIGINAL_MAX_BYTES,
  ORIGINAL_TOO_BIG_MESSAGE,
  PHOTO_CAPTION_NOTE,
  originalExtension,
  originalObjectPath,
  type UserPhotoChoice,
} from "@/lib/user-photo";

export type PhotoStartHandle = { id: string; name: string; platform: string };
export type PhotoStartReference = { id: string; fileName: string; url?: string };

const control = "w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink";
const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-[18px] py-2.5 font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;

function chipClass(on: boolean) {
  return `inline-flex min-h-11 items-center rounded-full border px-4 py-2 font-medium ${
    on ? "border-oak bg-leaf shadow-[inset_0_0_0_1px_var(--color-oak)]" : "border-line bg-bg"
  }`;
}

export function PhotoStartPanel({
  workspaceId,
  handles,
  photos,
  captionUsd,
}: {
  workspaceId: string;
  postInputId?: string;
  handles: readonly PhotoStartHandle[];
  photos: readonly PhotoStartReference[];
  captionUsd: number | null;
}) {
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [storedUrl, setStoredUrl] = useState("");
  const [photo, setPhoto] = useState<UserPhotoChoice | null>(null);
  const [inspirationId, setInspirationId] = useState("");
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [pending, start] = useTransition();
  const uploadSeq = useRef(0);
  const busy = preparing || pending;
  const priced =
    captionUsd === null ? null : estimateCaptionOnlyCost(captionUsd, 1, Math.max(selected.length, 1));
  const ready = Boolean(photo || inspirationId);
  const chosenReference = photos.find((item) => item.id === inspirationId);
  const previewName = fileName || localFile?.name || chosenReference?.fileName || "";
  const previewUrl = storedUrl || (inspirationId ? chosenReference?.url ?? "" : "");

  async function inputReady(): Promise<string> {
    const result = await ensurePhotoStartInputAction(workspaceId);
    if (result.error || !result.postInputId) {
      setError(result.error || "Couldn't save that photo. Try again.");
      return "";
    }
    return result.postInputId;
  }

  async function onFile(file: File | undefined) {
    if (!file || busy) return;
    const seq = uploadSeq.current + 1;
    uploadSeq.current = seq;
    setError("");
    setInspirationId("");
    setPhoto(null);
    setFileName("");
    setStoredUrl("");
    setLocalFile(file);
    if (file.size > ORIGINAL_MAX_BYTES) {
      setLocalFile(null);
      setError(ORIGINAL_TOO_BIG_MESSAGE);
      return;
    }
    if (!originalExtension(file.name)) {
      setLocalFile(null);
      setError("Use a PNG, JPEG, or WebP image.");
      return;
    }
    setPreparing(true);
    const id = await inputReady();
    if (!id) {
      setPreparing(false);
      setLocalFile(null);
      return;
    }
    const prepared = await preparePhotoUpload(file);
    if ("error" in prepared) {
      setPreparing(false);
      setLocalFile(null);
      setError(prepared.error);
      return;
    }
    const extension = originalExtension(file.name);
    const photoId = crypto.randomUUID();
    const path = extension ? originalObjectPath(workspaceId, id, photoId, extension) : "";
    const uploaded = path ? await uploadPhotoOriginal(file, path) : "Couldn't save that photo. Try again.";
    if (uploaded) {
      setPreparing(false);
      setLocalFile(null);
      setError(uploaded);
      return;
    }
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("shrunk", prepared.file);
    body.set("originalPath", path);
    body.set("fileName", file.name);
    start(async () => {
      setPreparing(false);
      const result = await storePhotoStartAction(body);
      if (seq !== uploadSeq.current) return;
      if (result.error || !result.photo) {
        setLocalFile(null);
        setError(result.error || "Couldn't save that photo. Try again.");
        return;
      }
      setError("");
      setPhoto(result.photo);
      setInspirationId("");
      setFileName(file.name);
      if (result.previewUrl) {
        setStoredUrl(result.previewUrl);
        setLocalFile(null);
      }
    });
  }

  function clearPhoto() {
    uploadSeq.current += 1;
    setError("");
    setInspirationId("");
    setPhoto(null);
    setFileName("");
    setStoredUrl("");
    setLocalFile(null);
  }

  function chooseReference(id: string, name: string) {
    if (busy) return;
    setError("");
    setInspirationId(id);
    setPhoto(null);
    setFileName(name);
    setStoredUrl("");
    setLocalFile(null);
  }

  function make() {
    const problem = parsePhotoNote(note);
    if ("error" in problem) {
      setNoteError(problem.error);
      return;
    }
    if (!ready) {
      setError(CHOOSE_PHOTO_MESSAGE);
      return;
    }
    if (selected.length === 0) {
      setError(PICK_HANDLE_MESSAGE);
      return;
    }
    setError("");
    setNoteError("");
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("note", problem.note);
    body.set("handleIds", selected.join("\n"));
    body.set("inspirationId", photo ? "" : inspirationId);
    body.set("photo", photo ? JSON.stringify(photo) : "");
    start(async () => {
      const result = await startFromPhotoAction(body);
      if (result?.error) setError(result.error);
    });
  }

  return (
    <section className="grid gap-4 rounded-[14px] bg-panel p-4" aria-label="Start from my photo">
      <div>
        <h2 className="text-lg font-semibold">Start from my photo</h2>
        <p className="mt-1 text-sm text-muted">
          The photo is the picture. Each handle gets a caption from the photo, your note, and that handle&apos;s voice.
        </p>
      </div>
      <div>
        <label className="text-sm font-semibold" htmlFor="photo-start-file">
          Upload a photo
        </label>
        <input
          id="photo-start-file"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif"
          disabled={busy}
          className="mt-1 block w-full text-sm"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void onFile(file);
          }}
        />
        {preparing ? <p className="mt-2 text-sm text-muted">Preparing photo…</p> : null}
        {localFile && !storedUrl && !inspirationId ? (
          <div className="mt-3">
            <LocalPhotoThumbnail file={localFile} disabled={busy} onRemove={clearPhoto} />
          </div>
        ) : previewUrl ? (
          <div className="mt-3">
            <PhotoThumbnail src={previewUrl} name={previewName} disabled={busy} onRemove={clearPhoto} />
          </div>
        ) : null}
        {photos.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-3" role="radiogroup" aria-label="Previous photos">
            {photos.map((item) => (
              <label key={item.id} title={item.fileName} className="relative size-20">
                <input
                  type="radio"
                  name="photo-start-reference"
                  value={item.id}
                  aria-label={item.fileName}
                  checked={inspirationId === item.id}
                  disabled={busy}
                  onChange={() => chooseReference(item.id, item.fileName)}
                  className="peer absolute inset-0 z-10 cursor-pointer opacity-0"
                />
                {item.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.url}
                    alt=""
                    className="size-20 rounded-[10px] border border-line object-cover peer-checked:ring-2 peer-checked:ring-oak"
                  />
                ) : (
                  <span className="sr-only">{item.fileName}</span>
                )}
              </label>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">No previous photos yet. You can still upload one here.</p>
        )}
      </div>
      <div>
        <label className="text-sm font-semibold" htmlFor="photo-start-note">
          Note <span className="font-normal text-muted">(optional)</span>
        </label>
        <input
          id="photo-start-note"
          type="text"
          value={note}
          maxLength={PHOTO_NOTE_MAX}
          placeholder={PHOTO_NOTE_PLACEHOLDER}
          autoComplete="off"
          aria-invalid={Boolean(noteError)}
          onChange={(event) => {
            setNote(event.target.value.replace(/[\r\n]/g, " "));
            setNoteError("");
          }}
          className={`${control} mt-1`}
        />
        <p className={`mt-1 text-sm ${noteError ? "text-danger" : "text-muted"}`}>
          {Array.from(note).length.toLocaleString()} / {PHOTO_NOTE_MAX.toLocaleString()}
          {noteError ? `. ${noteError}` : ""}
        </p>
      </div>
      <div>
        <span className="text-sm font-semibold">Handles</span>
        {handles.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Handles">
            {handles.map((handle) => {
              const on = selected.includes(handle.id);
              return (
                <button
                  key={handle.id}
                  type="button"
                  className={chipClass(on)}
                  aria-pressed={on}
                  disabled={busy}
                  onClick={() =>
                    setSelected((current) =>
                      current.includes(handle.id) ? current.filter((id) => id !== handle.id) : [...current, handle.id],
                    )
                  }
                >
                  {handle.name} <span className="ml-1 text-sm text-muted">{handle.platform}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">
            Add a handle first.{" "}
            <Link href="/handles" className="font-semibold text-oak">
              Handles
            </Link>
          </p>
        )}
      </div>
      <div>
        <p className="text-sm text-muted">Maximum cost</p>
        {priced ? (
          <p className="mt-1 font-display text-2xl font-semibold text-acorn">{ceilingHeading(priced)}</p>
        ) : (
          <p className="mt-1 text-sm">{COST_UNAVAILABLE_MESSAGE}</p>
        )}
        {selected.length > 0 ? <p className="mt-1 text-sm">{captionOnlyCostSentence(1, selected.length)}</p> : null}
        <p className="mt-2 text-sm text-muted">{NO_PICTURE_COST_NOTE}</p>
        <p className="mt-1 text-sm text-muted">{PHOTO_CAPTION_NOTE}</p>
      </div>
      <button type="button" className={primary} disabled={busy || !ready || selected.length === 0} onClick={make}>
        {pending ? "Writing the caption…" : "Make the post"}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </section>
  );
}
