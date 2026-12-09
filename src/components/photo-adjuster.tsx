"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  ADJUST_HINT,
  ADJUST_PREVIEW_FAILED,
  CANCEL_ADJUSTMENTS,
  CROP_PRESETS,
  RESET_ADJUSTMENTS,
  RESET_BRIGHTNESS,
  ROTATE_LEFT,
  ROTATE_RIGHT,
  SAVE_ADJUSTMENTS,
  applyCropPointer,
  identityAdjustments,
  largestCenteredCrop,
  nudgeCrop,
  presetForCrop,
  rotatedSize,
  turn,
  type CropHandle,
  type CropPointer,
  type CropPresetId,
  type PhotoAdjustments,
} from "@/lib/photo-adjust";

const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-3.5 py-2.5 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;

const HANDLES: { id: CropHandle; label: string; x: "start" | "end"; y: "start" | "end" }[] = [
  { id: "nw", label: "top left", x: "start", y: "start" },
  { id: "ne", label: "top right", x: "end", y: "start" },
  { id: "sw", label: "bottom left", x: "start", y: "end" },
  { id: "se", label: "bottom right", x: "end", y: "end" },
];

type DragSession = {
  pointerId: number;
  pointerType: string;
  mode: "move" | CropHandle;
  start: PhotoAdjustments["crop"];
  originX: number;
  originY: number;
};

function paint(canvas: HTMLCanvasElement, image: HTMLImageElement, rotation: PhotoAdjustments["rotation"], brightness: number) {
  const size = rotatedSize(image.naturalWidth, image.naturalHeight, rotation);
  if (canvas.width !== size.width) canvas.width = size.width;
  if (canvas.height !== size.height) canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, size.width, size.height);
  context.save();
  context.filter = `brightness(${100 + brightness}%)`;
  context.translate(size.width / 2, size.height / 2);
  context.rotate((rotation * Math.PI) / 180);
  context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
  context.restore();
}

export function PhotoAdjuster({
  baseUrl,
  initial,
  saving,
  onSave,
  onCancel,
}: {
  baseUrl: string;
  initial: PhotoAdjustments;
  saving: boolean;
  onSave: (adjustments: PhotoAdjustments) => void;
  onCancel: () => void;
}) {
  const [adjustments, setAdjustments] = useState<PhotoAdjustments>(initial);
  const [preset, setPreset] = useState<CropPresetId>("free");
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [lastPointerType, setLastPointerType] = useState("");
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<DragSession | null>(null);
  const starting = useRef(initial);
  const frame = image ? rotatedSize(image.naturalWidth, image.naturalHeight, adjustments.rotation) : { width: 1, height: 1 };
  const ratio = CROP_PRESETS.find((item) => item.id === preset)?.ratio ?? null;

  useEffect(() => {
    let cancelled = false;
    const element = new Image();
    element.onload = () => {
      if (!cancelled) {
        setImage(element);
        setPreviewError(false);
        const size = rotatedSize(element.naturalWidth, element.naturalHeight, starting.current.rotation);
        setPreset(presetForCrop(starting.current.crop, size.width, size.height));
      }
    };
    element.onerror = () => {
      if (!cancelled) setPreviewError(true);
    };
    element.src = baseUrl;
    return () => {
      cancelled = true;
    };
  }, [baseUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    paint(canvas, image, adjustments.rotation, adjustments.brightness);
  }, [image, adjustments.rotation, adjustments.brightness]);

  function begin(event: PointerEvent<HTMLElement>, mode: "move" | CropHandle) {
    if (saving) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A synthetic pointer in a test may not be capturable.
    }
    drag.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType || "mouse",
      mode,
      start: { ...adjustments.crop },
      originX: event.clientX,
      originY: event.clientY,
    };
    setLastPointerType(event.pointerType || "mouse");
  }

  function move(event: PointerEvent<HTMLElement>) {
    const session = drag.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const bounds = frameRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width < 1 || bounds.height < 1) return;
    const dx = (event.clientX - session.originX) / bounds.width;
    const dy = (event.clientY - session.originY) / bounds.height;
    const pointer: CropPointer =
      session.mode === "move"
        ? { kind: "move", dx, dy }
        : { kind: "resize", handle: session.mode, dx, dy };
    const next = applyCropPointer(session.start, pointer, frame, ratio);
    if (!next) return;
    setAdjustments((current) => ({ ...current, crop: next }));
  }

  function finish(event: PointerEvent<HTMLElement>) {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The pointer was already released.
    }
    drag.current = null;
  }

  function choosePreset(id: CropPresetId) {
    const chosen = CROP_PRESETS.find((item) => item.id === id);
    if (!chosen) return;
    setPreset(id);
    if (chosen.ratio == null || !image) return;
    const size = rotatedSize(image.naturalWidth, image.naturalHeight, adjustments.rotation);
    const crop = largestCenteredCrop(size.width, size.height, chosen.ratio);
    setAdjustments((current) => ({ ...current, crop }));
  }

  function rotate(direction: "left" | "right") {
    const rotation = turn(adjustments.rotation, direction);
    const chosen = CROP_PRESETS.find((item) => item.id === preset);
    const size = image ? rotatedSize(image.naturalWidth, image.naturalHeight, rotation) : frame;
    const crop = chosen?.ratio != null ? largestCenteredCrop(size.width, size.height, chosen.ratio) : adjustments.crop;
    setAdjustments((current) => ({ ...current, rotation, crop }));
  }

  function onKey(event: KeyboardEvent<HTMLElement>) {
    const direction =
      event.key === "ArrowLeft" ? "left" : event.key === "ArrowRight" ? "right" : event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : null;
    if (!direction) return;
    event.preventDefault();
    const next = nudgeCrop(adjustments.crop, direction);
    if (next) setAdjustments((current) => ({ ...current, crop: next }));
  }

  function reset() {
    setPreset("free");
    setAdjustments(identityAdjustments());
  }

  const crop = adjustments.crop;

  return (
    <div>
      <p className="mb-2 text-sm text-muted">{ADJUST_HINT}</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Crop shape">
        {CROP_PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`${button} ${preset === item.id ? "border-oak bg-leaf" : ""}`}
            aria-pressed={preset === item.id}
            disabled={saving}
            onClick={() => choosePreset(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={button} disabled={saving} onClick={() => rotate("left")}>
          {ROTATE_LEFT}
        </button>
        <button type="button" className={button} disabled={saving} onClick={() => rotate("right")}>
          {ROTATE_RIGHT}
        </button>
      </div>
      {previewError ? <p className="mt-3 text-sm text-danger">{ADJUST_PREVIEW_FAILED}</p> : null}
      <div
        ref={frameRef}
        data-adjust-stage
        data-last-pointer-type={lastPointerType}
        data-rotation={adjustments.rotation}
        data-brightness={adjustments.brightness}
        className="relative mt-3 block w-full max-w-full align-top"
        style={{ touchAction: "none" }}
      >
        {image ? (
          <canvas
            ref={canvasRef}
            className="block h-auto max-h-[70vh] w-full max-w-full rounded-[14px] bg-panel"
          />
        ) : (
          <div className="grid min-h-40 w-full max-w-full place-items-center rounded-[14px] bg-panel p-6 text-center text-sm text-muted">
            {previewError ? "Preview unavailable" : "Loading the photo…"}
          </div>
        )}
        {image ? (
          <>
            <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[14px]">
              <div
                role="button"
                tabIndex={0}
                aria-label="Crop"
                data-crop-x={crop.x}
                data-crop-y={crop.y}
                data-crop-width={crop.width}
                data-crop-height={crop.height}
                className="pointer-events-auto absolute border-2 border-white"
                style={{
                  left: `${crop.x * 100}%`,
                  top: `${crop.y * 100}%`,
                  width: `${crop.width * 100}%`,
                  height: `${crop.height * 100}%`,
                  boxShadow: "0 0 0 9999px rgba(20, 16, 12, 0.45)",
                  touchAction: "none",
                }}
                onPointerDown={(event) => begin(event, "move")}
                onPointerMove={move}
                onPointerUp={finish}
                onPointerCancel={finish}
                onKeyDown={onKey}
              />
            </div>
            {HANDLES.map((handle) => (
              <button
                key={handle.id}
                type="button"
                aria-label={`Resize crop from the ${handle.label}`}
                className="absolute z-10 h-11 w-11 cursor-pointer rounded-full border-2 border-white bg-oak"
                style={{
                  left: `calc(${(handle.x === "start" ? crop.x : crop.x + crop.width) * 100}% - 22px)`,
                  top: `calc(${(handle.y === "start" ? crop.y : crop.y + crop.height) * 100}% - 22px)`,
                  touchAction: "none",
                }}
                onPointerDown={(event) => begin(event, handle.id)}
                onPointerMove={move}
                onPointerUp={finish}
                onPointerCancel={finish}
              />
            ))}
          </>
        ) : null}
      </div>
      <label className="mt-4 block text-sm font-semibold" htmlFor="photo-brightness">
        Brightness
        <span className="ml-2 font-normal text-muted">
          {adjustments.brightness > 0 ? `+${adjustments.brightness}` : adjustments.brightness}%
        </span>
      </label>
      <input
        id="photo-brightness"
        type="range"
        min={-50}
        max={50}
        step={1}
        value={adjustments.brightness}
        disabled={saving}
        onChange={(event) => setAdjustments((current) => ({ ...current, brightness: Number(event.target.value) }))}
        className="mt-1 h-11 w-full"
      />
      <button
        type="button"
        className={`${button} mt-2`}
        disabled={saving || adjustments.brightness === 0}
        onClick={() => setAdjustments((current) => ({ ...current, brightness: 0 }))}
      >
        {RESET_BRIGHTNESS}
      </button>
      <div className="mt-4 flex flex-col gap-2 min-[480px]:flex-row min-[480px]:flex-wrap">
        <button type="button" className={primary} disabled={saving} onClick={() => onSave(adjustments)}>
          {SAVE_ADJUSTMENTS}
        </button>
        <button type="button" className={button} disabled={saving} onClick={reset}>
          {RESET_ADJUSTMENTS}
        </button>
        <button type="button" className={button} disabled={saving} onClick={onCancel}>
          {CANCEL_ADJUSTMENTS}
        </button>
      </div>
    </div>
  );
}
