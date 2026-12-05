import {
  cardSpendLabel,
  spendMeterPercent,
  workspaceInitials,
  type WorkspaceCard,
} from "@/lib/workspace-choice";

type FormAction = string | ((formData: FormData) => void | Promise<void>);

export function WorkspacePicker({
  workspaces,
  action,
  signOut,
}: {
  workspaces: readonly WorkspaceCard[];
  action: FormAction;
  signOut?: FormAction;
}) {
  return (
    <main className="mx-auto w-full max-w-[1180px] px-[max(1rem,3vw)] pt-8 pb-16">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1>Which workspace?</h1>
          <p className="mt-2 text-muted">
            Each workspace has its own handles, posts and AI budget.
          </p>
        </div>
        {signOut ? (
          <form action={signOut}>
            <button type="submit" className="inline-flex min-h-11 items-center font-semibold text-oak">
              Sign out
            </button>
          </form>
        ) : null}
      </div>
      <div className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
        {workspaces.map((workspace) => (
          <form key={workspace.id} action={action}>
            <input type="hidden" name="workspaceId" value={workspace.id} />
            <button
              type="submit"
              aria-label={`Choose ${workspace.name}`}
              className="grid min-h-[150px] w-full gap-3 rounded-[14px] border border-line bg-bg p-5 text-left hover:border-oak"
            >
              <span className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-11 shrink-0 place-items-center rounded-lg bg-oak text-base font-semibold text-on-oak"
                >
                  {workspaceInitials(workspace.name)}
                </span>
                <span className="font-display text-xl font-semibold">{workspace.name}</span>
              </span>
              <span className="text-sm">{cardSpendLabel(workspace.spendUsd, workspace.capUsd)}</span>
              <span className="block h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
                <span
                  className="block h-full rounded-full bg-oak"
                  style={{ width: `${spendMeterPercent(workspace.spendUsd, workspace.capUsd)}%` }}
                />
              </span>
            </button>
          </form>
        ))}
      </div>
    </main>
  );
}
