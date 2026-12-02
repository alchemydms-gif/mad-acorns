import { Suspense } from "react";
import { isSignInStatus, signInCopy } from "@/lib/sign-in";
import { requestMagicLink } from "./actions";

async function SignInForm({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const message = isSignInStatus(status) ? signInCopy[status] : null;
  const problem = status !== undefined && status !== "sent";

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-8 px-6 py-16">
      <header className="flex flex-col gap-2">
        <p className="text-sm font-medium uppercase tracking-wide text-zinc-500">Mad Acorns</p>
        <h1 className="text-3xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Use the email you were invited with. We will email you a link. There is no password, and
          there is no public sign-up.
        </p>
      </header>
      <form action={requestMagicLink} className="flex flex-col gap-4">
        <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="email">
          Email
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className="rounded-xl border border-zinc-300 bg-transparent px-3 py-2 font-normal dark:border-zinc-700"
          />
        </label>
        <button
          type="submit"
          className="self-start rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
        >
          Email me a sign-in link
        </button>
      </form>
      {message ? (
        <p role="status" className={problem ? "text-sm text-red-700 dark:text-red-400" : "text-sm"}>
          {message}
        </p>
      ) : null}
    </main>
  );
}

export default function SignInPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm text-zinc-500">Loading sign-in…</p>}>
      <SignInForm searchParams={searchParams} />
    </Suspense>
  );
}
