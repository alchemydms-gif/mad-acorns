import Link from "next/link";
import { startFreshPostAction } from "@/app/new-post/actions";
import { signOut } from "@/app/sign-in/actions";
import { HeaderLogo } from "@/components/acorn-logo";
import {
  headerSpendLabel,
  spendMeterPercent,
  workspaceInitials,
  type WorkspaceCard,
} from "@/lib/workspace-choice";

const navItem =
  "inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 py-2.5 font-medium disabled:cursor-default disabled:opacity-100";

export function AppShell({
  workspace,
  workspaceCount,
  isAdmin,
  current = "home",
}: {
  workspace: WorkspaceCard;
  workspaceCount: number;
  isAdmin: boolean;
  current?: "home" | "history" | "handles" | "how-to" | "admin" | "test-edits";
}) {
  const meter = spendMeterPercent(workspace.spendUsd, workspace.capUsd);
  const switcher = (
    <>
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-lg bg-oak text-[13px] font-semibold text-on-oak"
      >
        {workspaceInitials(workspace.name)}
      </span>
      <span className="max-w-[12rem] truncate">{workspace.name}</span>
      {workspaceCount > 1 ? (
        <span className="text-muted" aria-hidden="true">
          ▾
        </span>
      ) : null}
    </>
  );
  const switcherClass =
    "inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-line bg-bg px-2.5 py-1.5 text-ink";

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-[max(1rem,3vw)] py-3">
      <Link href="/" className="inline-flex shrink-0 rounded-md text-ink no-underline">
        <HeaderLogo />
      </Link>
      {workspaceCount > 1 ? (
        <Link
          href="/workspaces"
          className={switcherClass}
          aria-label={`Switch workspace, current ${workspace.name}`}
        >
          {switcher}
        </Link>
      ) : (
        <div className={switcherClass}>{switcher}</div>
      )}
      <nav aria-label="Main" className="flex min-w-0 flex-1 gap-1 overflow-x-auto max-sm:order-3 max-sm:basis-full">
        <form action={startFreshPostAction}>
          <input type="hidden" name="workspaceId" value={workspace.id} />
          <button
            type="submit"
            aria-current={current === "home" ? "page" : undefined}
            className={`${navItem} ${current === "home" ? "bg-panel text-ink" : "text-muted"}`}
          >
            New post
          </button>
        </form>
        <Link
          href="/history"
          aria-current={current === "history" ? "page" : undefined}
          className={`${navItem} no-underline ${current === "history" ? "bg-panel text-ink" : "text-muted"}`}
        >
          History
        </Link>
        <Link
          href="/handles"
          aria-current={current === "handles" ? "page" : undefined}
          className={`${navItem} no-underline ${current === "handles" ? "bg-panel text-ink" : "text-muted"}`}
        >
          Handles
        </Link>
        <Link
          href="/how-to"
          aria-current={current === "how-to" ? "page" : undefined}
          className={`${navItem} no-underline ${current === "how-to" ? "bg-panel text-ink" : "text-muted"}`}
        >
          How-to
        </Link>
        <button type="button" disabled title="Coming in a later update" className={`${navItem} text-muted`}>
          Settings
        </button>
        {isAdmin ? (
          <Link
            href="/settings/test-edits"
            aria-current={current === "test-edits" ? "page" : undefined}
            className={`${navItem} no-underline ${current === "test-edits" ? "bg-panel text-ink" : "text-muted"}`}
          >
            Test edits
          </Link>
        ) : null}
        {isAdmin ? (
          <Link
            href="/admin"
            aria-current={current === "admin" ? "page" : undefined}
            className={`${navItem} no-underline ${current === "admin" ? "bg-panel text-ink" : "text-muted"}`}
          >
            Admin{" "}
            <span className="ml-1.5 rounded-full bg-acorn-bg px-2 py-0.5 text-xs font-semibold text-acorn">
              Dave only
            </span>
          </Link>
        ) : null}
      </nav>
      <div className="flex items-center gap-2 text-sm whitespace-nowrap text-muted" title="Spent this month">
        <span className="block h-2 w-[90px] overflow-hidden rounded-full bg-line max-sm:hidden" aria-hidden="true">
          <span className="block h-full rounded-full bg-oak" style={{ width: `${meter}%` }} />
        </span>
        <span>{headerSpendLabel(workspace.spendUsd, workspace.capUsd)}</span>
      </div>
      <form action={signOut}>
        <button type="submit" className="inline-flex min-h-11 items-center font-semibold text-oak">
          Sign out
        </button>
      </form>
    </header>
  );
}
