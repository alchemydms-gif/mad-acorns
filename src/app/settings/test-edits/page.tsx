import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { startFreshPostAction } from "@/app/new-post/actions";
import { signOut } from "@/app/sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { TestEditsScreen } from "@/components/test-edits-screen";
import { loadEditQuotes, listTestEditSources } from "@/lib/test-edits";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { listMyWorkspaces, viewerIsAdmin } from "@/lib/workspaces";

function NotAllowed() {
  return (
    <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
      <h1>Not allowed</h1>
      <p>This page is only for the app admin.</p>
      <form action={startFreshPostAction}>
        <button type="submit" className="inline-flex min-h-11 items-center font-semibold text-oak">
          Back to New post
        </button>
      </form>
    </main>
  );
}

async function TestEditsGate() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  if (!(await viewerIsAdmin(supabase))) return <NotAllowed />;

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) {
    return (
      <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
        <p role="alert">
          We couldn&apos;t load your workspaces.{" "}
          <Link href="/settings/test-edits" className="font-semibold text-oak">
            Try again
          </Link>
          .
        </p>
      </main>
    );
  }

  const remembered = parseWorkspaceId((await cookies()).get(WORKSPACE_COOKIE)?.value);
  const decision = routeAfterSignIn(loaded.workspaces, remembered);
  if (decision.destination === "pick") redirect("/workspaces");
  if (decision.destination === "enter" && decision.setCookie) {
    redirect("/workspaces/continue?next=/settings/test-edits");
  }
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

  const prices = await loadEditQuotes(supabase);
  const sources = await listTestEditSources(supabase, current.id);

  return (
    <>
      <AppShell workspace={current} workspaceCount={loaded.workspaces.length} isAdmin current="test-edits" />
      <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-[max(1rem,3vw)] pt-8 pb-16">
        <div>
          <h1>Test picture editing</h1>
          <p className="mt-2 max-w-3xl text-muted">
            Upload one picture, or pick one from History, and write a short note. One button runs that edit once on
            each editor: FLUX and GPT Image. MAI is not an editor, so it is not on this page. A refusal stays on that
            model. Nothing is tried again on another model. The monthly cap is checked before every call. The results
            stay on this page. They are not posted, and they are not added to History.
          </p>
        </div>
        {prices.error ? (
          <p role="alert">{prices.error}</p>
        ) : (
          <TestEditsScreen workspaceId={current.id} sources={sources} quotes={prices.quotes} />
        )}
      </main>
    </>
  );
}

export default function TestEditsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading test picture editing…</p>}>
      <TestEditsGate />
    </Suspense>
  );
}
