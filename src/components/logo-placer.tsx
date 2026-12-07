"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  CANCEL_PLACEMENT,
  LOGO_CORNER_LABELS,
  LOGO_CORNERS,
  LOGO_SIZE_MAX,
  LOGO_SIZE_MIN,
  PLACE_IN_CORNER,
  PLACEMENT_HINT,
  PLACEMENT_SIZE_LABEL,
  RESET_TO_CORNER,
  SAVE_PLACEMENT,
} from "@/lib/logo-copy";
import {
  applyPointerDrag,
  clampLogoBox,
  nudgePlacement,
  placementAtCorner,
  resetToCorner,
  setPlacementWidth,
  type FractionBox,
  type PlacementEdit,
  type ResizeHandle,
} from "@/lib/logo-placement";
import type { PlacedLogoView } from "@/lib/post-view";

const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-3.5 py-2.5 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;

const HANDLES: { id: ResizeHandle; label: string; left: string; top: string }[] = [
  { id: "nw", label: "top left", left: "-22px", top: "-22px" },
  { id: "ne", label: "top right", left: "calc(100% - 22px)", top: "-22px" },
  { id: "sw", label: "bottom left", left: "-22px", top: "calc(100% - 22px)" },
  { id: "se", label: "bottom right", left: "calc(100% - 22px)", top: "calc(100% - 22px)" },
];

type Size = { width: number; height: number };

type DragSession = {
  pointerId: number;
  pointerType: string;
  key: string;
  mode: "move" | ResizeHandle;
  start: FractionBox;
  originX: number;
  originY: number;
};

function readSize(image: HTMLImageElement): Size | null {
  if (image.naturalWidth < 1 || image.naturalHeight < 1) return null;
  return { width: image.naturalWidth, height: image.naturalHeight };
}

// A data URL can finish before React attaches onLoad. Read it from the element too.
function whenReady(image: HTMLImageElement, apply: () => void) {
  if (image.complete && image.naturalWidth > 0) apply();
  else image.addEventListener("load", apply, { once: true });
}

export function LogoPlacer({
  pictureUrl,
  logos,
  saving,
  onSave,
  onCancel,
}: {
  pictureUrl: string;
  logos: PlacedLogoView[];
  saving: boolean;
  onSave: (edits: PlacementEdit[]) => void;
  onCancel: () => void;
}) {
  const [boxes, setBoxes] = useState<Record<string, FractionBox>>(() =>
    Object.fromEntries(logos.map((logo) => [logo.key, { x: logo.x, y: logo.y, width: logo.width, height: logo.height }])),
  );
  const [selected, setSelected] = useState(logos[0]?.key ?? "");
  const [pictureSize, setPictureSize] = useState<Size | null>(null);
  const [logoSizes, setLogoSizes] = useState<Record<string, Size>>({});
  const [lastPointerType, setLastPointerType] = useState("");
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<DragSession | null>(null);
  const current = logos.find((logo) => logo.key === selected) ?? logos[0];

  function shown(key: string): FractionBox | undefined {
    const raw = boxes[key];
    if (!raw) return undefined;
    const logoSize = logoSizes[key];
    if (!pictureSize || !logoSize) return raw;
    return (
      clampLogoBox({
        x: raw.x,
        y: raw.y,
        width: raw.width,
        pictureWidth: pictureSize.width,
        pictureHeight: pictureSize.height,
        logoWidth: logoSize.width,
        logoHeight: logoSize.height,
      }) ?? raw
    );
  }

  const box = current ? shown(current.key) : undefined;

  function frameFor(key: string) {
    const logo = logoSizes[key];
    if (!pictureSize || !logo) return null;
    return {
      pictureWidth: pictureSize.width,
      pictureHeight: pictureSize.height,
      logoWidth: logo.width,
      logoHeight: logo.height,
    };
  }

  function begin(event: PointerEvent<HTMLElement>, key: string, mode: "move" | ResizeHandle) {
    if (saving) return;
    event.preventDefault();
    event.stopPropagation();
    const start = shown(key);
    if (!start) return;
    setSelected(key);
    event.currentTarget.focus();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A synthetic pointer in a test may not be capturable. The move events still hit this element.
    }
    drag.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType || "mouse",
      key,
      mode,
      start,
      originX: event.clientX,
      originY: event.clientY,
    };
    setLastPointerType(event.pointerType || "mouse");
  }

  function move(event: PointerEvent<HTMLElement>) {
    const session = drag.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const frame = frameRef.current?.getBoundingClientRect();
    if (!frame || frame.width < 1 || frame.height < 1) return;
    const dims = frameFor(session.key);
    if (!dims) return;
    const dx = (event.clientX - session.originX) / frame.width;
    const dy = (event.clientY - session.originY) / frame.height;
    const next = applyPointerDrag({
      start: session.start,
      frame: dims,
      drag:
        session.mode === "move"
          ? { kind: "move", pointerType: session.pointerType, dx, dy }
          : { kind: "resize", handle: session.mode, pointerType: session.pointerType, dx, dy },
    });
    if (!next) return;
    setBoxes((existing) => ({ ...existing, [session.key]: next }));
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

  function update(key: string, next: FractionBox | null) {
    if (!next) return;
    setBoxes((existing) => ({ ...existing, [key]: next }));
  }

  function nudge(direction: "left" | "right" | "up" | "down") {
    if (!current || !box || saving) return;
    const dims = frameFor(current.key);
    if (!dims) return;
    update(current.key, nudgePlacement(box, direction, dims));
  }

  function onKey(event: KeyboardEvent<HTMLElement>) {
    const direction =
      event.key === "ArrowLeft" ? "left" : event.key === "ArrowRight" ? "right" : event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : null;
    if (!direction) return;
    event.preventDefault();
    nudge(direction);
  }

  const sizePercent = box ? Math.round(box.width * 100) : LOGO_SIZE_MIN;

  return (
    <div>
      <p className="mb-2 text-sm text-muted">{PLACEMENT_HINT}</p>
      <div ref={frameRef} className="relative inline-block max-w-full align-top">
        {/* The clean picture. The logos sit on top and are not burned in until Save. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={pictureUrl}
          alt=""
          draggable={false}
          ref={(image) => {
            if (!image) return;
            whenReady(image, () => {
              const size = readSize(image);
              if (!size) return;
              setPictureSize((current) => (current && current.width === size.width && current.height === size.height ? current : size));
            });
          }}
          className="block h-auto max-h-[620px] w-full max-w-full rounded-[14px] bg-panel"
        />
        <div
          className="absolute inset-0"
          data-logo-stage
          data-last-pointer-type={lastPointerType}
          style={{ touchAction: "none" }}
        >
          {logos.map((logo) => {
            const placed = shown(logo.key);
            const active = logo.key === (current?.key ?? "");
            const label = `${logo.name}, ${LOGO_CORNER_LABELS[logo.corner]}`;
            if (!placed) return null;
            return (
              <div
                key={logo.key}
                role="button"
                tabIndex={0}
                aria-pressed={active}
                aria-label={label}
                data-logo-key={logo.key}
                onPointerDown={(event) => begin(event, logo.key, "move")}
                onPointerMove={move}
                onPointerUp={finish}
                onPointerCancel={finish}
                onKeyDown={onKey}
                onContextMenu={(event) => event.preventDefault()}
                className="absolute"
                style={{
                  left: `${placed.x * 100}%`,
                  top: `${placed.y * 100}%`,
                  width: `${placed.width * 100}%`,
                  height: `${placed.height * 100}%`,
                  touchAction: "none",
                  userSelect: "none",
                  WebkitUserSelect: "none",
                  WebkitTouchCallout: "none",
                  zIndex: active ? 2 : 1,
                  outline: active ? "2px solid var(--oak)" : "none",
                  outlineOffset: "1px",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={logo.imageUrl}
                  alt=""
                  draggable={false}
                  ref={(image) => {
                    if (!image) return;
                    whenReady(image, () => {
                      const size = readSize(image);
                      if (!size) return;
                      setLogoSizes((existing) => {
                        const current = existing[logo.key];
                        if (current && current.width === size.width && current.height === size.height) return existing;
                        return { ...existing, [logo.key]: size };
                      });
                    });
                  }}
                  className="pointer-events-none h-full w-full"
                  style={{ WebkitTouchCallout: "none", userSelect: "none" }}
                />
                {active
                  ? HANDLES.map((handle) => (
                      <button
                        key={handle.id}
                        type="button"
                        aria-label={`Resize ${logo.name} from the ${handle.label}`}
                        className="absolute size-11 cursor-pointer border-0 bg-transparent p-0"
                        style={{ left: handle.left, top: handle.top, touchAction: "none", WebkitTouchCallout: "none" }}
                        onPointerDown={(event) => begin(event, logo.key, handle.id)}
                        onPointerMove={move}
                        onPointerUp={finish}
                        onPointerCancel={finish}
                        onKeyDown={onKey}
                      >
                        <span className="pointer-events-none absolute top-1/2 left-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-oak bg-bg" />
                      </button>
                    ))
                  : null}
              </div>
            );
          })}
        </div>
      </div>
      {logos.length > 1 ? (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Logos">
          {logos.map((logo) => (
            <button
              key={logo.key}
              type="button"
              className={button}
              aria-pressed={logo.key === current?.key}
              onClick={() => setSelected(logo.key)}
            >
              {logo.name}
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-3">
        <label className="text-sm font-semibold" htmlFor="logo-size">
          {PLACEMENT_SIZE_LABEL}
          <span className="font-normal text-muted"> · {sizePercent}% of the picture width</span>
        </label>
        <input
          id="logo-size"
          type="range"
          min={LOGO_SIZE_MIN}
          max={LOGO_SIZE_MAX}
          step={1}
          value={Math.min(LOGO_SIZE_MAX, Math.max(LOGO_SIZE_MIN, sizePercent))}
          disabled={saving || !current || !frameFor(current.key)}
          onChange={(event) => {
            if (!current || !box) return;
            const dims = frameFor(current.key);
            if (!dims) return;
            update(current.key, setPlacementWidth(box, Number(event.target.value) / 100, dims));
          }}
          className="mt-1 block h-11 w-full"
        />
      </div>
      <div className="mt-3">
        <p className="text-sm font-semibold">{PLACE_IN_CORNER}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {LOGO_CORNERS.map((corner) => (
            <button
              key={corner}
              type="button"
              className={button}
              disabled={saving || !current || !box || !frameFor(current?.key ?? "")}
              onClick={() => {
                if (!current || !box) return;
                const dims = frameFor(current.key);
                if (!dims) return;
                update(
                  current.key,
                  placementAtCorner({
                    ...dims,
                    corner,
                    width: box.width,
                    marginPercent: current.marginPercent,
                  }),
                );
              }}
            >
              {LOGO_CORNER_LABELS[corner]}
            </button>
          ))}
          <button
            type="button"
            className={button}
            disabled={saving || !current || !frameFor(current?.key ?? "")}
            onClick={() => {
              if (!current) return;
              const dims = frameFor(current.key);
              if (!dims) return;
              update(
                current.key,
                resetToCorner({
                  ...dims,
                  corner: current.corner,
                  sizePercent: current.sizePercent,
                  marginPercent: current.marginPercent,
                }),
              );
            }}
          >
            {RESET_TO_CORNER}
          </button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={primary}
          disabled={saving || !current}
          onClick={() => {
            onSave(
              logos.flatMap((logo) => {
                const placed = shown(logo.key);
                return placed ? [{ key: logo.key, x: placed.x, y: placed.y, width: placed.width }] : [];
              }),
            );
          }}
        >
          {saving ? "Saving…" : SAVE_PLACEMENT}
        </button>
        <button type="button" className={button} disabled={saving} onClick={onCancel}>
          {CANCEL_PLACEMENT}
        </button>
      </div>
    </div>
  );
}
