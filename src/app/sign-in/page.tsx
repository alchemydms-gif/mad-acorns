import { Suspense } from "react";
import { SignInCard } from "@/components/sign-in-card";
import { isSignInStatus, normalizeEmail } from "@/lib/sign-in";
import { requestMagicLink } from "./actions";

async function SignInForm({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; email?: string }>;
}) {
  const params = await searchParams;
  const status = isSignInStatus(params.status) ? params.status : null;
  const email = status === "sent" ? normalizeEmail(params.email ?? "") : null;
  return <SignInCard status={status} email={email} action={requestMagicLink} />;
}

export default function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; email?: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-muted">Loading sign-in…</p>}>
      <SignInForm searchParams={searchParams} />
    </Suspense>
  );
}
