import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Board } from "@/app/board";
import { signOut } from "@/app/sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { listMyWorkspaces, viewerIsAdmin } from "@/lib/workspaces";

function SignOut() {
  return (
    <form action={signOut}>
      <button type="submit" className="inline-flex min-h-11 items-center font-semibold text-oak">
        Sign out
      </button>
    </form>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading…</p>}>
      <AdminGate />
    </Suspense>
  );
}

async function AdminGate() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  if (!(await viewerIsAdmin(supabase))) notFound();

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) {
    return (
      <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
        <p role="alert">
          We couldn&apos;t load your workspaces.{" "}
          <Link href="/admin" className="font-semibold text-oak">
            Try again
          </Link>
          .
        </p>
        <SignOut />
      </main>
    );
  }

  const remembered = parseWorkspaceId((await cookies()).get(WORKSPACE_COOKIE)?.value);
  const decision = routeAfterSignIn(loaded.workspaces, remembered);
  if (decision.destination === "pick") redirect("/workspaces");
  if (decision.destination === "enter" && decision.setCookie) {
    redirect("/workspaces/continue?next=/admin");
  }
  if (decision.destination === "empty") {
    return (
      <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
        <p>You&apos;re signed in, and you&apos;re not in a workspace yet.</p>
        <SignOut />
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
        isAdmin
        current="admin"
      />
      <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-[max(1rem,3vw)] pt-8 pb-16">
        <div className="grid max-w-3xl gap-2">
          <h1>Admin</h1>
          <p className="text-muted">Only you see this.</p>
        </div>
        <Board
          rooms={loaded.workspaces.map((workspace) => ({ id: workspace.id, name: workspace.name }))}
          initialWorkspaceId={current.id}
        />
      </main>
    </>
  );
}
