import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => (name === "host" ? "localhost:3000" : null),
  }),
  cookies: async () => ({
    getAll: () => [],
    set: () => undefined,
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

import { createClient } from "@/lib/supabase/server";
import { signInResponseFloorMs } from "@/lib/sign-in";
import { requestMagicLink } from "./actions";

const signInWithOtp = vi.fn();
const signUp = vi.fn();
const signInWithPassword = vi.fn();
const createUser = vi.fn();
const inviteUserByEmail = vi.fn();
const rpc = vi.fn();

type OtpCall = {
  email: string;
  options: { shouldCreateUser: boolean; emailRedirectTo: string };
};

function form(email: string) {
  const data = new FormData();
  data.set("email", email);
  return data;
}

function authClient() {
  return {
    auth: {
      signInWithOtp,
      signUp,
      signInWithPassword,
      admin: { createUser, inviteUserByEmail },
    },
    rpc,
  } as unknown as Awaited<ReturnType<typeof createClient>>;
}

async function submit(email: string) {
  const pending = requestMagicLink(form(email)).then(
    () => "no-redirect",
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );
  await vi.advanceTimersByTimeAsync(signInResponseFloorMs);
  const message = await pending;
  const found = /^REDIRECT (\S+)$/.exec(message);
  if (!found) throw new Error(message);
  return found[1];
}

beforeEach(() => {
  signInWithOtp.mockReset();
  signUp.mockReset();
  signInWithPassword.mockReset();
  createUser.mockReset();
  inviteUserByEmail.mockReset();
  rpc.mockReset();
  vi.mocked(createClient).mockReset();
  vi.mocked(createClient).mockResolvedValue(authClient());
  vi.useFakeTimers();
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

test("an invited address and an unknown address get the same screen and no new user", async () => {
  signInWithOtp.mockImplementation(async (credentials: OtpCall) => {
    if (credentials.email === "sister@example.com") {
      return { data: { user: null, session: null }, error: null };
    }
    return {
      data: { user: null, session: null },
      error: { message: "Signups not allowed for otp", status: 422, code: "otp_disabled" },
    };
  });

  const invited = await submit("Sister@Example.com");
  const stranger = await submit("stranger@example.com");

  expect(invited.replace("sister%40example.com", "EMAIL")).toBe(
    stranger.replace("stranger%40example.com", "EMAIL"),
  );
  expect(invited).toBe("/sign-in?status=sent&email=sister%40example.com");
  expect(stranger).toBe("/sign-in?status=sent&email=stranger%40example.com");
  expect(invited).not.toMatch(/otp_disabled|isn't|not invited|Signups/i);
  expect(stranger).not.toMatch(/otp_disabled|isn't|not invited|Signups/i);

  expect(signInWithOtp).toHaveBeenCalledTimes(2);
  const calls = signInWithOtp.mock.calls as [OtpCall][];
  expect(calls.map((call) => call[0].email)).toEqual(["sister@example.com", "stranger@example.com"]);
  for (const [credentials] of calls) {
    expect(credentials.options).toEqual({
      shouldCreateUser: false,
      emailRedirectTo: "http://localhost:3000/auth/callback",
    });
  }
  expect(signUp).not.toHaveBeenCalled();
  expect(signInWithPassword).not.toHaveBeenCalled();
  expect(createUser).not.toHaveBeenCalled();
  expect(inviteUserByEmail).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

test("a thrown Auth error still uses the shared screen", async () => {
  signInWithOtp.mockRejectedValue(new Error("rate limit"));
  const url = await submit("sister@example.com");
  expect(url).toBe("/sign-in?status=sent&email=sister%40example.com");
  expect(url).not.toMatch(/rate limit/i);
  expect(signInWithOtp.mock.calls[0]?.[0].options.shouldCreateUser).toBe(false);
});

test("a fast rejection waits out the shared floor", async () => {
  signInWithOtp.mockResolvedValue({
    data: { user: null, session: null },
    error: { message: "Signups not allowed for otp" },
  });
  let settled = false;
  const pending = requestMagicLink(form("stranger@example.com")).then(
    () => {
      settled = true;
      return "no-redirect";
    },
    (error: unknown) => {
      settled = true;
      return error instanceof Error ? error.message : String(error);
    },
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(signInWithOtp).toHaveBeenCalledOnce();
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(signInResponseFloorMs - 1);
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await pending).toBe("REDIRECT /sign-in?status=sent&email=stranger%40example.com");
});

test("a broken site address does not ask Auth, for either email", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "  ");

  async function failedFor(email: string) {
    const pending = requestMagicLink(form(email)).then(
      () => "no-redirect",
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    await vi.advanceTimersByTimeAsync(signInResponseFloorMs);
    return pending;
  }

  expect(await failedFor("sister@example.com")).toBe("REDIRECT /sign-in?status=failed");
  expect(await failedFor("stranger@example.com")).toBe("REDIRECT /sign-in?status=failed");
  expect(signInWithOtp).not.toHaveBeenCalled();
  expect(createClient).not.toHaveBeenCalled();
});

test("a blank email does not ask Auth", async () => {
  const pending = requestMagicLink(form("   ")).then(
    () => "no-redirect",
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );
  await vi.advanceTimersByTimeAsync(signInResponseFloorMs);
  expect(await pending).toBe("REDIRECT /sign-in?status=invalid");
  expect(signInWithOtp).not.toHaveBeenCalled();
  expect(createClient).not.toHaveBeenCalled();
});
