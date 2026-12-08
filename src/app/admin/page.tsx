import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Board } from "@/app/board";
import { PictureTierSetting } from "@/components/picture-tier-setting";
import { RemovedMemberSpend } from "@/components/removed-member-spend";
import { pictureTierAvailable, readPictureTier } from "@/lib/picture-tier";
import { startFreshPostAction } from "@/app/new-post/actions";
import { signOut } from "@/app/sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { loadRemovedMemberSpend } from "@/lib/removed-member-spend";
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

function LoadError() {
  return (
    <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
      <p role="alert">
        We couldn&apos;t load your workspaces.{" "}
        <Link href="/admin" className="font-semibold text-oak">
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

async function AdminGate() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  if (!(await viewerIsAdmin(supabase))) return <NotAllowed />;

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) return <LoadError />;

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
        isAdmin
        current="admin"
      />
      <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-8 px-[max(1rem,3vw)] pt-8 pb-16">
        <div>
          <h1>Admin</h1>
          <p className="mt-2 text-muted">Only you see this.</p>
          <p className="mt-3">
            <Link href="/settings/test-edits" className="font-semibold text-oak">
              Test picture editing
            </Link>
          </p>
        </div>
        <PictureTierSetting tier={await readPictureTier(supabase)} available={await pictureTierAvailable(supabase)} />
        <RemovedMemberSpend rows={await loadRemovedMemberSpend(supabase, current.id)} />
        <Board rooms={loaded.workspaces} initialWorkspaceId={current.id} />
      </main>
    </>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading Admin…</p>}>
      <AdminGate />
    </Suspense>
  );
}
