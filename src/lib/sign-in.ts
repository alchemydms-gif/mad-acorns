const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const signInCopy = {
  refused: "That email isn't on the invite list. Ask the owner for an invite.",
  sent: "Check your email for a sign-in link. Open it in this browser.",
  invalid: "Enter the email address you were invited with.",
  failed: "We couldn't send a sign-in link. Try again in a minute.",
  link: "That sign-in link didn't work. Request a new one.",
} as const;

export type SignInStatus = keyof typeof signInCopy;

export function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (!emailPattern.test(email) || email.length > 320) return null;
  return email;
}

export function originFromHost(host: string | null): string | null {
  if (host === "127.0.0.1:3000" || host === "localhost:3000") return `http://${host}`;
  return null;
}

export function callbackUrl(host: string | null): string | null {
  const origin = originFromHost(host);
  return origin ? `${origin}/auth/callback` : null;
}

export function magicLinkOptions(emailRedirectTo: string) {
  return { shouldCreateUser: false as const, emailRedirectTo };
}

export function isSignInStatus(value: string | undefined): value is SignInStatus {
  return value !== undefined && value in signInCopy;
}
