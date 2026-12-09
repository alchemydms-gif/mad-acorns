// Share one handle's finished picture and the caption that handle would post.
// Later work can add separate copy buttons, X and Threads links, and a checklist,
// and can size the JPEG for each platform. This file does neither.

import { isDraftImageUrl } from "@/lib/draft-image";
import { SHARE_FAILED, postedCaptionText } from "@/lib/post-view";

const JPEG_PROBE = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

export type ShareToast = "copied" | "clipboard-failed";

export type ShareTapResult =
  | { kind: "shared" | "cancelled"; toast: ShareToast }
  | { kind: "failed"; toast: ShareToast; message: string };

type SharePayload = { files: File[] };

// Phones that can hand a file to the system share sheet get Share.
// Everywhere else gets Download picture and Copy caption.
export function shareFilesSupported(nav: { share?: (data?: SharePayload) => Promise<void>; canShare?: (data?: SharePayload) => boolean }): boolean {
  if (typeof nav.share !== "function" || typeof nav.canShare !== "function" || typeof File === "undefined") return false;
  try {
    const probe = new File([JPEG_PROBE], "probe.jpg", { type: "image/jpeg" });
    return nav.canShare({ files: [probe] }) === true;
  } catch {
    return false;
  }
}

// The same string the caption counter measures: hashtags only on platforms that post them.
export function shareClipboardText(input: { platform: string; caption: string; hashtags: readonly string[] }): string {
  return postedCaptionText(input.platform, input.caption, input.hashtags);
}

export function shareFileName(handleName: string, when: Date): string {
  const slug = handleName
    .trim()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const name = slug || "post";
  const year = when.getFullYear();
  const month = String(when.getMonth() + 1).padStart(2, "0");
  const day = String(when.getDate()).padStart(2, "0");
  return `${name}-${year}-${month}-${day}.jpg`;
}

export function shareFile(blob: Blob, handleName: string, when: Date = new Date()): File {
  return new File([blob], shareFileName(handleName, when), { type: "image/jpeg" });
}

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export function shareSheetOutcome(error: unknown): "cancelled" | "failed" {
  if (typeof error === "object" && error !== null && "name" in error && error.name === "AbortError") return "cancelled";
  return "failed";
}

// Both calls start in this turn. The caller must invoke this directly from the tap,
// before any await, so Safari still treats the share sheet as part of the gesture.
export function beginShare(input: {
  file: File;
  text: string;
  writeClipboard: (text: string) => Promise<void>;
  share: (data: SharePayload) => Promise<void>;
}): { clipboard: Promise<void>; share: Promise<void> } {
  let clipboard: Promise<void>;
  try {
    clipboard = input.writeClipboard(input.text);
  } catch (error) {
    clipboard = Promise.reject(error);
  }
  let share: Promise<void>;
  try {
    share = input.share({ files: [input.file] });
  } catch (error) {
    share = Promise.reject(error);
  }
  return { clipboard, share };
}

export function startClipboardWrite(text: string, clipboard: Pick<Clipboard, "write" | "writeText"> | undefined): Promise<void> {
  if (!clipboard) return Promise.reject(new Error("clipboard"));
  if (typeof clipboard.write === "function" && typeof ClipboardItem !== "undefined") {
    try {
      const blob = new Blob([text], { type: "text/plain" });
      return clipboard.write([new ClipboardItem({ "text/plain": Promise.resolve(blob) })]);
    } catch {
      // Some browsers only accept writeText. Fall through.
    }
  }
  if (typeof clipboard.writeText === "function") return clipboard.writeText(text);
  return Promise.reject(new Error("clipboard"));
}

export async function shareTapResult(pending: { clipboard: Promise<void>; share: Promise<void> }): Promise<ShareTapResult> {
  const toast: ShareToast = await pending.clipboard.then(
    () => "copied",
    () => "clipboard-failed",
  );
  try {
    await pending.share;
    return { kind: "shared", toast };
  } catch (error) {
    if (shareSheetOutcome(error) === "cancelled") return { kind: "cancelled", toast };
    return { kind: "failed", toast, message: SHARE_FAILED };
  }
}

export async function jpegBlob(source: Blob): Promise<Blob> {
  const bytes = new Uint8Array(await source.arrayBuffer());
  if (isJpeg(bytes)) return new Blob([bytes], { type: "image/jpeg" });
  return encodeJpeg(bytes, source.type);
}

// The page already holds a short-lived signed link. Fetch that. Never a public object URL.
export async function prepareShareBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  if (!isDraftImageUrl(url)) throw new Error("picture");
  const response = await fetch(url, { signal, credentials: "omit" });
  if (!response.ok) throw new Error("picture");
  return jpegBlob(await response.blob());
}

async function encodeJpeg(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<Blob> {
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") throw new Error("picture");
  const bitmap = await createImageBitmap(new Blob([bytes], { type: type || "image/png" }));
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("picture");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("picture"))), "image/jpeg", 0.92);
    });
    return blob.type === "image/jpeg" ? blob : new Blob([await blob.arrayBuffer()], { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}
