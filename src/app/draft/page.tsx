import { Suspense } from "react";
import { DraftGate } from "@/app/draft/draft-gate";

export const maxDuration = 60;

export default function DraftPage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading the draft…</p>}>
      <DraftGate />
    </Suspense>
  );
}
