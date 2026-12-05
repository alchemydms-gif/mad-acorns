import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/app/sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { DraftScreen } from "@/components/draft-screen";
import { draftLoadMessage, loadDraftView } from "@/lib/post-drafts";
import { NO_DRAFT_MESSAGE } from "@/lib/post-view";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { listMyWorkspaces, viewerIsAdmin } from "@/lib/workspaces";

export const maxDuration = 60;

function LoadError({ message }: { message: string }) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
      <p role="alert">{message}</p>
      <Link href="/shape" className="font-semibold text-oak">
        Back to the brief
      </Link>
      <form action={signOut}>
        <button type="submit" className="inline-flex min-h-11 items-center font-semibold text-oak">
          Sign out
        </button>
      </form>
    </main>
  );
}

async function DraftGate() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) return <LoadError message="We couldn't load the draft." />;

  const remembered = parseWorkspaceId((await cookies()).get(WORKSPACE_COOKIE)?.value);
  const decision = routeAfterSignIn(loaded.workspaces, remembered);
  if (decision.destination === "pick") redirect("/workspaces");
  if (decision.destination === "enter" && decision.setCookie) redirect("/workspaces/continue?next=/draft");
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

  let view;
  try {
    view = await loadDraftView(supabase, current.id);
  } catch (error) {
    return (
      <>
        {shell}
        <LoadError message={draftLoadMessage(error)} />
      </>
    );
  }

  if (!view) {
    return (
      <>
        {shell}
        <main className="mx-auto w-full max-w-[720px] px-[max(1rem,3vw)] pt-8 pb-16">
          <h1>Review the draft</h1>
          <p className="mt-2 text-muted">{NO_DRAFT_MESSAGE}</p>
          <Link href="/shape" className="mt-4 inline-flex font-semibold text-oak">
            Back to the brief
          </Link>
        </main>
      </>
    );
  }

  return (
    <>
      {shell}
      <DraftScreen workspaceId={current.id} view={view} />
    </>
  );
}

export default function DraftPage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading the draft…</p>}>
      <DraftGate />
    </Suspense>
  );
}
