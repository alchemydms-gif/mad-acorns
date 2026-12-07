import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signOut } from "@/app/sign-in/actions";
import { AppShell } from "@/components/app-shell";
import { HandlesScreen, type ScreenshotCard } from "@/components/handles-screen";
import type { LogoPreview } from "@/components/logos-panel";
import { listHandleScreenshots, signedUrlForHandleScreenshot } from "@/lib/handle-screenshots";
import { listHandles, type Handle } from "@/lib/handles";
import { listWorkspaceLogos, signedUrlForLogo, type LogoFile } from "@/lib/logos";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId, routeAfterSignIn, WORKSPACE_COOKIE } from "@/lib/workspace-choice";
import { listMyWorkspaces, viewerIsAdmin } from "@/lib/workspaces";

async function screenshotsFor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  workspaceId: string,
  handleId: string,
): Promise<{ shots: ScreenshotCard[]; error: string }> {
  try {
    const rows = await listHandleScreenshots(supabase, workspaceId, handleId);
    const shots: ScreenshotCard[] = [];
    let error = "";
    for (const row of rows) {
      if (row.workspaceId !== workspaceId || row.handleId !== handleId) continue;
      try {
        shots.push({ id: row.id, url: await signedUrlForHandleScreenshot(supabase, row) });
      } catch {
        error = "Couldn't show a screenshot. Try again.";
      }
    }
    return { shots, error };
  } catch {
    return { shots: [], error: "Couldn't load screenshots. Try again." };
  }
}

async function signLogo(supabase: Awaited<ReturnType<typeof createClient>>, file: LogoFile | null) {
  if (!file) return null;
  try {
    return await signedUrlForLogo(supabase, file.path);
  } catch {
    return null;
  }
}

async function logosFor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  workspaceId: string,
  handles: readonly Handle[],
): Promise<{ logos: LogoPreview[]; error: string }> {
  try {
    const rows = await listWorkspaceLogos(supabase, workspaceId);
    const logos: LogoPreview[] = [];
    for (const row of rows) {
      if (row.workspaceId !== workspaceId) continue;
      logos.push({
        id: row.id,
        name: row.name,
        mainUrl: await signLogo(supabase, row.main),
        lightUrl: await signLogo(supabase, row.light),
        darkUrl: await signLogo(supabase, row.dark),
        usedBy: handles
          .filter((handle) => handle.defaultLogoId === row.id)
          .map((handle) => ({ id: handle.id, name: handle.name })),
      });
    }
    return { logos, error: "" };
  } catch {
    return { logos: [], error: "Couldn't load logos. Try again." };
  }
}

async function HandlesGate({
  searchParams,
}: {
  searchParams: Promise<{ handle?: string; notice?: string }>;
}) {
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
          <Link href="/handles" className="font-semibold text-oak">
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

  const remembered = parseWorkspaceId((await cookies()).get(WORKSPACE_COOKIE)?.value);
  const decision = routeAfterSignIn(loaded.workspaces, remembered);
  if (decision.destination === "pick") redirect("/workspaces");
  if (decision.destination === "enter" && decision.setCookie) {
    redirect("/workspaces/continue?next=/handles");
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

  const shell = (
    <AppShell
      workspace={current}
      workspaceCount={loaded.workspaces.length}
      isAdmin={await viewerIsAdmin(supabase)}
      current="handles"
    />
  );

  let handles: Handle[] = [];
  try {
    handles = await listHandles(supabase, current.id);
  } catch {
    return (
      <>
        {shell}
        <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
          <p role="alert">
            We couldn&apos;t load handles.{" "}
            <Link href="/handles" className="font-semibold text-oak">
              Try again
            </Link>
            .
          </p>
        </main>
      </>
    );
  }

  const params = await searchParams;
  const requested = parseWorkspaceId(params.handle);
  const selected = handles.find((handle) => handle.id === requested) ?? handles[0] ?? null;
  const pictures = selected
    ? await screenshotsFor(supabase, current.id, selected.id)
    : { shots: [], error: "" };
  const library = await logosFor(supabase, current.id, handles);

  return (
    <>
      {shell}
      <HandlesScreen
        workspaceName={current.name}
        workspaceId={current.id}
        handles={handles}
        selectedId={selected?.id ?? null}
        screenshots={pictures.shots}
        screenshotError={pictures.error}
        removeFailed={params.notice === "remove"}
        logos={library.logos}
        logoError={library.error}
      />
    </>
  );
}

export default function HandlesPage({
  searchParams,
}: {
  searchParams: Promise<{ handle?: string; notice?: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading handles…</p>}>
      <HandlesGate searchParams={searchParams} />
    </Suspense>
  );
}
