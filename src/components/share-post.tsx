"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import {
  ATTACH_PICTURE_HINT,
  howToPost,
  intentPostHref,
  postingCopy,
  xTrimNote,
} from "@/lib/posting-copy";
import {
  COPY_ALT_TEXT,
  COPY_ALT_TOAST,
  COPY_CAPTION,
  COPY_CAPTION_TOAST,
  COPY_FAILED,
  COPY_HASHTAGS,
  COPY_HASHTAGS_TOAST,
  DOWNLOAD_PICTURE,
  HOW_TO_POST_LABEL,
  POST_ON_THREADS,
  POST_ON_X,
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
  altText,
}: {
  imageUrl: string | null;
  handleName: string;
  platform: string;
  caption: string;
  hashtags: readonly string[];
  altText: string;
}) {
  const mode = useSyncExternalStore(subscribeShareSupport, readShareMode, () => "pending" as const);
  const [ready, setReady] = useState<{ url: string; blob: Blob } | null>(null);
  const [problem, setProblem] = useState<{ url: string; message: string } | null>(null);
  const [toast, setToast] = useState("");
  const [shareError, setShareError] = useState("");
  const [copyError, setCopyError] = useState("");
  const [offerFallback, setOfferFallback] = useState(false);
  const hintId = useId();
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

  const showShare = Boolean(imageUrl) && mode === "share" && !prepareError;
  const showDownload = Boolean(imageUrl) && !prepareError && (mode === "fallback" || offerFallback);
  const pieces = postingCopy({ caption, hashtags, altText });
  const posted = shareClipboardText({ platform, caption, hashtags });
  const intent = platform === "X" || platform === "Threads" ? platform : null;
  const lengthNote = intent === "X" ? xTrimNote(posted) : "";

  function onShare() {
    if (!picture || !imageUrl) return;
    const file = shareFile(picture, handleName);
    const text = shareClipboardText({ platform, caption, hashtags });
    setToast("");
    setShareError("");
    setCopyError("");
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

  function onCopy(value: string, message: string) {
    setCopyError("");
    setToast("");
    void startClipboardWrite(value, navigator.clipboard).then(
      () => setToast(message),
      () => {
        setToast("");
        setCopyError(COPY_FAILED);
      },
    );
  }

  return (
    <section aria-label="Posting" className="mt-4">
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
      {imageUrl && !picture && !prepareError ? <p className="mt-2 text-sm text-muted">{SHARE_PREPARING}</p> : null}
      <div className="mt-2 flex flex-col gap-2 min-[861px]:flex-row min-[861px]:flex-wrap">
        <button type="button" className={button} disabled={!pieces.caption} onClick={() => onCopy(pieces.caption, COPY_CAPTION_TOAST)}>
          {COPY_CAPTION}
        </button>
        {pieces.hashtags ? (
          <button type="button" className={button} onClick={() => onCopy(pieces.hashtags, COPY_HASHTAGS_TOAST)}>
            {COPY_HASHTAGS}
          </button>
        ) : null}
        {pieces.altText ? (
          <button type="button" className={button} onClick={() => onCopy(pieces.altText, COPY_ALT_TOAST)}>
            {COPY_ALT_TEXT}
          </button>
        ) : null}
      </div>
      {intent ? (
        <div className="mt-3">
          <a
            href={intentPostHref(intent, posted)}
            target="_blank"
            rel="noopener noreferrer"
            className={button}
            aria-describedby={hintId}
          >
            {intent === "X" ? POST_ON_X : POST_ON_THREADS}
          </a>
          {lengthNote ? <p className="mt-2 text-sm text-muted">{lengthNote}</p> : null}
          <p id={hintId} className="mt-2 text-sm text-muted">
            {ATTACH_PICTURE_HINT}
          </p>
        </div>
      ) : null}
      <p className="mt-3 text-sm leading-6 text-ink">
        <span className="font-semibold">{HOW_TO_POST_LABEL}. </span>
        {howToPost(platform)}
      </p>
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
      {copyError ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {copyError}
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
    </section>
  );
}
