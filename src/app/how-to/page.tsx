import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/app/sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { HowToScreen } from "@/components/how-to-screen";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { listMyWorkspaces, viewerIsAdmin } from "@/lib/workspaces";

export const metadata = {
  title: "How-to · MadAcorns",
  description: "A short guide to signing in, making a post, and sharing it.",
};

function LoadError() {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
      <p role="alert">
        We couldn&apos;t load your workspaces.{" "}
        <Link href="/how-to" className="font-semibold text-oak">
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

async function HowToGate() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) return <LoadError />;

  const remembered = parseWorkspaceId((await cookies()).get(WORKSPACE_COOKIE)?.value);
  const decision = routeAfterSignIn(loaded.workspaces, remembered);
  if (decision.destination === "pick") redirect("/workspaces");
  if (decision.destination === "enter" && decision.setCookie) redirect("/workspaces/continue?next=/how-to");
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

  return (
    <>
      <AppShell
        workspace={current}
        workspaceCount={loaded.workspaces.length}
        isAdmin={await viewerIsAdmin(supabase)}
        current="how-to"
      />
      <HowToScreen />
    </>
  );
}

export default function HowToPage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading the how-to…</p>}>
      <HowToGate />
    </Suspense>
  );
}
