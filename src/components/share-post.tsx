"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  DOWNLOAD_PICTURE,
  SHARE_CLIPBOARD_FAILED,
  SHARE_FAILED,
  SHARE_POST,
  SHARE_PREPARE_FAILED,
  SHARE_PREPARING,
  SHARE_TOAST,
} from "@/lib/post-view";
import { isDraftImageUrl } from "@/lib/draft-image";
import {
  beginShare,
  prepareShareBlob,
  shareClipboardText,
  shareFile,
  shareFilesSupported,
  shareTapResult,
  startClipboardWrite,
} from "@/lib/share-post";

const button =
  "inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-[18px] py-2.5 font-semibold text-ink no-underline min-[861px]:w-auto disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;

function subscribeShareSupport() {
  return () => undefined;
}

// "pending" on the server so a phone does not flash the laptop buttons.
function readShareMode(): "share" | "fallback" {
  return shareFilesSupported(navigator) ? "share" : "fallback";
}

export function SharePost({
  imageUrl,
  handleName,
  platform,
  caption,
  hashtags,
}: {
  imageUrl: string | null;
  handleName: string;
  platform: string;
  caption: string;
  hashtags: readonly string[];
}) {
  const mode = useSyncExternalStore(subscribeShareSupport, readShareMode, () => "pending" as const);
  const [ready, setReady] = useState<{ url: string; blob: Blob } | null>(null);
  const [problem, setProblem] = useState<{ url: string; message: string } | null>(null);
  const [toast, setToast] = useState("");
  const [shareError, setShareError] = useState("");
  const [offerFallback, setOfferFallback] = useState(false);
  const picture = ready?.url === imageUrl ? ready.blob : null;
  const prepareError = imageUrl && !isDraftImageUrl(imageUrl) ? SHARE_PREPARE_FAILED : problem?.url === imageUrl ? problem.message : "";

  useEffect(() => {
    if (!imageUrl || !isDraftImageUrl(imageUrl)) return;
    const controller = new AbortController();
    let cancelled = false;
    void prepareShareBlob(imageUrl, controller.signal).then(
      (blob) => {
        if (!cancelled) setReady({ url: imageUrl, blob });
      },
      () => {
        if (!cancelled && !controller.signal.aborted) setProblem({ url: imageUrl, message: SHARE_PREPARE_FAILED });
      },
    );
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [imageUrl]);

  if (!imageUrl) return null;

  const showShare = mode === "share" && !prepareError;
  const showDownload = !prepareError && (mode === "fallback" || offerFallback);

  function onShare() {
    if (!picture || !imageUrl) return;
    const file = shareFile(picture, handleName);
    const text = shareClipboardText({ platform, caption, hashtags });
    setToast("");
    setShareError("");
    const pending = beginShare({
      file,
      text,
      writeClipboard: (value) => startClipboardWrite(value, navigator.clipboard),
      share: (data) => {
        if (typeof navigator.share !== "function") return Promise.reject(new Error("share"));
        return navigator.share(data);
      },
    });
    void shareTapResult(pending).then((result) => {
      setToast(result.toast === "copied" ? SHARE_TOAST : SHARE_CLIPBOARD_FAILED);
      if (result.kind === "failed") {
        setShareError(result.message || SHARE_FAILED);
        setOfferFallback(true);
      }
    });
  }

  function onDownload() {
    if (!picture) return;
    const file = shareFile(picture, handleName);
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-2">
        {showShare ? (
          <button type="button" className={primary} aria-label={`${SHARE_POST} ${handleName}`} disabled={!picture} onClick={onShare}>
            {SHARE_POST}
          </button>
        ) : null}
        {showDownload ? (
          <button
            type="button"
            className={button}
            aria-label={`${DOWNLOAD_PICTURE} for ${handleName}`}
            disabled={!picture}
            onClick={onDownload}
          >
            {DOWNLOAD_PICTURE}
          </button>
        ) : null}
      </div>
      {!picture && !prepareError ? <p className="mt-2 text-sm text-muted">{SHARE_PREPARING}</p> : null}
      {prepareError ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {prepareError}
        </p>
      ) : null}
      {shareError ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {shareError}
        </p>
      ) : null}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={toast ? "mt-3 rounded-[12px] bg-oak px-4 py-3 text-base font-semibold text-on-oak" : "sr-only"}
      >
        {toast}
      </div>
    </div>
  );
}
