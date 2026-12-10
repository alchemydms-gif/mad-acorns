export const WORKSPACE_COOKIE = "mad_acorns_workspace";

const workspaceIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type WorkspaceCard = {
  id: string;
  name: string;
  spendUsd: number;
  capUsd: number;
};

export type AfterSignIn =
  | { destination: "empty" }
  | { destination: "pick" }
  | { destination: "enter"; workspaceId: string; setCookie: boolean };

export function parseWorkspaceId(value: string | null | undefined): string | null {
  if (!value) return null;
  const id = value.trim().toLowerCase();
  return workspaceIdPattern.test(id) ? id : null;
}

/**
 * Where to send someone who just arrived signed in.
 * One workspace skips the picker. Several workspaces skip it only when the
 * remembered id is one they still belong to.
 */
export function routeAfterSignIn(
  workspaces: readonly { id: string }[],
  rememberedId: string | null,
): AfterSignIn {
  if (workspaces.length === 0) return { destination: "empty" };
  if (workspaces.length === 1) {
    const workspaceId = workspaces[0].id;
    return {
      destination: "enter",
      workspaceId,
      setCookie: rememberedId !== workspaceId,
    };
  }
  const match = workspaces.find((workspace) => workspace.id === rememberedId);
  if (!match) return { destination: "pick" };
  return { destination: "enter", workspaceId: match.id, setCookie: false };
}

export function showWorkspacePicker(workspaceCount: number): boolean {
  return workspaceCount > 1;
}

/**
 * Where the cookie-setting hop sends someone.
 * A missing workspace cookie must not drop a Handles or Admin visit onto New post.
 * Anything other than those screens is ignored.
 */
const DRAFT_REOPEN = /^\/draft\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function continueDestination(decision: AfterSignIn, requested: string | null): string {
  if (decision.destination === "pick") return "/workspaces";
  const allowed =
    requested === "/handles" ||
    requested === "/admin" ||
    requested === "/ideas" ||
    requested === "/shape" ||
    requested === "/history" ||
    requested === "/how-to" ||
    requested === "/draft" ||
    (requested !== null && DRAFT_REOPEN.test(requested));
  if (decision.destination === "enter" && allowed && requested) return requested;
  return "/";
}

export function workspaceInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  if (words.length === 1) return words[0].slice(0, 1).toUpperCase();
  return (words[0].slice(0, 1) + words[1].slice(0, 1)).toUpperCase();
}

export function moneyAmount(value: unknown): number | null {
  const amount = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(amount) || amount < 0) return null;
  return amount;
}

export function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function headerSpendLabel(spendUsd: number, capUsd: number): string {
  return `${formatUsd(spendUsd)} of ${formatUsd(capUsd)}`;
}

export function cardSpendLabel(spendUsd: number, capUsd: number): string {
  return `${formatUsd(spendUsd)} of ${formatUsd(capUsd)} this month`;
}

export function spendMeterPercent(spendUsd: number, capUsd: number): number {
  if (!(capUsd > 0)) return 0;
  const pct = (spendUsd / capUsd) * 100;
  return Math.min(100, Math.max(0, pct));
}

export function workspaceCookieOptions(nodeEnv: string | undefined) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: nodeEnv === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 400,
  };
}
