"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { chooseAiPictureAction, chooseReferencePhotoAction, clearUserPhotoAction, uploadUserPhotoAction } from "@/app/shape/actions";
import { LocalPhotoThumbnail, PhotoThumbnail } from "@/components/photo-thumbnail";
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

export type ReferencePhotoChoice = { id: string; fileName: string; url?: string };

export function PictureSourceField({
  workspaceId,
  postInputId,
  source,
  fileName,
  previewUrl = "",
  photos,
  selectedInspirationId = "",
  onBusy,
  onMode,
}: {
  workspaceId: string;
  postInputId: string;
  source: PictureSource;
  fileName: string;
  previewUrl?: string;
  photos: readonly ReferencePhotoChoice[];
  selectedInspirationId?: string;
  onBusy: (busy: boolean) => void;
  onMode: (source: PictureSource, fileName: string) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [pickedUrl, setPickedUrl] = useState("");
  const [selectedId, setSelectedId] = useState(selectedInspirationId);
  const [seenSelected, setSeenSelected] = useState(selectedInspirationId);
  const [seenPreview, setSeenPreview] = useState(previewUrl);
  const uploadSeq = useRef(0);
  if (selectedInspirationId !== seenSelected) {
    setSeenSelected(selectedInspirationId);
    setSelectedId(selectedInspirationId);
  }
  if (previewUrl !== seenPreview) {
    setSeenPreview(previewUrl);
    if (previewUrl) setLocalFile(null);
  }

  function finish(result: ShapeActionResult, next: PictureSource, name: string) {
    onBusy(false);
    if (result.error) {
      setSelectedId(selectedInspirationId);
      setLocalFile(null);
      setPickedUrl("");
      setError(result.error);
      return;
    }
    setError("");
    onMode(next, name);
    router.refresh();
  }

  function clearPhoto() {
    uploadSeq.current += 1;
    setError("");
    setSelectedId("");
    setLocalFile(null);
    setPickedUrl("");
    onBusy(true);
    start(async () => {
      const result = await clearUserPhotoAction(workspaceId);
      if (!result.error) onMode("user_photo", "");
      finish(result, "user_photo", result.error ? fileName : "");
    });
  }

  function chooseAi() {
    if (source === "ai" || pending) return;
    uploadSeq.current += 1;
    setError("");
    setSelectedId("");
    setLocalFile(null);
    setPickedUrl("");
    onBusy(true);
    onMode("ai", "");
    start(async () => {
      const result = await chooseAiPictureAction(workspaceId);
      finish(result, "ai", "");
    });
  }

  function chooseReference(id: string, name: string, url: string) {
    if (pending) return;
    uploadSeq.current += 1;
    setError("");
    setSelectedId(id);
    setLocalFile(null);
    setPickedUrl(url);
    onBusy(true);
    onMode("user_photo", name);
    start(async () => {
      const result = await chooseReferencePhotoAction(workspaceId, id);
      finish(result, "user_photo", result.error ? fileName : name);
    });
  }

  async function onFile(file: File | undefined) {
    if (!file || pending || preparing) return;
    const seq = uploadSeq.current + 1;
    uploadSeq.current = seq;
    setError("");
    setLocalFile(file);
    setPickedUrl("");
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
    setSelectedId("");
    onBusy(true);
    const prepared = await preparePhotoUpload(file);
    if ("error" in prepared) {
      setPreparing(false);
      setLocalFile(null);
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
      setLocalFile(null);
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
      if (seq !== uploadSeq.current) return;
      finish(result, "user_photo", result.error ? fileName : file.name);
    });
  }

  const chosen = photos.find((item) => item.id === selectedId);
  const shownUrl = pickedUrl || (fileName ? previewUrl : "") || chosen?.url || "";
  const shownName = fileName || localFile?.name || chosen?.fileName || "";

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
          {localFile ? (
            <LocalPhotoThumbnail file={localFile} disabled={pending || preparing} onRemove={clearPhoto} />
          ) : shownUrl ? (
            <PhotoThumbnail src={shownUrl} name={shownName} disabled={pending || preparing} onRemove={clearPhoto} />
          ) : null}
          {photos.length > 0 ? (
            <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="Reference photos">
              {photos.map((photo) => (
                <label key={photo.id} title={photo.fileName} className="relative size-20">
                  <input
                    type="radio"
                    name="reference-photo"
                    value={photo.id}
                    aria-label={photo.fileName}
                    checked={source === "user_photo" && selectedId === photo.id}
                    disabled={pending || preparing}
                    onChange={() => chooseReference(photo.id, photo.fileName, photo.url ?? "")}
                    className="peer absolute inset-0 z-10 cursor-pointer opacity-0"
                  />
                  {photo.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photo.url}
                      alt=""
                      className="size-20 rounded-[10px] border border-line object-cover peer-checked:ring-2 peer-checked:ring-oak"
                    />
                  ) : (
                    <span className="sr-only">{photo.fileName}</span>
                  )}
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
