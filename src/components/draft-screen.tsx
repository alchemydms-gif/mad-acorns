"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addLogoAgainAction, choosePictureAction, editPictureAction, keepPhotoIdeaAction, makePostAction, placeLogosAction, redoPostAction, restoreOriginalPhotoAction, rewriteAltAction, savePhotoAdjustmentsAction, saveTextAction, writeFromPhotoAction } from "@/app/shape/actions";
import { LogoPlacer } from "@/components/logo-placer";
import { SharePost } from "@/components/share-post";
import { PhotoAdjuster } from "@/components/photo-adjuster";
import { TextPlacer } from "@/components/text-placer";
import { ADD_LOGO_AGAIN, LOGO_OVERLAY_FAILED, MOVE_LOGO, MOVE_LOGOS } from "@/lib/logo-copy";
import { ADD_TEXT, EDIT_TEXT, hasAppDrawnText, type TextLayer } from "@/lib/picture-text";
import { ADJUSTING_HINT, ADJUSTING_TITLE, ADJUST_PHOTO, EDIT_ADJUSTMENTS, hasPhotoAdjustments, identityAdjustments, type PhotoAdjustments } from "@/lib/photo-adjust";
import type { PlacementEdit } from "@/lib/logo-placement";
import { COST_UNAVAILABLE_MESSAGE } from "@/lib/brief-view";
import {
  ALT_RETRY_TITLE,
  ALT_STALE_NOTE,
  BACK_TO_HISTORY,
  CAPTION_PICTURE_DRIFT,
  CAPTION_PROMPT_SENT,
  CHANGE_BRIEF,
  COPY_CAPTION,
  COPY_DONE,
  COPY_FAILED,
  EDIT_PICTURE_HINT,
  EDIT_PICTURE_TITLE,
  FINISH_POST,
  GENERATING_HINT,
  GENERATING_TITLE,
  NOTHING_POSTED,
  OPEN_PICTURE,
  PARTIAL_MESSAGE,
  PICTURE_NOTE_MAX,
  PICTURE_PROMPT_SENT,
  PROMPT_NOT_SAVED,
  REDO_BOTH_HINT,
  REDO_BOTH_TITLE,
  REDO_CAPTION_HINT,
  REDO_CAPTION_TITLE,
  REDO_IMAGE_HINT,
  REDO_IMAGE_TITLE,
  REOPENED_NOTE,
  altForPicture,
  captionBody,
  pictureNoteProblem,
  pictureVersionLabel,
  postedCaptionText,
  type DraftView,
  type PictureVersionView,
  type PiecePrompt,
} from "@/lib/post-view";
import {
  KEEP_MY_IDEA,
  KEEPING_IDEA,
  KEEPING_IDEA_HINT,
  PHOTO_FIT_WARNING,
  WRITE_FROM_PHOTO,
  WRITING_FROM_PHOTO,
  WRITING_FROM_PHOTO_HINT,
} from "@/lib/photo-fit";
import { PHOTO_NOTE_MAX, parsePhotoNote } from "@/lib/photo-start";
import { BACK_TO_ORIGINAL_PHOTO, PHOTO_BUTTONS_NOTE, PHOTO_VERSION_LABEL, REDO_BOTH_PHOTO_NOTE, YOUR_PHOTO, photoRedoBothLabel, showsOriginalPhotoButton } from "@/lib/user-photo";

const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-[18px] py-2.5 font-semibold text-ink no-underline disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;

function SavedPrompt({ title, prompts, missing }: { title: string; prompts: PiecePrompt[]; missing: boolean }) {
  if (prompts.length === 0) {
    if (!missing) return null;
    return <p className="mt-3 text-sm text-muted">{PROMPT_NOT_SAVED}</p>;
  }
  return (
    <details className="mt-3">
      <summary className="min-h-11 cursor-pointer text-sm font-semibold">{title}</summary>
      {prompts.map((item, index) => (
        <div key={`${item.label}-${index}`}>
          {prompts.length > 1 ? <p className="mt-2 text-sm font-semibold">{item.label}</p> : null}
          <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-[12px] border border-line bg-bg p-3 font-sans text-sm text-ink">
            {item.prompt}
          </pre>
        </div>
      ))}
    </details>
  );
}

export function DraftScreen({
  workspaceId,
  view,
  openPlacement = false,
  openAdjust = false,
  initialCaptionIndex = 0,
}: {
  workspaceId: string;
  view: DraftView;
  openPlacement?: boolean;
  openAdjust?: boolean;
  initialCaptionIndex?: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [choosing, startChoose] = useTransition();
  const [variantIndex, setVariantIndex] = useState(0);
  const [tabIndex, setTabIndex] = useState(initialCaptionIndex);
  const [texts, setTexts] = useState(() => view.variants.map((variant) => variant.captions.map((caption) => captionBody(caption.caption))));
  const [alts, setAlts] = useState(() => view.variants.map((variant) => variant.captions.map((caption) => caption.altText)));
  const [copied, setCopied] = useState("");
  const [copyError, setCopyError] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pictureIndex, setPictureIndex] = useState<number | null>(null);
  const [pendingPiece, setPendingPiece] = useState<"image" | "caption" | "both" | "finish" | "notes" | "precise" | "alt" | "logo" | "text" | "fit" | "keep" | "adjust" | null>(null);
  const [fitNotes, setFitNotes] = useState<Record<string, string>>({});
  const [placing, setPlacing] = useState(openPlacement);
  const [texting, setTexting] = useState(false);
  const [adjusting, setAdjusting] = useState(openAdjust);
  const [savingPlacement, setSavingPlacement] = useState(false);
  const [savingText, setSavingText] = useState(false);
  const [savingAdjust, setSavingAdjust] = useState(false);
  const [typedAlt, setTypedAlt] = useState<{ key: string; value: string } | null>(null);
  const variant = view.variants[Math.min(variantIndex, view.variants.length - 1)] ?? view.variants[0];
  const captionIndex = variant ? Math.min(tabIndex, Math.max(variant.captions.length - 1, 0)) : 0;
  const caption = variant?.captions[captionIndex];
  const text = texts[variantIndex]?.[captionIndex] ?? (caption ? captionBody(caption.caption) : "");
  const captionAlt = alts[variantIndex]?.[captionIndex] ?? caption?.altText ?? "";
  const limit = caption?.limit ?? 0;
  const posted = postedCaptionText(caption?.platform ?? "", text, caption?.hashtags ?? []);
  const postedCount = Array.from(posted).length;
  const over = limit > 0 && postedCount > limit;
  const versions: PictureVersionView[] =
    variant && variant.pictures.length > 0
      ? variant.pictures
      : variant
        ? [
            {
              id: "original",
              imageUrl: variant.imageUrl,
              modelId: "",
              prompts: variant.imagePrompts,
              switchNote: "",
              versionNote: "",
              photoNote: "",
              altText: "",
              altStale: false,
            },
          ]
        : [];
  const savedPictureIndex = variant?.chosenPictureId ? versions.findIndex((item) => item.id === variant.chosenPictureId) : -1;
  const selectedIndex =
    versions.length === 0
      ? 0
      : Math.min(pictureIndex ?? (savedPictureIndex >= 0 ? savedPictureIndex : versions.length - 1), versions.length - 1);
  const selected = versions[selectedIndex] ?? null;
  const photoPicture = selected?.source === "user_photo";
  const photoDraft = (variant?.pictures ?? []).some((item) => item.source === "user_photo");
  const canRestorePhoto = showsOriginalPhotoButton(variant?.pictures ?? []);
  const versionKey = `${variant?.draftId ?? variantIndex}:${selected?.id ?? "none"}:${selected?.altText ? "picture" : captionIndex}`;
  const alt = typedAlt?.key === versionKey ? typedAlt.value : altForPicture(selected, captionAlt);
  const shownUrl = selected?.imageUrl ?? variant?.imageUrl ?? null;
  const shownPrompts = selected?.prompts ?? variant?.imagePrompts ?? [];
  const noteCount = Array.from(note).length;
  const noteProblem = note.trim() ? pictureNoteProblem(note) : "";
  const fit = variant?.photoFit ?? null;
  const fitNote = fit && variant ? (fitNotes[variant.draftId] ?? fit.note) : "";
  const fitCount = Array.from(fitNote).length;
  const parsedFit = parsePhotoNote(fitNote);
  const fitProblem = "error" in parsedFit ? parsedFit.error : "";

  function chooseVariant(index: number) {
    setVariantIndex(index);
    setTabIndex(0);
    setPictureIndex(null);
    setPlacing(false);
    setTexting(false);
    setAdjusting(false);
    setCopied("");
    setCopyError("");
  }

  function choosePicture(index: number) {
    setPictureIndex(index);
    setPlacing(false);
    setTexting(false);
    setAdjusting(false);
  }

  function saveThisVersion(index: number) {
    const id = versions[index]?.id;
    if (!variant || !id || choosing) return;
    setPictureIndex(index);
    setPlacing(false);
    setTexting(false);
    setAdjusting(false);
    setError("");
    startChoose(async () => {
      const result = await choosePictureAction(workspaceId, variant.draftId, id);
      if (result?.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function chooseTab(index: number) {
    setTabIndex(index);
    setCopied("");
    setCopyError("");
  }

  function editText(value: string) {
    setTexts((current) => current.map((row, index) => (index === variantIndex ? row.map((item, itemIndex) => (itemIndex === captionIndex ? value : item)) : row)));
  }

  function editAlt(value: string) {
    setTypedAlt({ key: versionKey, value });
    if (!selected?.altText) {
      setAlts((current) => current.map((row, index) => (index === variantIndex ? row.map((item, itemIndex) => (itemIndex === captionIndex ? value : item)) : row)));
    }
  }

  function rewriteAlt() {
    if (!variant || !selected?.altStale) return;
    setError("");
    setPendingPiece("alt");
    start(async () => {
      const result = await rewriteAltAction(workspaceId, variant.draftId, selected.id, view.draftId);
      setPendingPiece(null);
      if (result?.error) setError(result.error);
    });
  }

  async function copy() {
    const body = postedCaptionText(caption?.platform ?? "", text, caption?.hashtags ?? []);
    try {
      await navigator.clipboard.writeText(body);
      setCopied(COPY_DONE);
      setCopyError("");
    } catch {
      setCopied("");
      setCopyError(COPY_FAILED);
    }
  }

  function keepIdea() {
    if (!variant) return;
    setError("");
    setPendingPiece("keep");
    start(async () => {
      const result = await keepPhotoIdeaAction(workspaceId, variant.draftId, view.draftId);
      setPendingPiece(null);
      if (result?.error) setError(result.error);
    });
  }

  function writeFromPhoto() {
    if (!variant || !fit) return;
    if (fitProblem) {
      setError(fitProblem);
      return;
    }
    setError("");
    setPendingPiece("fit");
    start(async () => {
      const result = await writeFromPhotoAction(workspaceId, variant.draftId, fitNote, view.draftId);
      setPendingPiece(null);
      if (result?.error) setError(result.error);
    });
  }

  function finish() {
    setError("");
    setPendingPiece("finish");
    start(async () => {
      const result = await makePostAction(workspaceId);
      setPendingPiece(null);
      if (result?.error) setError(result.error);
    });
  }

  function saveAdjustments(adjustments: PhotoAdjustments) {
    if (!variant || !selected) return;
    setError("");
    setSavingAdjust(true);
    setPendingPiece("adjust");
    start(async () => {
      const result = await savePhotoAdjustmentsAction(workspaceId, variant.draftId, selected.id, adjustments);
      setSavingAdjust(false);
      setPendingPiece(null);
      if (result?.error) setError(result.error);
      else setAdjusting(false);
    });
  }

  function saveText(layers: TextLayer[]) {
    if (!variant || !selected) return;
    setError("");
    setSavingText(true);
    setPendingPiece("text");
    start(async () => {
      const result = await saveTextAction(workspaceId, variant.draftId, selected.id, layers);
      setSavingText(false);
      setPendingPiece(null);
      if (result?.error) setError(result.error);
      else setTexting(false);
    });
  }

  function savePlacement(edits: PlacementEdit[]) {
    if (!variant || !selected) return;
    setError("");
    setSavingPlacement(true);
    start(async () => {
      const result = await placeLogosAction(workspaceId, variant.draftId, selected.id, edits);
      setSavingPlacement(false);
      if (result?.error) setError(result.error);
    });
  }

  function addLogoAgain() {
    if (!variant?.draftId || !selected) return;
    setError("");
    setPendingPiece("logo");
    start(async () => {
      const result = await addLogoAgainAction(workspaceId, variant.draftId, selected.id);
      setPendingPiece(null);
      if (result?.error) setError(result.error);
    });
  }

  function restoreOriginal() {
    if (!variant || choosing) return;
    setError("");
    setPictureIndex(0);
    setPlacing(false);
    setTexting(false);
    setAdjusting(false);
    startChoose(async () => {
      const result = await restoreOriginalPhotoAction(workspaceId, variant.draftId);
      if (result?.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function changePicture(mode: "notes" | "precise") {
    if (!variant || !selected) return;
    const problem = pictureNoteProblem(note);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setPendingPiece(mode);
    start(async () => {
      const result = await editPictureAction(workspaceId, mode, variant.variant, selected.id, note, view.draftId);
      setPendingPiece(null);
      if (result?.error) setError(result.error);
    });
  }

  function redo(piece: "image" | "caption" | "both") {
    if (!variant) return;
    setError("");
    setPendingPiece(piece);
    start(async () => {
      const result = await redoPostAction(workspaceId, piece, variant.variant, caption?.handleId ?? "", view.draftId, selected?.id ?? "");
      setPendingPiece(null);
      if (result?.error) setError(result.error);
    });
  }

  if (pending) {
    const title =
      pendingPiece === "fit"
        ? WRITING_FROM_PHOTO
        : pendingPiece === "keep"
          ? KEEPING_IDEA
        : pendingPiece === "logo"
        ? "Adding the logo"
        : pendingPiece === "adjust"
          ? ADJUSTING_TITLE
        : pendingPiece === "text"
          ? "Adding the text"
        : pendingPiece === "alt"
        ? ALT_RETRY_TITLE
        : pendingPiece === "notes" || pendingPiece === "precise"
        ? EDIT_PICTURE_TITLE
        : pendingPiece === "image"
          ? REDO_IMAGE_TITLE
          : pendingPiece === "caption"
            ? REDO_CAPTION_TITLE
            : pendingPiece === "both"
              ? REDO_BOTH_TITLE
              : GENERATING_TITLE;
    const hint =
      pendingPiece === "fit"
        ? WRITING_FROM_PHOTO_HINT
        : pendingPiece === "keep"
          ? KEEPING_IDEA_HINT
        : pendingPiece === "logo" || pendingPiece === "text" || pendingPiece === "adjust"
        ? ADJUSTING_HINT
        : pendingPiece === "alt"
        ? "The picture stays as it is."
        : pendingPiece === "notes" || pendingPiece === "precise"
        ? EDIT_PICTURE_HINT
        : pendingPiece === "image"
          ? REDO_IMAGE_HINT
          : pendingPiece === "caption"
            ? REDO_CAPTION_HINT
            : pendingPiece === "both"
              ? REDO_BOTH_HINT
              : GENERATING_HINT;
    return (
      <main className="mx-auto flex w-full max-w-[720px] flex-col items-center gap-3 px-[max(1rem,3vw)] pt-16 pb-16 text-center">
        <h1>{title}</h1>
        <p className="text-muted">{hint}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
      <h1>Review the draft</h1>
      {view.hook ? <p className="mt-2 text-muted">{view.hook}</p> : null}
      {view.draftId ? <p className="mt-2 text-sm text-muted">{REOPENED_NOTE}</p> : null}
      {error || view.notice ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error || view.notice}
        </p>
      ) : null}
      {view.pictureNote ? <p className="mt-4 text-sm text-muted">{view.pictureNote}</p> : null}
      {fit ? (
        <section className="mt-5 rounded-[14px] border border-line bg-panel p-4" aria-labelledby="photo-fit-title">
          <p id="photo-fit-title" className="font-semibold">
            {PHOTO_FIT_WARNING}
          </p>
          <label className="mt-3 block text-sm font-semibold" htmlFor="photo-fit-note">
            One-line note
          </label>
          <input
            id="photo-fit-note"
            value={fitNote}
            maxLength={PHOTO_NOTE_MAX}
            onChange={(event) => {
              const draftId = variant?.draftId;
              if (!draftId) return;
              setFitNotes((current) => ({ ...current, [draftId]: event.target.value }));
            }}
            className="mt-1 w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink"
          />
          <p className={`mt-1 text-sm ${fitProblem ? "text-danger" : "text-muted"}`}>
            {fitCount.toLocaleString()} / {PHOTO_NOTE_MAX.toLocaleString()} characters
          </p>
          <p className="mt-3 text-sm text-muted">Maximum cost</p>
          {fit.costHeading ? (
            <p className="mt-1 font-display text-2xl font-semibold text-acorn">{fit.costHeading}</p>
          ) : (
            <p className="mt-1 text-sm">{COST_UNAVAILABLE_MESSAGE}</p>
          )}
          <div className="mt-3 flex flex-col gap-2 min-[480px]:flex-row">
            <button type="button" className={primary} disabled={!fit.costHeading || Boolean(fitProblem)} onClick={writeFromPhoto}>
              {WRITE_FROM_PHOTO}
            </button>
            <button type="button" className={button} onClick={keepIdea}>
              {KEEP_MY_IDEA}
            </button>
          </div>
        </section>
      ) : null}
      {view.variants.length > 1 ? (
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Version">
          {view.variants.map((item, index) => (
            <button
              key={item.variant}
              type="button"
              className={`inline-flex min-h-11 items-center rounded-full border px-4 py-2 font-medium ${
                index === variantIndex ? "border-oak bg-leaf" : "border-line bg-bg"
              }`}
              aria-pressed={index === variantIndex}
              onClick={() => chooseVariant(index)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
      {variant && variant.captions.length > 1 ? (
        <div className="mt-5 flex gap-1 overflow-x-auto border-b border-line" role="tablist" aria-label="Handles">
          {variant.captions.map((item, index) => (
            <button
              key={item.handleId}
              type="button"
              role="tab"
              aria-selected={index === captionIndex}
              className={`min-h-11 shrink-0 border-b-[3px] px-3.5 py-2.5 font-semibold ${
                index === captionIndex ? "border-oak text-ink" : "border-transparent text-muted"
              }`}
              onClick={() => chooseTab(index)}
            >
              {item.handleName} <span className="font-normal text-muted">{item.platform}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-4 grid items-start gap-6 min-[861px]:grid-cols-2">
        <div>
          {adjusting && photoPicture && selected?.adjustBaseUrl ? (
            <PhotoAdjuster
              baseUrl={selected.adjustBaseUrl}
              initial={selected.adjustments ?? identityAdjustments()}
              saving={savingAdjust}
              onSave={saveAdjustments}
              onCancel={() => setAdjusting(false)}
            />
          ) : placing && selected?.logos && selected.logos.length > 0 && selected.cleanImageUrl ? (
            <LogoPlacer
              pictureUrl={selected.cleanImageUrl}
              logos={selected.logos}
              saving={savingPlacement}
              onSave={savePlacement}
              onCancel={() => setPlacing(false)}
            />
          ) : texting && selected?.cleanImageUrl ? (
            <TextPlacer
              pictureUrl={selected.cleanImageUrl}
              logos={selected.logos ?? []}
              initialLayers={selected.textLayers ?? []}
              saving={savingText}
              onSave={saveText}
              onCancel={() => setTexting(false)}
            />
          ) : shownUrl ? (
            <div
              className="overflow-hidden rounded-[14px] bg-panel"
              style={{ aspectRatio: /^\d{1,2}:\d{1,2}$/.test(variant?.ratio ?? "") ? (variant?.ratio ?? "1:1").replace(":", " / ") : "1 / 1" }}
            >
              {/* Signed link only. A public object URL is never rendered. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={shownUrl} alt={alt || "Generated picture"} className="h-full max-h-[620px] w-full object-contain" />
            </div>
          ) : (
            <div className="grid min-h-40 place-items-center rounded-[14px] bg-panel p-6 text-center text-sm text-muted">
              {variant?.hasImage ? view.pictureNote || "The picture is saved. Reload to see it." : "The picture is not ready yet."}
            </div>
          )}
          {selected && !placing && !texting && !adjusting && (selected.cleanImageUrl || (photoPicture && selected.adjustBaseUrl)) ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {photoPicture && selected.adjustBaseUrl ? (
                <button
                  type="button"
                  className={button}
                  onClick={() => {
                    setAdjusting(true);
                    setTexting(false);
                    setPlacing(false);
                  }}
                >
                  {hasPhotoAdjustments(selected.adjustments ?? identityAdjustments()) ? EDIT_ADJUSTMENTS : ADJUST_PHOTO}
                </button>
              ) : null}
              {selected.cleanImageUrl ? (
                <button type="button" className={button} onClick={() => { setTexting(true); setPlacing(false); setAdjusting(false); }}>
                  {hasAppDrawnText(selected.textLayers) ? EDIT_TEXT : ADD_TEXT}
                </button>
              ) : null}
              {selected.logos && selected.logos.length > 0 ? (
                <button type="button" className={button} onClick={() => { setPlacing(true); setTexting(false); setAdjusting(false); }}>
                  {selected.logos.length > 1 ? MOVE_LOGOS : MOVE_LOGO}
                </button>
              ) : null}
            </div>
          ) : null}
          {selected?.logoNote ? <p className="mt-2 text-sm text-muted">{selected.logoNote}</p> : null}
          {selected?.logoOverlayFailed ? (
            <div className="mt-2">
              <p role="alert" className="text-sm text-danger">
                {LOGO_OVERLAY_FAILED}
              </p>
              <button type="button" className={`${button} mt-2`} onClick={addLogoAgain}>
                {ADD_LOGO_AGAIN}
              </button>
            </div>
          ) : null}
          {photoPicture ? (
            <p className="mt-3 text-sm font-semibold">
              {versions.length === 1 ? PHOTO_VERSION_LABEL : pictureVersionLabel(selectedIndex, versions.length)} · {YOUR_PHOTO}
            </p>
          ) : null}
          {versions.length > 1 ? (
            <div className="mt-3">
              <p className="text-sm font-semibold">{pictureVersionLabel(selectedIndex, versions.length)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={button}
                  disabled={choosing || selectedIndex <= 0}
                  onClick={() => choosePicture(selectedIndex - 1)}
                >
                  Back
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={choosing || selectedIndex >= versions.length - 1}
                  onClick={() => choosePicture(selectedIndex + 1)}
                >
                  Forward
                </button>
              </div>
              <div className="mt-3 flex gap-2 overflow-x-auto" role="group" aria-label="Picture versions">
                {versions.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`w-24 shrink-0 rounded-[10px] border p-1 text-left ${
                      index === selectedIndex ? "border-oak bg-leaf" : "border-line bg-bg"
                    }`}
                    aria-pressed={index === selectedIndex}
                    disabled={choosing}
                    onClick={() => saveThisVersion(index)}
                  >
                    {item.imageUrl ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={item.imageUrl} alt="" className="aspect-square w-full rounded-[8px] object-cover" />
                      </>
                    ) : (
                      <span className="grid aspect-square place-items-center text-xs text-muted">Picture</span>
                    )}
                    <span className="mt-1 block text-xs font-semibold">
                      {index === selectedIndex ? "Using this version" : "Use this version"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {selected?.versionNote ? (
            <p role="status" className="mt-3 text-sm text-ink">
              {selected.versionNote}
            </p>
          ) : null}
          {selected?.photoNote ? <p className="mt-2 text-sm text-ink">{selected.photoNote}</p> : null}
          {variant ? <p className="mt-2 text-sm text-muted">Picture shape {variant.ratio}</p> : null}
          {photoPicture ? (
            <p className="mt-2 text-sm text-muted">No picture prompt was sent. This picture is your photo.</p>
          ) : variant ? (
            <SavedPrompt title={PICTURE_PROMPT_SENT} prompts={shownPrompts} missing={variant.hasImage} />
          ) : null}
          {photoPicture ? <p className="mt-3 text-sm text-muted">{PHOTO_BUTTONS_NOTE}</p> : null}
          {variant?.hasImage ? (
            <div className="mt-4">
              <label className="text-sm font-semibold" htmlFor="picture-note">
                Change with my notes
              </label>
              <textarea
                id="picture-note"
                value={note}
                maxLength={PICTURE_NOTE_MAX}
                onChange={(event) => setNote(event.target.value)}
                placeholder="make the jar blue"
                className="mt-1 min-h-20 w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink"
              />
              <p className={`mt-1 text-sm ${noteProblem ? "text-danger" : "text-muted"}`}>
                {noteCount.toLocaleString()} / {PICTURE_NOTE_MAX.toLocaleString()} characters
              </p>
              {selected?.switchNote ? <p className="mt-2 text-sm text-ink">{selected.switchNote}</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {view.notesEditLabel ? (
                  <button type="button" className={button} disabled={!note.trim()} onClick={() => changePicture("notes")}>
                    {view.notesEditLabel}
                  </button>
                ) : null}
                {view.preciseEditLabel ? (
                  <button type="button" className={button} disabled={!note.trim()} onClick={() => changePicture("precise")}>
                    {view.preciseEditLabel}
                  </button>
                ) : null}
                {canRestorePhoto ? (
                  <button type="button" className={button} disabled={choosing} onClick={restoreOriginal}>
                    {BACK_TO_ORIGINAL_PHOTO}
                  </button>
                ) : null}
              </div>
              {!view.notesEditLabel || !view.preciseEditLabel ? (
                <p className="mt-2 text-sm text-muted">{COST_UNAVAILABLE_MESSAGE}</p>
              ) : null}
            </div>
          ) : null}
          {variant?.hasImage && !photoDraft && view.imageRedoLabel ? (
            <button type="button" className={`${button} mt-3`} onClick={() => redo("image")}>
              {view.imageRedoLabel}
            </button>
          ) : null}
          {variant?.hasImage && !photoDraft && !view.imageRedoLabel ? (
            <p className="mt-3 text-sm text-muted">{COST_UNAVAILABLE_MESSAGE}</p>
          ) : null}
          {shownUrl ? (
            <a href={shownUrl} target="_blank" rel="noreferrer" className={`${button} mt-3`}>
              {OPEN_PICTURE}
            </a>
          ) : null}
        </div>
        <div>
          <label className="text-sm font-semibold" htmlFor="cap">
            Caption
          </label>
          <textarea
            id="cap"
            value={text}
            onChange={(event) => editText(event.target.value)}
            className="mt-1 min-h-56 w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink"
          />
          {caption ? (
            <p className={`mt-1 text-sm ${over ? "text-danger" : "text-muted"}`}>
              {postedCount.toLocaleString()} / {limit.toLocaleString()} characters
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted">{PARTIAL_MESSAGE}</p>
          )}
          {caption ? (
            <p className="mt-1 text-sm text-muted">
              Tagged to {caption.handleName} on {caption.platform}, written in the voice of that handle.
            </p>
          ) : null}
          {caption ? <SavedPrompt title={CAPTION_PROMPT_SENT} prompts={caption.prompts} missing /> : null}
          {caption && caption.hashtags.length > 0 ? (
            <div className="mt-4">
              <span className="text-sm font-semibold">Hashtags</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {caption.hashtags.map((tag) => (
                  <span key={tag} className="rounded-full bg-panel px-3 py-1 text-sm">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          <label className="mt-4 block text-sm font-semibold" htmlFor="alt">
            Alt text
          </label>
          <textarea
            id="alt"
            value={alt}
            onChange={(event) => editAlt(event.target.value)}
            className="mt-1 min-h-16 w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink"
          />
          {selected?.altStale ? (
            <div className="mt-2">
              <p role="status" className="text-sm text-danger">
                {ALT_STALE_NOTE}
              </p>
              <button type="button" className={`${button} mt-2`} onClick={rewriteAlt}>
                {view.altRewriteLabel}
              </button>
            </div>
          ) : null}
          {variant?.captionAhead ? (
            <p role="status" className="mt-4 text-sm text-danger">
              {photoDraft ? REDO_BOTH_PHOTO_NOTE : CAPTION_PICTURE_DRIFT}
            </p>
          ) : null}
          {caption && shownUrl ? (
            <SharePost
              imageUrl={shownUrl}
              handleName={caption.handleName}
              platform={caption.platform}
              caption={text}
              hashtags={caption.hashtags}
            />
          ) : null}
          <div className={`flex flex-wrap gap-2 ${caption && shownUrl ? "mt-2" : variant?.captionAhead ? "mt-3" : "mt-4"}`}>
            {caption && view.captionRedoLabel ? (
              <button type="button" className={button} onClick={() => redo("caption")}>
                {view.captionRedoLabel}
              </button>
            ) : null}
            {caption && variant?.captionAhead && captionIndex === 0 ? (
              <button type="button" className={button} onClick={() => redo("both")}>
                {photoDraft ? photoRedoBothLabel(view.captionRedoLabel) : view.redoBothLabel}
              </button>
            ) : null}
            <button type="button" className={button} onClick={() => void copy()} disabled={!text.trim()}>
              {COPY_CAPTION}
            </button>
            <Link href="/shape" className={`${button} border-transparent text-oak`}>
              {CHANGE_BRIEF}
            </Link>
            {view.draftId ? (
              <Link href="/history" className={`${button} border-transparent text-oak`}>
                {BACK_TO_HISTORY}
              </Link>
            ) : null}
          </div>
          {caption && !view.captionRedoLabel ? <p className="mt-2 text-sm text-muted">{COST_UNAVAILABLE_MESSAGE}</p> : null}
          {copied ? (
            <p role="status" className="mt-2 text-sm text-oak">
              {copied}
            </p>
          ) : null}
          {copyError ? (
            <p role="alert" className="mt-2 text-sm text-danger">
              {copyError}
            </p>
          ) : null}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {view.canFinish && !view.draftId ? (
              <button type="button" className={primary} onClick={finish}>
                {FINISH_POST}
              </button>
            ) : null}
            <p className="text-sm text-muted">{NOTHING_POSTED}</p>
          </div>
        </div>
      </div>
    </main>
  );
}
