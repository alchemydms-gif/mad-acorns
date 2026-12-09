"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  ADD_ANOTHER_LINE,
  CANCEL_TEXT,
  REMOVE_LINE,
  SAVE_TEXT,
  TEXT_COLORS,
  TEXT_FONTS,
  TEXT_HINT,
  TEXT_LAYER_MAX,
  applyTextPointer,
  newTextLayer,
  nudgeTextBox,
  type TextLayer,
  type TextPointer,
  type TextResizeHandle,
} from "@/lib/picture-text";
import { layoutText } from "@/lib/picture-text-layout";
import type { PlacedLogoView } from "@/lib/post-view";

const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-3.5 py-2.5 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;

const HANDLES: { id: TextResizeHandle; label: string; left: string; top: string }[] = [
  { id: "nw", label: "top left", left: "-22px", top: "-22px" },
  { id: "ne", label: "top right", left: "calc(100% - 22px)", top: "-22px" },
  { id: "sw", label: "bottom left", left: "-22px", top: "calc(100% - 22px)" },
  { id: "se", label: "bottom right", left: "calc(100% - 22px)", top: "calc(100% - 22px)" },
];

type Size = { width: number; height: number };

type DragSession = {
  pointerId: number;
  pointerType: string;
  id: string;
  mode: "move" | TextResizeHandle;
  start: { x: number; y: number; width: number; height: number; fontSize: number };
  originX: number;
  originY: number;
};

function readSize(image: HTMLImageElement): Size | null {
  if (image.naturalWidth < 1 || image.naturalHeight < 1) return null;
  return { width: image.naturalWidth, height: image.naturalHeight };
}

function whenReady(image: HTMLImageElement, apply: () => void) {
  if (image.complete && image.naturalWidth > 0) apply();
  else image.addEventListener("load", apply, { once: true });
}

export function TextPlacer({
  pictureUrl,
  logos,
  initialLayers,
  saving,
  onSave,
  onCancel,
}: {
  pictureUrl: string;
  logos: PlacedLogoView[];
  initialLayers: TextLayer[];
  saving: boolean;
  onSave: (layers: TextLayer[]) => void;
  onCancel: () => void;
}) {
  const [layers, setLayers] = useState<TextLayer[]>(() =>
    initialLayers.length > 0 ? initialLayers.map((layer) => ({ ...layer })) : [newTextLayer(crypto.randomUUID())],
  );
  const [selected, setSelected] = useState(layers[0]?.id ?? "");
  const [pictureSize, setPictureSize] = useState<Size | null>(null);
  const [lastPointerType, setLastPointerType] = useState("");
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<DragSession | null>(null);
  const size = pictureSize ?? { width: 1000, height: 1000 };
  const laid = layers.flatMap((layer) => {
    const next = layoutText(layer, size.width, size.height);
    return next ? [next] : [];
  });
  const current = laid.find((item) => item.layer.id === selected) ?? laid[0];

  function begin(event: PointerEvent<HTMLElement>, id: string, mode: "move" | TextResizeHandle) {
    if (saving) return;
    event.preventDefault();
    event.stopPropagation();
    const start = laid.find((item) => item.layer.id === id);
    if (!start) return;
    setSelected(id);
    event.currentTarget.focus();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A synthetic pointer in a test may not be capturable.
    }
    drag.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType || "mouse",
      id,
      mode,
      start: {
        x: start.layer.x,
        y: start.layer.y,
        width: start.layer.width,
        height: start.height,
        fontSize: start.layer.fontSize,
      },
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
    const dx = (event.clientX - session.originX) / frame.width;
    const dy = (event.clientY - session.originY) / frame.height;
    const dragPoint: TextPointer =
      session.mode === "move"
        ? { kind: "move", pointerType: session.pointerType, dx, dy }
        : { kind: "resize", handle: session.mode, pointerType: session.pointerType, dx, dy };
    const next = applyTextPointer(session.start, dragPoint);
    if (!next) return;
    setLayers((existing) =>
      existing.map((layer) =>
        layer.id === session.id ? { ...layer, x: next.x, y: next.y, width: next.width, fontSize: next.fontSize } : layer,
      ),
    );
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

  function nudge(direction: "left" | "right" | "up" | "down") {
    if (!current || saving) return;
    const next = nudgeTextBox(
      {
        x: current.layer.x,
        y: current.layer.y,
        width: current.layer.width,
        height: current.height,
        fontSize: current.layer.fontSize,
      },
      direction,
    );
    if (!next) return;
    setLayers((existing) =>
      existing.map((layer) =>
        layer.id === current.layer.id ? { ...layer, x: next.x, y: next.y, width: next.width, fontSize: next.fontSize } : layer,
      ),
    );
  }

  function onKey(event: KeyboardEvent<HTMLElement>) {
    const direction =
      event.key === "ArrowLeft" ? "left" : event.key === "ArrowRight" ? "right" : event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : null;
    if (!direction) return;
    event.preventDefault();
    nudge(direction);
  }

  function update(id: string, patch: Partial<TextLayer>) {
    setLayers((existing) => existing.map((layer) => (layer.id === id ? { ...layer, ...patch } : layer)));
  }

  return (
    <div>
      <p className="mb-2 text-sm text-muted">{TEXT_HINT}</p>
      <div ref={frameRef} className="relative inline-block max-w-full align-top">
        {/* The clean picture. Text is not burned in until Save. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={pictureUrl}
          alt=""
          draggable={false}
          ref={(image) => {
            if (!image) return;
            whenReady(image, () => {
              const next = readSize(image);
              if (!next) return;
              setPictureSize((currentSize) =>
                currentSize && currentSize.width === next.width && currentSize.height === next.height ? currentSize : next,
              );
            });
          }}
          data-clean-picture
          className="block h-auto max-h-[620px] w-full max-w-full rounded-[14px] bg-panel"
        />
        <div className="absolute inset-0" data-text-stage data-last-pointer-type={lastPointerType} style={{ touchAction: "none" }}>
          {logos.map((logo) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={logo.key}
              src={logo.imageUrl}
              alt=""
              draggable={false}
              className="pointer-events-none absolute"
              style={{
                left: `${logo.x * 100}%`,
                top: `${logo.y * 100}%`,
                width: `${logo.width * 100}%`,
                height: `${logo.height * 100}%`,
              }}
            />
          ))}
          {laid.map((item) => {
            const active = item.layer.id === (current?.layer.id ?? "");
            return (
              <div
                key={item.layer.id}
                role="button"
                tabIndex={0}
                aria-pressed={active}
                aria-label={`Text: ${item.layer.text}`}
                data-text-id={item.layer.id}
                data-text-x={item.layer.x}
                data-text-y={item.layer.y}
                data-text-width={item.layer.width}
                data-text-font-size={item.layer.fontSize}
                onPointerDown={(event) => begin(event, item.layer.id, "move")}
                onPointerMove={move}
                onPointerUp={finish}
                onPointerCancel={finish}
                onKeyDown={onKey}
                onContextMenu={(event) => event.preventDefault()}
                className="absolute"
                style={{
                  left: `${item.layer.x * 100}%`,
                  top: `${item.layer.y * 100}%`,
                  width: `${item.layer.width * 100}%`,
                  height: `${item.height * 100}%`,
                  touchAction: "none",
                  userSelect: "none",
                  WebkitUserSelect: "none",
                  WebkitTouchCallout: "none",
                  zIndex: active ? 2 : 1,
                  outline: active ? "2px solid var(--oak)" : "2px solid transparent",
                  outlineOffset: "1px",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`data:image/svg+xml,${encodeURIComponent(item.svg)}`} alt="" draggable={false} className="pointer-events-none h-full w-full" />
                {active
                  ? HANDLES.map((handle) => (
                      <button
                        key={handle.id}
                        type="button"
                        aria-label={`Resize text from the ${handle.label}`}
                        className="absolute h-11 w-11 rounded-full border-2 border-oak bg-bg"
                        style={{ left: handle.left, top: handle.top, touchAction: "none" }}
                        onPointerDown={(event) => begin(event, item.layer.id, handle.id)}
                        onPointerMove={move}
                        onPointerUp={finish}
                        onPointerCancel={finish}
                      />
                    ))
                  : null}
              </div>
            );
          })}
        </div>
      </div>
      {current ? (
        <div className="mt-3 grid gap-3">
          <label className="text-sm font-semibold" htmlFor="picture-text">
            Words
          </label>
          <input
            id="picture-text"
            value={current.layer.text}
            maxLength={80}
            onChange={(event) => update(current.layer.id, { text: event.target.value })}
            className="min-h-11 w-full rounded-[10px] border border-line bg-bg px-3 text-base text-ink"
          />
          <label className="text-sm font-semibold" htmlFor="picture-font">
            Font
          </label>
          <select
            id="picture-font"
            value={current.layer.fontId}
            onChange={(event) => {
              const fontId = TEXT_FONTS.find((font) => font.id === event.target.value)?.id;
              if (fontId) update(current.layer.id, { fontId });
            }}
            className="min-h-11 w-full rounded-[10px] border border-line bg-bg px-3 text-base text-ink"
          >
            {TEXT_FONTS.map((font) => (
              <option key={font.id} value={font.id}>
                {font.label}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Color">
            {TEXT_COLORS.map((color) => (
              <button
                key={color.id}
                type="button"
                aria-label={color.label}
                aria-pressed={current.layer.color === color.value}
                className="h-11 w-11 rounded-full border-2"
                style={{
                  background: color.value,
                  borderColor: current.layer.color === color.value ? "var(--oak)" : "var(--line)",
                }}
                onClick={() => update(current.layer.id, { color: color.value })}
              />
            ))}
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={current.layer.outline}
              onChange={(event) => update(current.layer.id, { outline: event.target.checked })}
            />
            Outline
          </label>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          disabled={saving || layers.length >= TEXT_LAYER_MAX}
          onClick={() => {
            const layer = newTextLayer(crypto.randomUUID(), layers.length);
            setLayers((existing) => [...existing, layer]);
            setSelected(layer.id);
          }}
        >
          {ADD_ANOTHER_LINE}
        </button>
        <button
          type="button"
          className={button}
          disabled={saving || !current}
          onClick={() => {
            const id = current?.layer.id;
            if (!id) return;
            const next = layers.filter((layer) => layer.id !== id);
            setLayers(next);
            setSelected(next[0]?.id ?? "");
          }}
        >
          {REMOVE_LINE}
        </button>
        <button
          type="button"
          className={primary}
          disabled={saving}
          onClick={() => onSave(laid.map((item) => ({ ...item.layer, text: item.layer.text.trim() })).filter((layer) => layer.text.length > 0))}
        >
          {SAVE_TEXT}
        </button>
        <button type="button" className={button} disabled={saving} onClick={onCancel}>
          {CANCEL_TEXT}
        </button>
      </div>
    </div>
  );
}
