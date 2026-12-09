"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { chooseAiPictureAction, chooseReferencePhotoAction, uploadUserPhotoAction } from "@/app/shape/actions";
import { preparePhotoUpload } from "@/lib/client-image-shrink";
import type { ShapeActionResult } from "@/lib/brief-view";
import { uploadPhotoOriginal } from "@/lib/user-photo-client";
import {
  ORIGINAL_MAX_BYTES,
  ORIGINAL_TOO_BIG_MESSAGE,
  originalExtension,
  originalObjectPath,
  type PictureSource,
} from "@/lib/user-photo";

export type ReferencePhotoChoice = { id: string; fileName: string };

export function PictureSourceField({
  workspaceId,
  postInputId,
  source,
  fileName,
  photos,
  selectedInspirationId = "",
  onBusy,
  onMode,
}: {
  workspaceId: string;
  postInputId: string;
  source: PictureSource;
  fileName: string;
  photos: readonly ReferencePhotoChoice[];
  selectedInspirationId?: string;
  onBusy: (busy: boolean) => void;
  onMode: (source: PictureSource, fileName: string) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [selectedId, setSelectedId] = useState(selectedInspirationId);
  const [seenSelected, setSeenSelected] = useState(selectedInspirationId);
  if (selectedInspirationId !== seenSelected) {
    setSeenSelected(selectedInspirationId);
    setSelectedId(selectedInspirationId);
  }

  function finish(result: ShapeActionResult, next: PictureSource, name: string) {
    onBusy(false);
    if (result.error) {
      setSelectedId(selectedInspirationId);
      setError(result.error);
      return;
    }
    setError("");
    onMode(next, name);
    router.refresh();
  }

  function chooseAi() {
    if (source === "ai" || pending) return;
    setError("");
    setSelectedId("");
    onBusy(true);
    onMode("ai", "");
    start(async () => {
      const result = await chooseAiPictureAction(workspaceId);
      finish(result, "ai", "");
    });
  }

  function chooseReference(id: string, name: string) {
    if (pending) return;
    setError("");
    setSelectedId(id);
    onBusy(true);
    onMode("user_photo", name);
    start(async () => {
      const result = await chooseReferencePhotoAction(workspaceId, id);
      finish(result, "user_photo", result.error ? fileName : name);
    });
  }

  async function onFile(file: File | undefined) {
    if (!file || pending || preparing) return;
    setError("");
    if (file.size > ORIGINAL_MAX_BYTES) {
      setError(ORIGINAL_TOO_BIG_MESSAGE);
      return;
    }
    if (!originalExtension(file.name)) {
      setError("Use a PNG, JPEG, or WebP image.");
      return;
    }
    setPreparing(true);
    setSelectedId("");
    onBusy(true);
    const prepared = await preparePhotoUpload(file);
    if ("error" in prepared) {
      setPreparing(false);
      onBusy(false);
      setError(prepared.error);
      return;
    }
    const extension = originalExtension(file.name);
    const photoId = crypto.randomUUID();
    const path = extension ? originalObjectPath(workspaceId, postInputId, photoId, extension) : "";
    const uploaded = path ? await uploadPhotoOriginal(file, path) : "Couldn't save that photo. Try again.";
    setPreparing(false);
    if (uploaded) {
      onBusy(false);
      setError(uploaded);
      return;
    }
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("shrunk", prepared.file);
    body.set("originalPath", path);
    body.set("fileName", file.name);
    start(async () => {
      const result = await uploadUserPhotoAction(body);
      finish(result, "user_photo", result.error ? fileName : file.name);
    });
  }

  return (
    <fieldset className="grid gap-2 border-b border-line py-3">
      <legend className="text-sm font-semibold">Picture</legend>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label="Picture">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="picture-source"
            value="ai"
            checked={source === "ai"}
            disabled={pending || preparing}
            onChange={chooseAi}
          />
          Make an AI picture
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="picture-source"
            value="user_photo"
            checked={source === "user_photo"}
            disabled={pending || preparing}
            onChange={() => onMode("user_photo", fileName)}
          />
          Use my photo
        </label>
      </div>
      {source === "user_photo" ? (
        <div className="mt-1 flex flex-col gap-3">
          <p className="text-sm text-muted">Upload a photo, or pick one you already added. It becomes the picture. No picture cost.</p>
          <label className="text-sm font-semibold" htmlFor="use-my-photo-file">
            Upload a photo
            <input
              id="use-my-photo-file"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif"
              disabled={pending || preparing}
              className="mt-1 block w-full text-sm font-normal"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void onFile(file);
              }}
            />
          </label>
          {preparing ? <p className="text-sm text-muted">Preparing photo…</p> : null}
          {fileName ? <p className="text-sm">Using {fileName}</p> : null}
          {photos.length > 0 ? (
            <div className="flex flex-col gap-2" role="radiogroup" aria-label="Reference photos">
              {photos.map((photo) => (
                <label key={photo.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="reference-photo"
                    value={photo.id}
                    checked={source === "user_photo" && selectedId === photo.id}
                    disabled={pending || preparing}
                    onChange={() => chooseReference(photo.id, photo.fileName)}
                  />
                  {photo.fileName}
                </label>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">No reference photos yet. You can still upload one here.</p>
          )}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
