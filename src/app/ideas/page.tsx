import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/app/sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { IdeasScreen } from "@/components/ideas-screen";
import { IdeaFlowError, loadIdeaScreen } from "@/lib/ideas";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { listMyWorkspaces, viewerIsAdmin } from "@/lib/workspaces";

function LoadError() {
  return (
    <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
      <p role="alert">
        We couldn&apos;t load your ideas.{" "}
        <Link href="/ideas" className="font-semibold text-oak">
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

async function IdeasGate() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) return <LoadError />;

  const remembered = parseWorkspaceId((await cookies()).get(WORKSPACE_COOKIE)?.value);
  const decision = routeAfterSignIn(loaded.workspaces, remembered);
  if (decision.destination === "pick") redirect("/workspaces");
  if (decision.destination === "enter" && decision.setCookie) redirect("/workspaces/continue?next=/ideas");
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
    <AppShell workspace={current} workspaceCount={loaded.workspaces.length} isAdmin={await viewerIsAdmin(supabase)} current="home" />
  );

  let screen;
  try {
    screen = await loadIdeaScreen(supabase, current.id);
  } catch (error) {
    const message = error instanceof IdeaFlowError ? error.message : "We couldn't load your ideas.";
    return (
      <>
        {shell}
        <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
          <p role="alert">{message}</p>
        </main>
      </>
    );
  }

  if (!screen || screen.ideas.length === 0) {
    return (
      <>
        {shell}
        <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
          <h1>Pick an idea</h1>
          <p className="mt-2 text-muted">Ask for ideas from the note, photos, or links you saved.</p>
          <Link href="/" className="mt-4 inline-flex font-semibold text-oak">
            Back to what&apos;s on your mind
          </Link>
        </main>
      </>
    );
  }

  return (
    <>
      {shell}
      <IdeasScreen
        workspaceId={current.id}
        mode={screen.mode}
        imageCount={screen.imageCount}
        linkCount={screen.linkCount}
        notices={screen.notices}
        savedCount={screen.savedCount}
        ideas={screen.ideas}
      />
    </>
  );
}

export default function IdeasPage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading ideas…</p>}>
      <IdeasGate />
    </Suspense>
  );
}
