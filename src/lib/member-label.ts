// A generation or workspace whose sign-in account was removed.
// The spend and the workspace stay. The screen says who is gone.

export const REMOVED_MEMBER = "Removed member";

export function memberLabel(userId: string | null): string {
  return userId ? "" : REMOVED_MEMBER;
}
