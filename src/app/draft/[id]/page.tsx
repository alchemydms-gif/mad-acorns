import { Suspense } from "react";
import { DraftGate } from "@/app/draft/draft-gate";

export const maxDuration = 60;

async function OpenDraft({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DraftGate draftId={id} />;
}

export default function DraftByIdPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading the draft…</p>}>
      <OpenDraft params={params} />
    </Suspense>
  );
}
