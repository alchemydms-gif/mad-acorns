import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "./sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { NewPostScreen, type InspirationView } from "@/components/new-post-screen";
import { loadPostEstimate } from "@/lib/brief-shape";
import { listHandles } from "@/lib/handles";
import { loadNewPostScreen, openPostInput, signedUrlForPostPhoto, type PostInspiration } from "@/lib/post-inputs";
import { listReferencePhotoOptions } from "@/lib/user-photo-store";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { listMyWorkspaces, viewerIsAdmin } from "@/lib/workspaces";

function LoadError() {
  return (
    <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
      <p role="alert">
        We couldn&apos;t load your workspaces.{" "}
        <Link href="/" className="font-semibold text-oak">
          Try again
        </Link>
        .
      </p>
      <form action={signOut}>
        <button type="submit" className="inline-flex min-h-11 items-center font-semibold text-oak">
          Sign out
        </button>
      </form>
    </main>
  );
}

function viewsFor(items: PostInspiration[], urls: Map<string, string>): { views: InspirationView[]; photoError: string } {
  const views: InspirationView[] = [];
  let photoError = "";
  for (const item of items) {
    if (item.kind === "link") {
      views.push({ id: item.id, kind: "link", label: item.label, unreadable: item.readable === false });
      continue;
    }
    const url = urls.get(item.id);
    if (!url) {
      photoError = "Couldn't show a photo. Try again.";
      continue;
    }
    views.push({ id: item.id, kind: "image", label: item.fileName, url });
  }
  return { views, photoError };
}

function WritingError() {
  return (
    <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
      <p role="alert">
        We couldn&apos;t load what you&apos;re writing.{" "}
        <Link href="/" className="font-semibold text-oak">
          Try again
        </Link>
        .
      </p>
    </main>
  );
}

async function HomeScreen({ loadFailed, writingFailed }: { loadFailed: boolean; writingFailed: boolean }) {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  if (loadFailed) return <LoadError />;

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) return <LoadError />;

  const remembered = parseWorkspaceId((await cookies()).get(WORKSPACE_COOKIE)?.value);
  const decision = routeAfterSignIn(loaded.workspaces, remembered);
  if (decision.destination === "pick") redirect("/workspaces");
  if (decision.destination === "enter" && decision.setCookie) redirect("/workspaces/continue");

  if (decision.destination === "empty") {
    return (
      <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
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
    <AppShell
      workspace={current}
      workspaceCount={loaded.workspaces.length}
      isAdmin={await viewerIsAdmin(supabase)}
      current="home"
    />
  );

  if (writingFailed) {
    return (
      <>
        {shell}
        <WritingError />
      </>
    );
  }

  let note = "";
  let views: InspirationView[] = [];
  let photoError = "";
  let continueDraft = false;
  let postInputId = "";
  let photoHandles: { id: string; name: string; platform: string }[] = [];
  let referencePhotos: { id: string; fileName: string }[] = [];
  let photoCaptionUsd: number | null = null;
  try {
    const draft = await loadNewPostScreen(supabase, current.id);
    const urls = new Map<string, string>();
    for (const item of draft.items) {
      if (item.kind !== "image") continue;
      try {
        urls.set(item.id, await signedUrlForPostPhoto(supabase, item));
      } catch {
        photoError = "Couldn't show a photo. Try again.";
      }
    }
    const mapped = viewsFor(draft.items, urls);
    note = draft.note;
    views = mapped.views;
    photoError = photoError || mapped.photoError;
    continueDraft = draft.continueDraft;
    try {
      postInputId = (await openPostInput(supabase, current.id))?.id ?? "";
    } catch {
      postInputId = "";
    }
    try {
      photoHandles = (await listHandles(supabase, current.id)).map((handle) => ({
        id: handle.id,
        name: handle.name,
        platform: handle.platform,
      }));
    } catch {
      photoHandles = [];
    }
    try {
      referencePhotos = await listReferencePhotoOptions(supabase, current.id);
    } catch {
      referencePhotos = [];
    }
    try {
      photoCaptionUsd = (await loadPostEstimate(supabase, 1, 1))?.photoCaptionUsd ?? null;
    } catch {
      photoCaptionUsd = null;
    }
  } catch {
    return (
      <>
        {shell}
        <WritingError />
      </>
    );
  }

  return (
    <>
      {shell}
      <NewPostScreen
        workspaceId={current.id}
        note={note}
        items={views}
        photoError={photoError}
        continueDraft={continueDraft}
        postInputId={postInputId}
        handles={photoHandles}
        referencePhotos={referencePhotos}
        photoCaptionUsd={photoCaptionUsd}
      />
    </>
  );
}

export default function Home({ searchParams }: { searchParams: Promise<{ load?: string }> }) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading your workspace…</p>}>
      <HomeGate searchParams={searchParams} />
    </Suspense>
  );
}

async function HomeGate({ searchParams }: { searchParams: Promise<{ load?: string }> }) {
  const { load } = await searchParams;
  return <HomeScreen loadFailed={load === "failed"} writingFailed={load === "writing"} />;
}
