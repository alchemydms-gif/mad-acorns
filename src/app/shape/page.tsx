import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/app/sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { BriefScreen } from "@/components/brief-screen";
import { ShapeScreen } from "@/components/shape-screen";
import { briefErrorMessage, loadPostEstimate, loadShapeScreen, loadTypicalPerVersion } from "@/lib/brief-shape";
import { listWorkspaceLogos } from "@/lib/logos";
import { signedInspirationUrl } from "@/lib/post-inputs";
import { listReferencePhotoOptions } from "@/lib/user-photo-store";
import { loadDraftProgress, makeErrorMessage } from "@/lib/post-drafts";
import type { DraftProgress } from "@/lib/post-view";
import { LOAD_MESSAGE, NO_IDEA_MESSAGE } from "@/lib/brief-view";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { listMyWorkspaces, viewerIsAdmin } from "@/lib/workspaces";

function LoadError({ message }: { message: string }) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
      <p role="alert">{message}</p>
      <Link href="/ideas" className="font-semibold text-oak">
        Back to ideas
      </Link>
      <form action={signOut}>
        <button type="submit" className="inline-flex min-h-11 items-center font-semibold text-oak">
          Sign out
        </button>
      </form>
    </main>
  );
}

async function ShapeGate() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) return <LoadError message={LOAD_MESSAGE} />;

  const remembered = parseWorkspaceId((await cookies()).get(WORKSPACE_COOKIE)?.value);
  const decision = routeAfterSignIn(loaded.workspaces, remembered);
  if (decision.destination === "pick") redirect("/workspaces");
  if (decision.destination === "enter" && decision.setCookie) redirect("/workspaces/continue?next=/shape");
  if (decision.destination === "empty") {
    return (
      <main className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
        <p>You&apos;re signed in, and you&apos;re not in a workspace yet.</p>
        <form action={signOut}>
          <button type="submit" className="inline-flex min-h-11 items-center font-semibold text-oak">
            Sign out
          </button>
        </form>
      </main>
    );
  }

  const current = loaded.workspaces.find((workspace) => workspace.id === decision.workspaceId);
  if (!current) redirect("/workspaces");

  const shell = (
    <AppShell workspace={current} workspaceCount={loaded.workspaces.length} isAdmin={await viewerIsAdmin(supabase)} current="home" />
  );

  let screen;
  try {
    screen = await loadShapeScreen(supabase, current.id);
  } catch (error) {
    return (
      <>
        {shell}
        <LoadError message={briefErrorMessage(error, LOAD_MESSAGE)} />
      </>
    );
  }

  if (!screen) {
    return (
      <>
        {shell}
        <main className="mx-auto w-full max-w-[720px] px-[max(1rem,3vw)] pt-8 pb-16">
          <h1>Shape the post</h1>
          <p className="mt-2 text-muted">{NO_IDEA_MESSAGE}</p>
          <Link href="/ideas" className="mt-4 inline-flex font-semibold text-oak">
            Back to ideas
          </Link>
        </main>
      </>
    );
  }

  if (screen.step === "saved" && screen.brief) {
    const handleCount = screen.brief.handles.length;
    const estimate = await loadPostEstimate(supabase, screen.brief.variations, handleCount);
    const typicalPerVersionUsd = await loadTypicalPerVersion(supabase, current.id, handleCount);
    let draftState: DraftProgress = "none";
    let logoLibrary: { id: string; name: string }[] = [];
    try {
      draftState = await loadDraftProgress(supabase, current.id, screen.version, screen.brief.variations);
    } catch (error) {
      return (
        <>
          {shell}
          <LoadError message={makeErrorMessage(error)} />
        </>
      );
    }
    let referencePhotos: { id: string; fileName: string }[] = [];
    try {
      logoLibrary = (await listWorkspaceLogos(supabase, current.id)).map((logo) => ({ id: logo.id, name: logo.name }));
    } catch {
      logoLibrary = [];
    }
    try {
      referencePhotos = await listReferencePhotoOptions(supabase, current.id);
    } catch {
      referencePhotos = [];
    }
    const photoUrls: Record<string, string> = {};
    for (const item of screen.brief.inspiration.items) {
      if (item.kind !== "image" || !item.path) continue;
      const url = await signedInspirationUrl(supabase, item.path);
      if (url) photoUrls[item.id || item.path] = url;
    }
    const ownPhotoUrl = await signedInspirationUrl(supabase, screen.brief.ownPhoto?.path || screen.answers.ownPhoto?.path || "");
    const userPhotoUrl = await signedInspirationUrl(supabase, screen.brief.userPhoto?.shrunkPath || "");
    return (
      <>
        {shell}
        <BriefScreen
          workspaceId={current.id}
          workspaceName={current.name}
          spendUsd={current.spendUsd}
          capUsd={current.capUsd}
          updatedAt={screen.updatedAt}
          version={screen.version}
          brief={screen.brief}
          answers={screen.answers}
          handles={screen.handles}
          estimate={estimate}
          typicalPerVersionUsd={typicalPerVersionUsd}
          draftState={draftState}
          logoLibrary={logoLibrary}
          postInputId={screen.postInputId}
          referencePhotos={referencePhotos}
          photoCaptionUsd={estimate?.photoCaptionUsd ?? null}
          ownPhotoUrl={ownPhotoUrl}
          userPhotoUrl={userPhotoUrl}
          photoUrls={photoUrls}
        />
      </>
    );
  }

  if (screen.step === "saved") {
    return (
      <>
        {shell}
        <LoadError message={LOAD_MESSAGE} />
      </>
    );
  }

  return (
    <>
      {shell}
      <ShapeScreen
        workspaceId={current.id}
        updatedAt={screen.updatedAt}
        step={screen.step}
        version={screen.version}
        idea={screen.idea}
        handles={screen.handles}
        answers={screen.answers}
        ownPhotoUrl={await signedInspirationUrl(supabase, screen.answers.ownPhoto?.path || "")}
      />
    </>
  );
}

export const maxDuration = 60;

export default function ShapePage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading the post…</p>}>
      <ShapeGate />
    </Suspense>
  );
}
