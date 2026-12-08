import Link from "next/link";
import { FullLogo } from "@/components/acorn-logo";
import { checkYourEmailMessage, signInCopy, type SignInStatus } from "@/lib/sign-in";

type FormAction = string | ((formData: FormData) => void | Promise<void>);

const field =
  "w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink";

function CheckYourEmail({ email }: { email: string }) {
  const message = checkYourEmailMessage(email);
  const at = message.indexOf(email);
  return (
    <>
      {message.slice(0, at)}
      <strong>{email}</strong>
      {message.slice(at + email.length)}
    </>
  );
}

export function SignInCard({
  status,
  email,
  action,
}: {
  status: SignInStatus | null;
  email: string | null;
  action: FormAction;
}) {
  const sent = status === "sent";
  const problem = status === "invalid" || status === "failed" || status === "link";

  return (
    <div className="grid min-h-dvh place-items-center bg-panel px-4 py-8">
      <form action={action} className="w-full max-w-[420px] rounded-[14px] border border-line bg-bg p-8" noValidate>
        <div className="mb-5 flex justify-center">
          <FullLogo />
        </div>
        {sent ? (
          <>
            <h1 className="text-[28px]">Check your email</h1>
            <p className="mt-2.5 mb-5 text-muted" role="status">
              {email ? <CheckYourEmail email={email} /> : signInCopy.sent}
            </p>
            <Link href="/sign-in" className="inline-flex min-h-11 items-center font-semibold text-oak">
              Use a different email
            </Link>
          </>
        ) : (
          <>
            <h1 className="text-[28px]">Sign in</h1>
            <p className="mt-2.5 mb-5 text-muted">{"We'll email you a link. No password needed."}</p>
            <div className="mb-4">
              <label className="mb-1.5 block text-sm font-semibold" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="email"
                className={field}
              />
            </div>
            <button
              type="submit"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-[10px] bg-oak px-4 font-semibold text-on-oak"
            >
              Email me a sign-in link
            </button>
            {problem ? (
              <p role="alert" className="mt-3.5 text-sm text-danger">
                {signInCopy[status]}
              </p>
            ) : null}
            <p className="mt-3.5 text-sm text-muted">
              MadAcorns is invite-only. Ask Dave if you need access.
            </p>
          </>
        )}
      </form>
    </div>
  );
}
