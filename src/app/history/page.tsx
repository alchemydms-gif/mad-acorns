import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/app/sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { HistoryScreen } from "@/components/history-screen";
import { loadHistory } from "@/lib/history";
import { HISTORY_LOAD_MESSAGE } from "@/lib/history-view";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { listMyWorkspaces, viewerIsAdmin } from "@/lib/workspaces";

function LoadError({ message }: { message: string }) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
      <p role="alert">{message}</p>
      <Link href="/history" className="font-semibold text-oak">
        Try again
      </Link>
      <form action={signOut}>
        <button type="submit" className="inline-flex min-h-11 items-center font-semibold text-oak">
          Sign out
        </button>
      </form>
    </main>
  );
}

async function HistoryGate() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) return <LoadError message={HISTORY_LOAD_MESSAGE} />;

  const remembered = parseWorkspaceId((await cookies()).get(WORKSPACE_COOKIE)?.value);
  const decision = routeAfterSignIn(loaded.workspaces, remembered);
  if (decision.destination === "pick") redirect("/workspaces");
  if (decision.destination === "enter" && decision.setCookie) redirect("/workspaces/continue?next=/history");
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
    <AppShell
      workspace={current}
      workspaceCount={loaded.workspaces.length}
      isAdmin={await viewerIsAdmin(supabase)}
      current="history"
    />
  );

  let history;
  try {
    history = await loadHistory(supabase, current.id);
  } catch {
    return (
      <>
        {shell}
        <LoadError message={HISTORY_LOAD_MESSAGE} />
      </>
    );
  }

  if (history.error) {
    return (
      <>
        {shell}
        <LoadError message={history.error} />
      </>
    );
  }

  return (
    <>
      {shell}
      <HistoryScreen entries={history.entries} />
    </>
  );
}

export default function HistoryPage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading history…</p>}>
      <HistoryGate />
    </Suspense>
  );
}
