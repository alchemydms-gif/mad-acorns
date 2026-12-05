import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Board } from "./board";
import { signOut } from "./sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { listMyWorkspaces, viewerIsAdmin } from "@/lib/workspaces";

async function HomeScreen({ loadFailed }: { loadFailed: boolean }) {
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

  return (
    <>
      <AppShell
        workspace={current}
        workspaceCount={loaded.workspaces.length}
        isAdmin={await viewerIsAdmin(supabase)}
        current="home"
      />
      <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
        <Board rooms={loaded.workspaces} initialWorkspaceId={current.id} />
      </main>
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

async function HomeGate({ searchParams }: { searchParams: Promise<{ load?: string }> }) {
  const { load } = await searchParams;
  return <HomeScreen loadFailed={load === "failed"} />;
}
