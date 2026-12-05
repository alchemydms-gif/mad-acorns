import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { signOut } from "@/app/sign-in/actions";
import { selectWorkspace } from "@/app/workspaces/actions";
import { WorkspacePicker } from "@/components/workspace-picker";
import { createClient } from "@/lib/supabase/server";
import { showWorkspacePicker } from "@/lib/workspace-choice";
import { listMyWorkspaces } from "@/lib/workspaces";

async function Picker() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const loaded = await listMyWorkspaces(supabase);
  if (!loaded.ok) {
    return (
      <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
        <p role="alert">
          We couldn&apos;t load your workspaces.{" "}
          <Link href="/workspaces" className="font-semibold text-oak">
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
  if (!showWorkspacePicker(loaded.workspaces.length)) redirect("/workspaces/continue");

  return (
    <WorkspacePicker workspaces={loaded.workspaces} action={selectWorkspace} signOut={signOut} />
  );
}

export default function WorkspacesPage() {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading your workspaces…</p>}>
      <Picker />
    </Suspense>
  );
}
