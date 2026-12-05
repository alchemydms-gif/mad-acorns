"use client";

import { useState, useTransition } from "react";
import { setPictureTierAction } from "@/app/admin/actions";
import {
  PICTURE_TIER_HINT,
  PICTURE_TIER_LABEL,
  PICTURE_TIER_UNAVAILABLE,
  type PictureTier,
} from "@/lib/picture-tier";

const chip =
  "inline-flex min-h-11 items-center rounded-full border px-4 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50";

export function PictureTierSetting({
  tier,
  available,
}: {
  tier: PictureTier;
  available: boolean;
}) {
  const [current, setCurrent] = useState(tier);
  const [error, setError] = useState(available ? "" : PICTURE_TIER_UNAVAILABLE);
  const [pending, start] = useTransition();

  function pick(next: PictureTier) {
    if (!available || next === current) return;
    setError("");
    start(async () => {
      const result = await setPictureTierAction(next);
      if (result.error) {
        setError(result.error);
        return;
      }
      setCurrent(next);
    });
  }

  return (
    <section className="rounded-[14px] border border-line p-5">
      <h2>{PICTURE_TIER_LABEL}</h2>
      <p className="mt-2 text-sm text-muted">{PICTURE_TIER_HINT}</p>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={PICTURE_TIER_LABEL}>
        {(["best", "standard"] as const).map((choice) => (
          <button
            key={choice}
            type="button"
            className={`${chip} ${current === choice ? "border-oak bg-leaf" : "border-line bg-bg"}`}
            aria-pressed={current === choice}
            disabled={!available || pending}
            onClick={() => pick(choice)}
          >
            {choice === "best" ? "Best" : "Standard"}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </section>
  );
}
