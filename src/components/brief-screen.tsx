"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { briefEditAction, makePostAction, shapeAction } from "@/app/shape/actions";
import { PhotoThumbnail } from "@/components/photo-thumbnail";
import { PictureSourceField, type ReferencePhotoChoice } from "@/components/picture-source-field";
import {
  captionOnlyCostSentence,
  ceilingHeading,
  costSentence,
  estimateCaptionOnlyCost,
  overMonthlyBudget,
  typicalLine,
  type PostEstimate,
} from "@/lib/brief-edit";
import { NO_PICTURE_COST_NOTE, PHOTO_CAPTION_NOTE, pictureSourceOf, type PictureSource } from "@/lib/user-photo";
import { compileCaptionPrompt, type KeptPostExamples } from "@/lib/prompt-compiler";
import { composeImagePrompt, pictureAspectRatio } from "@/lib/platform-norms";
import {
  GOALS,
  LOOKS,
  PICTURE_ASPECT_RATIOS,
  PICTURE_DIRECTION_MAX,
  POST_TYPES,
  type BriefLogoSlot,
  type CreativeBrief,
  type ShapeAnswers,
} from "@/lib/brief-schema";
import {
  DEFAULT_LOGO_CORNER,
  DEFAULT_LOGO_MARGIN,
  DEFAULT_LOGO_SIZE,
  LOGO_CORNER_LABELS,
  LOGO_CORNERS,
  LOGO_MARGIN_MAX,
  LOGO_MARGIN_MIN,
  LOGO_SIZE_MAX,
  LOGO_SIZE_MIN,
  CORNER_TAKEN_MESSAGE,
  LOGO_LIMIT_MESSAGE,
  SAVE_TO_LIBRARY_LABEL,
  type LogoCorner,
} from "@/lib/logo-copy";
import {
  COST_UNAVAILABLE_MESSAGE,
  IMAGE_REWRITE_NOTE,
  PICK_HANDLE_MESSAGE,
  POST_CAP_MESSAGE,
  type ShapeActionResult,
} from "@/lib/brief-view";
import {
  FINISH_POST,
  GENERATING_HINT,
  GENERATING_TITLE,
  MAKE_MANY,
  MAKE_ONE,
  NO_IMAGE_PROMPT_MESSAGE,
  REVIEW_DRAFT,
  REVIEW_PARTIAL,
  type DraftProgress,
} from "@/lib/post-view";
import { DEFAULT_TONES } from "@/lib/handles";
import {
  CONSENT_LABEL,
  CONSENT_MESSAGE,
  EXACT_OPTION,
  INSPIRATION_OPTION,
  LIKENESS_OPTION,
  PHOTO_USE_LABEL,
  choosePhotoUse,
} from "@/lib/reference-photos";
import { formatUsd, spendMeterPercent } from "@/lib/workspace-choice";

const control = "w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink";
const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-[18px] py-2.5 font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const ghost =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] px-3 py-2.5 text-sm font-semibold text-oak disabled:cursor-not-allowed disabled:opacity-50";

type HandleChoice = {
  id: string;
  name: string;
  platform: string;
  defaultTones: readonly string[];
  defaultLogoId?: string | null;
  logoCorner?: LogoCorner;
  logoSizePercent?: number;
  logoMarginPercent?: number;
};

type LogoOption = { id: string; name: string };

type PhotoChoice = { id: string; use: "inspiration" | "likeness" | "exact"; consent: boolean };

type Draft = {
  hook: string;
  tones: string[];
  goal: string;
  takeaway: string;
  handleIds: string[];
  postType: string;
  look: string;
  mustInclude: string;
  callToAction: string;
  angle: string;
  keyMessage: string;
  visualConcept: string;
  pictureDirection: string;
  imageAspectRatio: string;
};

const NO_KEPT_POSTS: KeptPostExamples = [];

function photosFromBrief(brief: CreativeBrief): PhotoChoice[] {
  return brief.inspiration.items.flatMap((item) => {
    if (item.kind !== "image" || !item.id) return [];
    const use = item.use === "likeness" || item.use === "exact" ? item.use : "inspiration";
    return [{ id: item.id, use, consent: use === "likeness" && item.consent === true }];
  });
}

function initialLogoSlots(brief: CreativeBrief, handles: readonly HandleChoice[]): BriefLogoSlot[] {
  if (Array.isArray(brief.logos)) return brief.logos;
  const firstId = brief.handles[0]?.id ?? "";
  const first = handles.find((handle) => handle.id === firstId);
  if (!first?.defaultLogoId) return [];
  return [
    {
      source: "library",
      logoId: first.defaultLogoId,
      photoId: "",
      corner: first.logoCorner ?? DEFAULT_LOGO_CORNER,
      sizePercent: first.logoSizePercent ?? DEFAULT_LOGO_SIZE,
      marginPercent: first.logoMarginPercent ?? DEFAULT_LOGO_MARGIN,
      saveToLibrary: false,
    },
  ];
}

function freeCorner(slots: readonly BriefLogoSlot[], prefer: LogoCorner): LogoCorner | null {
  const used = new Set(slots.map((slot) => slot.corner));
  const order = [prefer, ...LOGO_CORNERS.filter((corner) => corner !== prefer)];
  return order.find((corner) => !used.has(corner)) ?? null;
}

function chipClass(on: boolean) {
  return `inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
    on ? "border-oak bg-leaf shadow-[inset_0_0_0_1px_var(--color-oak)]" : "border-line bg-bg"
  }`;
}

export function BriefScreen({
  workspaceId,
  workspaceName,
  spendUsd,
  capUsd,
  updatedAt,
  version,
  brief,
  answers,
  handles,
  estimate,
  typicalPerVersionUsd,
  draftState,
  logoLibrary = [],
  postInputId = "",
  referencePhotos = [],
  photoCaptionUsd = null,
  ownPhotoUrl = "",
  userPhotoUrl = "",
  photoUrls = {},
}: {
  workspaceId: string;
  workspaceName: string;
  spendUsd: number;
  capUsd: number;
  updatedAt: string;
  version: number;
  brief: CreativeBrief;
  answers: ShapeAnswers;
  handles: readonly HandleChoice[];
  estimate: PostEstimate | null;
  typicalPerVersionUsd: number | null;
  draftState: DraftProgress;
  logoLibrary?: readonly LogoOption[];
  postInputId?: string;
  referencePhotos?: readonly ReferencePhotoChoice[];
  photoCaptionUsd?: number | null;
  ownPhotoUrl?: string;
  userPhotoUrl?: string;
  photoUrls?: Readonly<Record<string, string>>;
}) {
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function onDone(result: ShapeActionResult) {
    setError(result.error ?? "");
    setNotice(result.error ? "" : (result.notice ?? ""));
  }

  return (
    <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
      <h1>Check the brief</h1>
      <p className="mt-2 text-muted">This is what MadAcorns will make. Fix anything here; it&apos;s cheaper than fixing the post.</p>
      {error ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-4 text-sm text-oak">
          {notice}
        </p>
      ) : null}
      <Editor
        key={`${updatedAt}:${version}:${brief.idea.hook}`}
        workspaceId={workspaceId}
        workspaceName={workspaceName}
        spendUsd={spendUsd}
        capUsd={capUsd}
        brief={brief}
        answers={answers}
        handles={handles}
        estimate={estimate}
        typicalPerVersionUsd={typicalPerVersionUsd}
        draftState={draftState}
        logoLibrary={logoLibrary}
        postInputId={postInputId}
        referencePhotos={referencePhotos}
        photoCaptionUsd={photoCaptionUsd}
        ownPhotoUrl={ownPhotoUrl}
        userPhotoUrl={userPhotoUrl}
        photoUrls={photoUrls}
        onDone={onDone}
      />
    </main>
  );
}

function Editor({
  workspaceId,
  workspaceName,
  spendUsd,
  capUsd,
  brief,
  answers,
  handles,
  estimate,
  typicalPerVersionUsd,
  draftState,
  logoLibrary,
  postInputId,
  referencePhotos,
  photoCaptionUsd,
  ownPhotoUrl,
  userPhotoUrl,
  photoUrls,
  onDone,
}: {
  workspaceId: string;
  workspaceName: string;
  spendUsd: number;
  capUsd: number;
  brief: CreativeBrief;
  answers: ShapeAnswers;
  handles: readonly HandleChoice[];
  estimate: PostEstimate | null;
  typicalPerVersionUsd: number | null;
  draftState: DraftProgress;
  logoLibrary: readonly LogoOption[];
  postInputId: string;
  referencePhotos: readonly ReferencePhotoChoice[];
  photoCaptionUsd: number | null;
  ownPhotoUrl: string;
  userPhotoUrl: string;
  photoUrls: Readonly<Record<string, string>>;
  onDone: (result: ShapeActionResult) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [making, setMaking] = useState(false);
  const [pictureBusy, setPictureBusy] = useState(false);
  const [pictureMode, setPictureMode] = useState<PictureSource>(pictureSourceOf(brief.pictureSource));
  const [photoName, setPhotoName] = useState(brief.userPhoto?.fileName ?? "");
  const tail = useRef(Promise.resolve());
  const [hook, setHook] = useState(brief.idea.hook);
  const [tones, setTones] = useState(brief.tones);
  const [goal, setGoal] = useState(brief.goal);
  const [takeaway, setTakeaway] = useState(brief.takeaway);
  const [handleIds, setHandleIds] = useState(brief.handles.map((handle) => handle.id));
  const [postType, setPostType] = useState(brief.postType);
  const [look, setLook] = useState(brief.look);
  const [mustInclude, setMustInclude] = useState(brief.mustInclude);
  const [callToAction, setCallToAction] = useState(brief.callToAction);
  const [angle, setAngle] = useState(brief.angle);
  const [keyMessage, setKeyMessage] = useState(brief.keyMessage);
  const [visualConcept, setVisualConcept] = useState(brief.visualConcept);
  const [pictureDirection, setPictureDirection] = useState(brief.pictureDirection ?? "");
  const [imageAspectRatio, setImageAspectRatio] = useState(brief.imageAspectRatio ?? "");
  const [photoChoices, setPhotoChoices] = useState(() => photosFromBrief(brief));
  const [photoError, setPhotoError] = useState("");
  const [logosTouched, setLogosTouched] = useState(Array.isArray(brief.logos));
  const [logoSlots, setLogoSlots] = useState(() => initialLogoSlots(brief, handles));
  const [logoError, setLogoError] = useState("");
  const directionCount = Array.from(pictureDirection.replace(/\s+/g, " ").trim()).length;
  const defaults = new Set(handles.filter((handle) => handleIds.includes(handle.id)).flatMap((handle) => handle.defaultTones));
  const customTones = tones.filter((tone) => !(DEFAULT_TONES as readonly string[]).includes(tone));
  const leftUsd = Math.max(capUsd - spendUsd, 0);
  const captionPrompts = brief.handles.map((handle) => ({
    id: handle.id,
    label: `${handle.name} on ${handle.platform}`,
    prompt: compileCaptionPrompt(brief, handle, NO_KEPT_POSTS),
  }));
  const previewHandles = handleIds.flatMap((id) => {
    const known = handles.find((handle) => handle.id === id) ?? brief.handles.find((handle) => handle.id === id);
    return known ? [{ platform: known.platform }] : [];
  });
  const shape = pictureAspectRatio({ imageAspectRatio, handles: previewHandles, postType });
  const imagePrompt = composeImagePrompt(brief.imagePrompt, shape);

  function draft(patch: Partial<Draft> = {}): Draft {
    return {
      hook,
      tones,
      goal,
      takeaway,
      handleIds,
      postType,
      look,
      mustInclude,
      callToAction,
      angle,
      keyMessage,
      visualConcept,
      pictureDirection,
      imageAspectRatio,
      ...patch,
    };
  }

  function dirty(next: Draft): boolean {
    const line = (value: string) => value.replace(/\s+/g, " ").trim();
    return (
      line(next.hook) !== brief.idea.hook ||
      next.tones.join("\n") !== brief.tones.join("\n") ||
      line(next.goal) !== brief.goal ||
      line(next.takeaway) !== brief.takeaway ||
      next.handleIds.join("\n") !== brief.handles.map((handle) => handle.id).join("\n") ||
      line(next.postType) !== brief.postType ||
      line(next.look) !== brief.look ||
      line(next.mustInclude) !== brief.mustInclude ||
      line(next.callToAction) !== brief.callToAction ||
      line(next.angle) !== brief.angle ||
      line(next.keyMessage) !== brief.keyMessage ||
      line(next.visualConcept) !== brief.visualConcept ||
      line(next.pictureDirection) !== (brief.pictureDirection ?? "") ||
      next.imageAspectRatio !== (brief.imageAspectRatio ?? "")
    );
  }

  function revert() {
    setHook(brief.idea.hook);
    setTones(brief.tones);
    setGoal(brief.goal);
    setTakeaway(brief.takeaway);
    setHandleIds(brief.handles.map((handle) => handle.id));
    setPostType(brief.postType);
    setLook(brief.look);
    setMustInclude(brief.mustInclude);
    setCallToAction(brief.callToAction);
    setAngle(brief.angle);
    setKeyMessage(brief.keyMessage);
    setVisualConcept(brief.visualConcept);
    setPictureDirection(brief.pictureDirection ?? "");
    setImageAspectRatio(brief.imageAspectRatio ?? "");
    setPhotoChoices(photosFromBrief(brief));
    setPhotoError("");
    setLogosTouched(Array.isArray(brief.logos));
    setLogoSlots(initialLogoSlots(brief, handles));
    setLogoError("");
  }

  function preferCorner(): LogoCorner {
    const first = handles.find((handle) => handle.id === handleIds[0]);
    return first?.logoCorner ?? DEFAULT_LOGO_CORNER;
  }

  function saveLogoSlots(nextSlots: BriefLogoSlot[], photos: PhotoChoice[] = photoChoices) {
    setLogosTouched(true);
    setLogoSlots(nextSlots);
    setLogoError("");
    enqueue(async () => {
      const result = await briefEditAction(payload(draft(), { photoUses: photos, logos: nextSlots }));
      if (result.error) {
        revert();
        onDone(result);
        return;
      }
      onDone(result);
      if (result.notice) router.refresh();
    });
  }

  function changePhoto(id: string, use: "inspiration" | "likeness" | "exact", consent?: boolean) {
    const chosen = choosePhotoUse(photoChoices, id, use, consent);
    if ("error" in chosen) {
      setPhotoError(chosen.error);
      return;
    }
    setPhotoError("");
    setPhotoChoices(chosen.photos);
    let nextSlots = logoSlots.filter((slot) => slot.source !== "exact" || chosen.photos.some((photo) => photo.id === slot.photoId && photo.use === "exact"));
    if (use === "exact" && !nextSlots.some((slot) => slot.photoId === id)) {
      const corner = freeCorner(nextSlots, preferCorner());
      if (!corner) {
        setLogoError(LOGO_LIMIT_MESSAGE);
        setPhotoChoices(photoChoices);
        return;
      }
      nextSlots = [
        ...nextSlots,
        {
          source: "exact",
          logoId: "",
          photoId: id,
          corner,
          sizePercent: handles.find((handle) => handle.id === handleIds[0])?.logoSizePercent ?? DEFAULT_LOGO_SIZE,
          marginPercent: handles.find((handle) => handle.id === handleIds[0])?.logoMarginPercent ?? DEFAULT_LOGO_MARGIN,
          saveToLibrary: false,
        },
      ];
    }
    const sendLogos = use === "exact" || logoSlots.some((slot) => slot.photoId === id);
    if (sendLogos) {
      setLogosTouched(true);
      setLogoSlots(nextSlots);
    }
    const next = draft();
    enqueue(async () => {
      const body = payload(next, { photoUses: chosen.photos, ...(sendLogos ? { logos: nextSlots } : {}) });
      const result = await briefEditAction(body);
      if (result.error) {
        revert();
        onDone(result);
        return;
      }
      onDone(result);
      if (result.notice) router.refresh();
    });
  }

  function payload(next: Draft, extra?: { photoUses?: PhotoChoice[]; logos?: BriefLogoSlot[] }) {
    const line = (value: string) => value.replace(/\s+/g, " ").trim();
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set(
      "edit",
      JSON.stringify({
        hook: next.hook,
        tones: next.tones,
        goal: line(next.goal),
        takeaway: next.takeaway,
        handleIds: next.handleIds,
        postType: line(next.postType),
        look: line(next.look),
        mustInclude: next.mustInclude,
        callToAction: next.callToAction,
        angle: next.angle,
        keyMessage: next.keyMessage,
        visualConcept: next.visualConcept,
        pictureDirection: next.pictureDirection,
        imageAspectRatio: next.imageAspectRatio,
        ...(extra?.photoUses ? { photoUses: extra.photoUses } : photoChoices.length > 0 ? { photoUses: photoChoices } : {}),
        ...(extra?.logos ? { logos: extra.logos } : logosTouched ? { logos: logoSlots } : {}),
      }),
    );
    return body;
  }

  function shapeBody(intent: string, next: Draft) {
    const line = (value: string) => value.replace(/\s+/g, " ").trim();
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("intent", intent);
    body.set(
      "answers",
      JSON.stringify({
        ...answers,
        handleIds: next.handleIds,
        tones: next.tones,
        tonesTouched: true,
        postType: line(next.postType),
        postTypeSuggested: line(next.postType) === answers.postType ? answers.postTypeSuggested : false,
        look: line(next.look),
        lookSuggested: line(next.look) === answers.look ? answers.lookSuggested : false,
        goal: line(next.goal),
        takeaway: line(next.takeaway),
        mustInclude: line(next.mustInclude),
        callToAction: line(next.callToAction),
      }),
    );
    return body;
  }

  function enqueue(task: () => Promise<void>) {
    const run = tail.current.then(task);
    tail.current = run.then(
      () => undefined,
      () => undefined,
    );
    start(() => run);
  }

  function commit(next: Draft) {
    if (!dirty(next)) return;
    enqueue(async () => {
      const result = await briefEditAction(payload(next));
      if (result.error) revert();
      onDone(result);
      if (!result.error && result.notice) router.refresh();
    });
  }

  function leave(intent: "revise" | "add-handle") {
    const next = draft();
    enqueue(async () => {
      if (dirty(next)) {
        const saved = await briefEditAction(payload(next));
        if (saved.error) {
          revert();
          onDone(saved);
          return;
        }
      }
      const moved = await shapeAction(shapeBody(intent, next));
      if (moved.redirectTo) {
        router.push(moved.redirectTo);
        return;
      }
      onDone(moved);
      if (!moved.error) router.refresh();
    });
  }

  function make() {
    const next = draft();
    onDone({});
    setMaking(true);
    enqueue(async () => {
      if (dirty(next)) {
        const saved = await briefEditAction(payload(next));
        if (saved.error) {
          revert();
          onDone(saved);
          setMaking(false);
          return;
        }
      }
      const result = await makePostAction(workspaceId);
      if (result?.error) onDone(result);
      setMaking(false);
    });
  }

  if (making) {
    return (
      <div className="mt-16 flex flex-col items-center gap-3 text-center">
        <h2>{GENERATING_TITLE}</h2>
        <p className="text-sm text-muted">{GENERATING_HINT}</p>
      </div>
    );
  }

  const savedSource = pictureSourceOf(brief.pictureSource);
  const photoEstimate =
    pictureMode === "user_photo" && photoCaptionUsd !== null
      ? estimateCaptionOnlyCost(photoCaptionUsd, brief.variations, brief.handles.length)
      : null;
  const shownEstimate = pictureMode === "user_photo" ? photoEstimate : estimate;
  const shownOver = shownEstimate ? overMonthlyBudget(shownEstimate.totalUsd, capUsd, spendUsd) : false;
  const picturePending = pictureBusy || pictureMode !== savedSource || (pictureMode === "user_photo" && !photoName);
  const blocked =
    draftState !== "partial" &&
    (handleIds.length === 0 || shownOver || picturePending || (pictureMode === "ai" && !imagePrompt));

  return (
    <div className="mt-6 grid items-start gap-6 min-[860px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div className="rounded-[14px] border border-line bg-bg p-5">
        <PictureSourceField
          workspaceId={workspaceId}
          postInputId={postInputId}
          source={pictureMode}
          fileName={photoName}
          photos={referencePhotos}
          previewUrl={userPhotoUrl}
          selectedInspirationId={brief.userPhoto?.inspirationId ?? ""}
          onBusy={setPictureBusy}
          onMode={(next, name) => {
            setPictureMode(next);
            setPhotoName(name);
          }}
        />
        <Field label="Idea" htmlFor="b-hook">
          <input
            id="b-hook"
            value={hook}
            disabled={pending}
            onChange={(event) => setHook(event.target.value)}
            onBlur={() => commit(draft())}
            className={control}
          />
          <p className="mt-1 text-sm text-muted">{brief.idea.title}</p>
        </Field>
        <Field label="Inspiration">
          {brief.inspiration.items.length === 0 && !brief.inspiration.note.trim() ? (
            <p className="text-sm">None</p>
          ) : (
            <div className="space-y-3 text-sm">
              {brief.inspiration.items.map((item) => {
                const choice = item.kind === "image" ? photoChoices.find((photo) => photo.id === item.id) : undefined;
                const preview = item.kind === "image" ? photoUrls[item.id ?? item.path ?? ""] : "";
                return (
                  <div key={item.id ?? `${item.kind}:${item.label}`}>
                    {preview ? (
                      <PhotoThumbnail src={preview} name={item.label} />
                    ) : (
                      <p>{item.label}</p>
                    )}
                    {choice ? (
                      <div className="mt-2">
                        <label className="font-semibold" htmlFor={`photo-use-${choice.id}`}>
                          {PHOTO_USE_LABEL}
                        </label>
                        <select
                          id={`photo-use-${choice.id}`}
                          className={`${control} mt-1`}
                          value={choice.use}
                          disabled={pending}
                          onChange={(event) => {
                            const value = event.target.value;
                            const use = value === "likeness" || value === "exact" ? value : "inspiration";
                            changePhoto(choice.id, use);
                          }}
                        >
                          <option value="inspiration">{INSPIRATION_OPTION}</option>
                          <option value="likeness">{LIKENESS_OPTION}</option>
                          <option value="exact">{EXACT_OPTION}</option>
                        </select>
                        {choice.use === "likeness" ? (
                          <label className="mt-2 flex min-h-11 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={choice.consent}
                              disabled={pending}
                              onChange={(event) => changePhoto(choice.id, "likeness", event.target.checked)}
                            />
                            {CONSENT_LABEL}
                          </label>
                        ) : null}
                        {choice.use === "exact" ? (
                          <label className="mt-2 flex min-h-11 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={logoSlots.some((slot) => slot.photoId === choice.id && slot.saveToLibrary)}
                              disabled={pending}
                              onChange={(event) => {
                                const next = logoSlots.map((slot) =>
                                  slot.photoId === choice.id ? { ...slot, saveToLibrary: event.target.checked } : slot,
                                );
                                saveLogoSlots(next, photoChoices.map((photo) => (photo.id === choice.id ? { ...photo, use: "exact" as const, consent: false } : photo)));
                              }}
                            />
                            {SAVE_TO_LIBRARY_LABEL}
                          </label>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {brief.inspiration.note.trim() ? <p>Note: {brief.inspiration.note}</p> : null}
              {photoError ? (
                <p role="alert" className="text-danger">
                  {photoError}
                </p>
              ) : null}
              {photoChoices.some((photo) => photo.use === "likeness" && !photo.consent) ? (
                <p role="alert" className="text-danger">
                  {CONSENT_MESSAGE}
                </p>
              ) : null}
            </div>
          )}
        </Field>
        <Field label="Logo">
          <p className="text-sm text-muted">
            Drawn on the finished picture. The picture model never sees it. One logo per corner, up to four.
          </p>
          <div className="mt-3 space-y-3">
            {logoSlots.map((slot) => {
              const exact = slot.source === "exact";
              const photo = brief.inspiration.items.find((item) => item.id === slot.photoId);
              return (
                <div key={`${slot.source}:${slot.logoId || slot.photoId}`} className="rounded-[10px] border border-line p-3">
                  {exact ? (
                    <p className="font-semibold">{photo?.label ?? "As-is photo"}</p>
                  ) : (
                    <label className="block font-semibold" htmlFor={`logo-${slot.logoId}`}>
                      Logo
                      <select
                        id={`logo-${slot.logoId}`}
                        className={`${control} mt-1`}
                        value={slot.logoId}
                        disabled={pending}
                        onChange={(event) => {
                          const logoId = event.target.value;
                          if (logoSlots.some((item) => item.logoId === logoId && item !== slot)) return;
                          saveLogoSlots(logoSlots.map((item) => (item === slot ? { ...item, logoId } : item)));
                        }}
                      >
                        {logoLibrary.map((logo) => (
                          <option key={logo.id} value={logo.id}>
                            {logo.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="mt-2 grid gap-2 min-[640px]:grid-cols-3">
                    <label className="text-sm font-semibold">
                      Corner
                      <select
                        className={`${control} mt-1`}
                        value={slot.corner}
                        disabled={pending}
                        aria-label={`Corner for ${exact ? (photo?.label ?? "as-is photo") : "logo"}`}
                        onChange={(event) => {
                          const corner = event.target.value as LogoCorner;
                          if (logoSlots.some((item) => item !== slot && item.corner === corner)) {
                            setLogoError(CORNER_TAKEN_MESSAGE);
                            return;
                          }
                          saveLogoSlots(logoSlots.map((item) => (item === slot ? { ...item, corner } : item)));
                        }}
                      >
                        {LOGO_CORNERS.map((corner) => (
                          <option key={corner} value={corner} disabled={logoSlots.some((item) => item !== slot && item.corner === corner)}>
                            {LOGO_CORNER_LABELS[corner]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm font-semibold">
                      Size (% of width)
                      <input
                        type="number"
                        min={LOGO_SIZE_MIN}
                        max={LOGO_SIZE_MAX}
                        step="1"
                        className={`${control} mt-1`}
                        value={slot.sizePercent}
                        disabled={pending}
                        aria-label="Logo size"
                        onChange={(event) => {
                          const sizePercent = Number(event.target.value);
                          setLogoSlots(logoSlots.map((item) => (item === slot ? { ...item, sizePercent } : item)));
                        }}
                        onBlur={() => saveLogoSlots(logoSlots)}
                      />
                    </label>
                    <label className="text-sm font-semibold">
                      Gap (% of width)
                      <input
                        type="number"
                        min={LOGO_MARGIN_MIN}
                        max={LOGO_MARGIN_MAX}
                        step="1"
                        className={`${control} mt-1`}
                        value={slot.marginPercent}
                        disabled={pending}
                        aria-label="Logo gap"
                        onChange={(event) => {
                          const marginPercent = Number(event.target.value);
                          setLogoSlots(logoSlots.map((item) => (item === slot ? { ...item, marginPercent } : item)));
                        }}
                        onBlur={() => saveLogoSlots(logoSlots)}
                      />
                    </label>
                  </div>
                  {exact ? null : (
                    <button
                      type="button"
                      className={`${ghost} mt-2`}
                      disabled={pending}
                      onClick={() => saveLogoSlots(logoSlots.filter((item) => item !== slot))}
                    >
                      Remove logo
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {logoError ? (
            <p role="alert" className="mt-2 text-sm text-danger">
              {logoError}
            </p>
          ) : null}
          <button
            type="button"
            className={`${button} mt-3`}
            disabled={pending || logoSlots.length >= 4}
            onClick={() => {
              const corner = freeCorner(logoSlots, preferCorner());
              const unused = logoLibrary.find((logo) => !logoSlots.some((slot) => slot.logoId === logo.id));
              if (!unused) {
                setLogoError(logoLibrary.length === 0 ? "Add a logo on the Handles page first." : "That logo is already on this picture.");
                return;
              }
              if (!corner) {
                setLogoError(LOGO_LIMIT_MESSAGE);
                return;
              }
              const first = handles.find((handle) => handle.id === handleIds[0]);
              saveLogoSlots([
                ...logoSlots,
                {
                  source: "library",
                  logoId: unused.id,
                  photoId: "",
                  corner,
                  sizePercent: first?.logoSizePercent ?? DEFAULT_LOGO_SIZE,
                  marginPercent: first?.logoMarginPercent ?? DEFAULT_LOGO_MARGIN,
                  saveToLibrary: false,
                },
              ]);
            }}
          >
            Add a logo
          </button>
        </Field>
        <Field label="Angle" htmlFor="b-angle">
          <textarea
            id="b-angle"
            value={angle}
            rows={2}
            disabled={pending}
            placeholder="Why this post works"
            onChange={(event) => setAngle(event.target.value)}
            onBlur={() => commit(draft())}
            className={control}
          />
        </Field>
        <Field label="Key message" htmlFor="b-key">
          <input
            id="b-key"
            value={keyMessage}
            disabled={pending}
            placeholder="The one sentence to land"
            onChange={(event) => setKeyMessage(event.target.value)}
            onBlur={() => commit(draft())}
            className={control}
          />
        </Field>
        <Field label="Visual concept" htmlFor="b-visual">
          <input
            id="b-visual"
            value={visualConcept}
            disabled={pending}
            placeholder="One sentence describing the picture"
            onChange={(event) => setVisualConcept(event.target.value)}
            onBlur={() => commit(draft())}
            className={control}
          />
        </Field>
        <Field label="Picture direction" htmlFor="b-direction">
          <textarea
            id="b-direction"
            value={pictureDirection}
            rows={3}
            disabled={pending}
            placeholder="close-up, warm evening light, no people, leave the top third empty"
            onChange={(event) => setPictureDirection(event.target.value)}
            onBlur={() => commit(draft())}
            className={control}
          />
          <p className={`mt-1 text-sm ${directionCount > PICTURE_DIRECTION_MAX ? "text-danger" : "text-muted"}`}>
            {directionCount} / {PICTURE_DIRECTION_MAX}. Optional. Your words win over the model&apos;s own choices.
          </p>
        </Field>
        <Field label="Tone">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Tone">
            {[...DEFAULT_TONES, ...customTones].map((tone) => {
              const on = tones.includes(tone);
              return (
                <button
                  key={tone}
                  type="button"
                  className={chipClass(on)}
                  aria-pressed={on}
                  disabled={pending}
                  onClick={() => {
                    const next = on ? tones.filter((item) => item !== tone) : [...tones, tone];
                    setTones(next);
                    commit(draft({ tones: next }));
                  }}
                >
                  {tone}
                  {defaults.has(tone) ? (
                    <span className="ml-1.5 rounded-full bg-acorn-bg px-2 py-0.5 text-xs font-semibold text-acorn">Default</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </Field>
        <Field label="Goal" htmlFor="b-goal">
          <select
            id="b-goal"
            value={goal}
            disabled={pending}
            onChange={(event) => {
              setGoal(event.target.value);
              commit(draft({ goal: event.target.value }));
            }}
            className={control}
          >
            <option value="">Not set</option>
            {GOALS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </Field>
        <Field label="Takeaway" htmlFor="b-tk">
          <input
            id="b-tk"
            value={takeaway}
            disabled={pending}
            placeholder="Optional"
            onChange={(event) => setTakeaway(event.target.value)}
            onBlur={() => commit(draft())}
            className={control}
          />
        </Field>
        <Field label="Handles">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Handles">
            {handles.map((handle) => {
              const on = handleIds.includes(handle.id);
              return (
                <button
                  key={handle.id}
                  type="button"
                  className={chipClass(on)}
                  aria-pressed={on}
                  disabled={pending}
                  onClick={() => {
                    const next = on ? handleIds.filter((id) => id !== handle.id) : [...handleIds, handle.id];
                    setHandleIds(next);
                    if (!logosTouched) {
                      const first = handles.find((item) => item.id === next[0]);
                      setLogoSlots(
                        first?.defaultLogoId
                          ? [
                              {
                                source: "library",
                                logoId: first.defaultLogoId,
                                photoId: "",
                                corner: first.logoCorner ?? DEFAULT_LOGO_CORNER,
                                sizePercent: first.logoSizePercent ?? DEFAULT_LOGO_SIZE,
                                marginPercent: first.logoMarginPercent ?? DEFAULT_LOGO_MARGIN,
                                saveToLibrary: false,
                              },
                            ]
                          : logoSlots.filter((slot) => slot.source === "exact"),
                      );
                    }
                    commit(draft({ handleIds: next }));
                  }}
                >
                  {handle.name} <span className="ml-1 text-sm text-muted">{handle.platform}</span>
                </button>
              );
            })}
            <button type="button" className={chipClass(false)} disabled={pending} onClick={() => leave("add-handle")}>
              + Add a handle
            </button>
          </div>
        </Field>
        <Field label="Post type" htmlFor="b-type">
          <select
            id="b-type"
            value={postType}
            disabled={pending}
            onChange={(event) => {
              setPostType(event.target.value);
              commit(draft({ postType: event.target.value }));
            }}
            className={control}
          >
            {postType ? null : <option value="">Not set</option>}
            {POST_TYPES.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </Field>
        <Field label="Picture shape" htmlFor="b-shape">
          <select
            id="b-shape"
            value={shape}
            disabled={pending}
            onChange={(event) => {
              const value = event.target.value;
              const platformDefault = pictureAspectRatio({ handles: previewHandles, postType });
              const stored = value === platformDefault ? "" : value;
              setImageAspectRatio(stored);
              commit(draft({ imageAspectRatio: stored }));
            }}
            className={control}
          >
            {PICTURE_ASPECT_RATIOS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <p className="mt-1 text-sm text-muted">The first handle sets this. Pick another shape for this post.</p>
        </Field>
        <Field label="Look" htmlFor="b-style">
          <select
            id="b-style"
            value={look}
            disabled={pending}
            onChange={(event) => {
              setLook(event.target.value);
              commit(draft({ look: event.target.value }));
            }}
            className={control}
          >
            {look ? null : <option value="">Not set</option>}
            {LOOKS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </Field>
        <Field label="Must include" htmlFor="b-must">
          <input
            id="b-must"
            value={mustInclude}
            disabled={pending}
            onChange={(event) => setMustInclude(event.target.value)}
            onBlur={() => commit(draft())}
            className={control}
          />
        </Field>
        <Field label="Call to action" htmlFor="b-cta">
          <input
            id="b-cta"
            value={callToAction}
            disabled={pending}
            onChange={(event) => setCallToAction(event.target.value)}
            onBlur={() => commit(draft())}
            className={control}
          />
        </Field>
        <ReadOnly label="Timing" value={brief.timing || "Not set"} />
        <Field label="Your photo">
          {brief.ownPhoto && ownPhotoUrl ? (
            <div className="pt-2">
              <PhotoThumbnail
                src={ownPhotoUrl}
                name={brief.ownPhoto.fileName}
                disabled={pending}
                onRemove={() => {
                  const body = new FormData();
                  body.set("workspaceId", workspaceId);
                  body.set("intent", "clear-photo");
                  body.set("answers", JSON.stringify(answers));
                  start(async () => {
                    const result = await shapeAction(body);
                    if (result.error) onDone(result);
                    else router.refresh();
                  });
                }}
              />
            </div>
          ) : (
            <p className="pt-2.5 text-sm">{brief.ownPhoto?.fileName || "None"}</p>
          )}
        </Field>
        <ReadOnly label="Versions" value={String(brief.variations)} />
        <Field label="From handles">
          {brief.handles.length === 0 ? (
            <p className="text-sm">None</p>
          ) : (
            brief.handles.map((handle) => (
              <p key={handle.id} className="mb-2 text-sm">
                <b>
                  {handle.name} · {handle.platform}
                </b>
                <br />
                {handle.learnedStyle}
                {handle.wordsToAvoid.length > 0 ? (
                  <>
                    <br />
                    Words to avoid: {handle.wordsToAvoid.join(", ")}
                  </>
                ) : null}
              </p>
            ))
          )}
        </Field>
        <section className="mt-4 border-t border-line pt-4">
          <h2 className="text-sm font-semibold">Caption prompts</h2>
          <p className="mt-1 text-sm text-muted">Read-only. One per handle. Edit the brief to change them.</p>
          {captionPrompts.length === 0 ? (
            <p className="mt-3 text-sm">Pick a handle to write a caption prompt.</p>
          ) : (
            captionPrompts.map((item) => (
              <div key={item.id} className="mt-3">
                <p className="text-sm font-semibold">{item.label}</p>
                <pre
                  role="region"
                  aria-label={`Caption prompt for ${item.label}`}
                  className="mt-1 overflow-x-auto rounded-[10px] bg-panel p-3 text-[13px] whitespace-pre-wrap"
                >
                  {item.prompt}
                </pre>
              </div>
            ))
          )}
        </section>
        <section className="mt-4">
          <h2 className="text-sm font-semibold">Image prompt</h2>
          <p className="mt-1 text-sm text-muted">
            Read-only. Changing the picture direction, the visual concept, the look, the key message, or the post type rewrites it.
          </p>
          {imagePrompt ? (
            <pre role="region" aria-label="Image prompt" className="mt-3 overflow-x-auto rounded-[10px] bg-panel p-3 text-[13px] whitespace-pre-wrap">
              {imagePrompt}
            </pre>
          ) : (
            <p className="mt-3 text-sm">Not written yet.</p>
          )}
        </section>
      </div>
      <aside className="rounded-[14px] bg-panel p-5">
        <p className="text-sm text-muted">Maximum cost</p>
        {shownEstimate ? (
          <p className="mt-2 font-display text-[32px] leading-none font-semibold text-acorn">{ceilingHeading(shownEstimate)}</p>
        ) : (
          <p className="mt-2 text-sm">{COST_UNAVAILABLE_MESSAGE}</p>
        )}
        {pictureMode === "ai" && typicalPerVersionUsd !== null ? <p className="mt-2 text-sm">{typicalLine(typicalPerVersionUsd)}</p> : null}
        <p className="mt-2 text-sm">
          {pictureMode === "user_photo"
            ? captionOnlyCostSentence(brief.variations, brief.handles.length)
            : costSentence(brief.variations, brief.handles.length)}
        </p>
        {pictureMode === "user_photo" ? (
          <div className="mt-2 mb-4 space-y-2 text-sm text-muted">
            <p>{NO_PICTURE_COST_NOTE}</p>
            <p>{PHOTO_CAPTION_NOTE}</p>
          </div>
        ) : (
          <p className="mt-2 mb-4 text-sm text-muted">{IMAGE_REWRITE_NOTE}</p>
        )}
        <p className="mb-2 text-sm">
          Paid by: <b>Dave&apos;s key</b>
        </p>
        <div className="mb-4 text-sm">
          <div className="flex justify-between gap-3">
            <span>{workspaceName} this month</span>
            <span>{formatUsd(leftUsd)} left</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
            <div className="h-full rounded-full bg-oak" style={{ width: `${spendMeterPercent(spendUsd, capUsd)}%` }} />
          </div>
        </div>
        {draftState === "ready" ? (
          <Link href="/draft" className={`${button} w-full border-oak bg-oak text-on-oak no-underline`}>
            {REVIEW_DRAFT}
          </Link>
        ) : (
          <button
            type="button"
            className={`${button} w-full border-oak bg-oak text-on-oak`}
            disabled={blocked || pending || pictureBusy}
            onClick={make}
          >
            {draftState === "partial" ? FINISH_POST : brief.variations > 1 ? MAKE_MANY : MAKE_ONE}
          </button>
        )}
        {draftState === "partial" ? (
          <Link href="/draft" className={`${ghost} mt-2 w-full no-underline`}>
            {REVIEW_PARTIAL}
          </Link>
        ) : null}
        {handleIds.length === 0 ? <p className="mt-2 text-sm text-danger">{PICK_HANDLE_MESSAGE}</p> : null}
        {handleIds.length > 0 && shownOver && draftState !== "partial" ? (
          <p className="mt-2 text-sm text-danger">{POST_CAP_MESSAGE}</p>
        ) : null}
        {handleIds.length > 0 && pictureMode === "ai" && !imagePrompt ? (
          <p className="mt-2 text-sm text-danger">{NO_IMAGE_PROMPT_MESSAGE}</p>
        ) : null}
        {pictureMode === "user_photo" && !photoName ? (
          <p className="mt-2 text-sm text-danger">Choose a photo, or switch back to Make an AI picture.</p>
        ) : null}
        <button type="button" className={`${ghost} mt-2 w-full`} disabled={pending} onClick={() => leave("revise")}>
          Back to the questions
        </button>
      </aside>
    </div>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-line py-3 last:border-b-0 min-[601px]:grid-cols-[11em_minmax(0,1fr)] min-[601px]:items-start min-[601px]:gap-3">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="pt-2.5 text-sm font-semibold">
          {label}
        </label>
      ) : (
        <span className="pt-2.5 text-sm font-semibold">{label}</span>
      )}
      <div>{children}</div>
    </div>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <Field label={label}>
      <p className="pt-2.5 text-sm">{value}</p>
    </Field>
  );
}
