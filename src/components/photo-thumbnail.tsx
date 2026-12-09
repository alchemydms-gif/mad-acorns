"use client";

import { useEffect, useState, type ReactNode } from "react";

export const SELECTED_PHOTO_ALT = "Selected photo";
export const REMOVE_PHOTO_LABEL = "Remove photo";

// Replaces the current object URL. The previous one is revoked.
// A cleared file revokes the preview and returns an empty address.
export function swapObjectUrl(current: string, file: File | null): string {
  if (current) URL.revokeObjectURL(current);
  if (!file) return "";
  return URL.createObjectURL(file);
}

export function useObjectUrl(file: File | null): string {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = file ? URL.createObjectURL(file) : "";
    // The object URL lives outside React. Publish it, then revoke that exact URL on change or unmount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(next);
    return () => {
      if (next) URL.revokeObjectURL(next);
    };
  }, [file]);
  return url;
}

export function PhotoThumbnail({
  src,
  name = "",
  alt = SELECTED_PHOTO_ALT,
  onRemove,
  disabled = false,
  removeLabel = REMOVE_PHOTO_LABEL,
}: {
  src: string;
  name?: string;
  alt?: string;
  onRemove?: () => void;
  disabled?: boolean;
  removeLabel?: string;
}) {
  const tip = name.trim();
  return (
    <div className="relative size-20 shrink-0">
      {/* Signed and blob URLs must not be rewritten by the image optimizer. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} title={tip || undefined} className="size-20 rounded-[10px] border border-line object-cover" />
      {onRemove ? (
        <button
          type="button"
          aria-label={removeLabel}
          title={tip || undefined}
          disabled={disabled}
          onClick={onRemove}
          className="absolute -top-1 -right-1 z-10 grid size-11 cursor-pointer place-items-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span aria-hidden="true" className="grid size-7 place-items-center rounded-full border border-line bg-bg text-base leading-none text-ink">
            ×
          </span>
        </button>
      ) : null}
    </div>
  );
}

export function PhotoThumbnailRow({ children, label }: { children: ReactNode; label: string }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-3 py-1 pr-1" aria-label={label}>
      {children}
    </ul>
  );
}

export function LocalPhotoThumbnail({
  file,
  onRemove,
  disabled = false,
  removeLabel,
}: {
  file: File;
  onRemove?: () => void;
  disabled?: boolean;
  removeLabel?: string;
}) {
  const src = useObjectUrl(file);
  if (!src) return null;
  return <PhotoThumbnail src={src} name={file.name} onRemove={onRemove} disabled={disabled} removeLabel={removeLabel} />;
}
