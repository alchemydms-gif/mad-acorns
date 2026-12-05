const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const signInCopy = {
  sent: "If that email is on the invite list, a sign-in link is on its way. It works once and expires in an hour.",
  invalid: "Enter an email address.",
  failed: "We couldn't send a sign-in link. Try again in a minute.",
  link: "That sign-in link didn't work. Request a new one.",
} as const;

/**
 * Shown for every accepted address. The wording does not say whether this
 * address is invited, and callers must not pick a different sentence when it is not.
 */
export function checkYourEmailMessage(email: string): string {
  return `If ${email} is on the invite list, a sign-in link is on its way. It works once and expires in an hour.`;
}

/**
 * Screen after the form is submitted. Invite membership is not an input:
 * a stranger and an invited person both land on "sent".
 * "failed" is only for a broken site address or an invite lookup that itself errored.
 */
export function visibleSignInStatus(input: {
  email: string | null;
  siteConfigured: boolean;
  lookupFailed: boolean;
}): SignInStatus {
  if (!input.email) return "invalid";
  if (!input.siteConfigured || input.lookupFailed) return "failed";
  return "sent";
}

/** Send a link only when the screen is the shared one and this address is invited. */
export function shouldSendMagicLink(input: { status: SignInStatus; invited: boolean }): boolean {
  return input.status === "sent" && input.invited;
}

/** Floor so a fast "not invited" reply is not obviously quicker than sending mail. */
export const signInResponseFloorMs = 800;

export function signInDelayMs(startedAt: number, now: number, floor = signInResponseFloorMs): number {
  return Math.max(0, floor - (now - startedAt));
}

export type SignInStatus = keyof typeof signInCopy;

/** Fallback when no site URL is set and the browser host is not a local dev host. */
export const localSiteOrigin = "http://127.0.0.1:3000";

export function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (!emailPattern.test(email) || email.length > 320) return null;
  return email;
}

export function originFromHost(host: string | null): string | null {
  if (host === "127.0.0.1:3000" || host === "localhost:3000") return `http://${host}`;
  return null;
}

function loopbackHostname(hostname: string): boolean {
  // Node reports the IPv6 loopback hostname with brackets.
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

function parseSiteUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== "/") return null;
  const httpOnLoopback = url.protocol === "http:" && loopbackHostname(url.hostname);
  if (url.protocol !== "https:" && !httpOnLoopback) return null;
  return url.origin;
}

/**
 * Public origin for magic-link return addresses.
 * https is required, except http on localhost, 127.0.0.1, or ::1.
 * An empty value uses the local origin outside production. Production requires a public https origin.
 */
export function resolveSiteUrl(
  configured: string | null | undefined,
  nodeEnv: string | undefined,
): string | null {
  const raw = configured?.trim() ?? "";
  if (!raw) return nodeEnv === "production" ? null : localSiteOrigin;
  const origin = parseSiteUrl(raw);
  if (!origin) return null;
  if (
    nodeEnv === "production" &&
    (!origin.startsWith("https://") || loopbackHostname(new URL(origin).hostname))
  ) {
    return null;
  }
  return origin;
}

export function callbackUrl(
  configured: string | null | undefined,
  nodeEnv: string | undefined,
  host?: string | null,
): string | null {
  // Outside production, an empty setting stays on the local host the browser
  // opened. A hop between localhost and 127.0.0.1 drops the session cookie.
  if (!configured?.trim() && nodeEnv !== "production") {
    const fromHost = originFromHost(host ?? null);
    if (fromHost) return `${fromHost}/auth/callback`;
    return `${localSiteOrigin}/auth/callback`;
  }
  const origin = resolveSiteUrl(configured, nodeEnv);
  return origin ? `${origin}/auth/callback` : null;
}

export function redirectOrigin(input: {
  host: string | null;
  requestOrigin: string;
  configured: string | null | undefined;
  nodeEnv: string | undefined;
}): string {
  return (
    originFromHost(input.host) ??
    resolveSiteUrl(input.configured, input.nodeEnv) ??
    input.requestOrigin
  );
}

export function magicLinkOptions(emailRedirectTo: string) {
  return { shouldCreateUser: false as const, emailRedirectTo };
}

export function isSignInStatus(value: string | undefined): value is SignInStatus {
  return value !== undefined && value in signInCopy;
}
