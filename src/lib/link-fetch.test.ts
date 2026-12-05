import { expect, test } from "vitest";
import {
  FETCH_MAX_BYTES,
  FETCH_TIMEOUT_MS,
  htmlToText,
  isPrivateAddress,
  isSocialLink,
  pageFailureMessage,
  readPage,
  socialSkipMessage,
} from "./link-fetch";

const article = "<html><head><script>secret()</script><style>.x{}</style></head><body><h1>Guide</h1><p>Roast the peppers.</p></body></html>";

test("private and internal addresses are refused before any request", async () => {
  let called = 0;
  const fetchImpl = (async () => {
    called += 1;
    return new Response("no");
  }) as typeof fetch;
  for (const url of [
    "http://127.0.0.1/admin",
    "http://10.0.0.8/",
    "http://192.168.1.4/",
    "http://169.254.169.254/latest",
    "http://[::1]/",
    "http://2130706433/",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://localhost/secret",
  ]) {
    const result = await readPage(url, { fetchImpl });
    expect(result).toEqual({ ok: false, failure: "private" });
  }
  expect(called).toBe(0);
  expect(isPrivateAddress("8.8.8.8")).toBe(false);
  expect(isPrivateAddress("::ffff:127.0.0.1")).toBe(true);
});

test("a redirect to a private address is not followed", async () => {
  const urls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/secret" } });
  }) as typeof fetch;
  const result = await readPage("https://example.com/start", {
    fetchImpl,
    lookupImpl: async () => [{ address: "8.8.8.8" }],
  });
  expect(result).toEqual({ ok: false, failure: "private" });
  expect(urls).toEqual(["https://example.com/start"]);
});

test("an article is read with a timeout, a size cap, and no cookies", async () => {
  const seen: RequestInit[] = [];
  const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(init ?? {});
    return new Response(article, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  }) as typeof fetch;
  const result = await readPage("https://example.com/hot-sauce", {
    fetchImpl,
    lookupImpl: async () => [{ address: "8.8.8.8" }],
  });
  expect(result).toEqual({ ok: true, excerpt: "Guide Roast the peppers." });
  expect(htmlToText(article)).not.toContain("secret");
  expect(seen[0]?.method).toBe("GET");
  expect(seen[0]?.redirect).toBe("manual");
  expect(JSON.stringify(seen[0]?.headers)).not.toMatch(/cookie|authorization/i);
  expect(FETCH_TIMEOUT_MS).toBeLessThanOrEqual(8_000);
  expect(FETCH_MAX_BYTES).toBeLessThanOrEqual(1_000_000);
});

test("a public redirect is followed, and too many hops stop", async () => {
  let hops = 0;
  const fetchImpl = (async () => {
    hops += 1;
    if (hops === 1) return new Response(null, { status: 302, headers: { location: "https://cdn.example/page" } });
    return new Response("<p>Ready</p>", { status: 200, headers: { "content-type": "text/html" } });
  }) as typeof fetch;
  const result = await readPage("https://example.com/go", {
    fetchImpl,
    lookupImpl: async () => [{ address: "1.1.1.1" }],
  });
  expect(result).toEqual({ ok: true, excerpt: "Ready" });

  const loop = (async () => new Response(null, { status: 302, headers: { location: "https://example.com/again" } })) as typeof fetch;
  const stopped = await readPage("https://example.com/loop", {
    fetchImpl: loop,
    lookupImpl: async () => [{ address: "1.1.1.1" }],
  });
  expect(stopped).toEqual({ ok: false, failure: "unavailable" });
});

test("oversized pages, non-articles, and timeouts are said plainly", async () => {
  const huge = (async () => new Response("x".repeat(FETCH_MAX_BYTES + 1), { status: 200, headers: { "content-type": "text/plain" } })) as typeof fetch;
  expect(
    await readPage("https://example.com/big", { fetchImpl: huge, lookupImpl: async () => [{ address: "1.1.1.1" }] }),
  ).toEqual({ ok: false, failure: "too-large" });

  const pdf = (async () => new Response("not text", { status: 200, headers: { "content-type": "application/pdf" } })) as typeof fetch;
  expect(
    await readPage("https://example.com/file.pdf", { fetchImpl: pdf, lookupImpl: async () => [{ address: "1.1.1.1" }] }),
  ).toEqual({ ok: false, failure: "not-article" });

  const slow = (async () => {
    throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
  }) as typeof fetch;
  expect(
    await readPage("https://example.com/slow", { fetchImpl: slow, lookupImpl: async () => [{ address: "1.1.1.1" }] }),
  ).toEqual({ ok: false, failure: "timeout" });

  expect(pageFailureMessage("seriouseats.com/hot", "timeout")).toContain("seriouseats.com/hot");
  expect(pageFailureMessage("seriouseats.com/hot", "timeout")).toContain("still saved");
  expect(isSocialLink("https://www.instagram.com/p/abc")).toBe(true);
  expect(isSocialLink("https://seriouseats.com/hot")).toBe(false);
  expect(socialSkipMessage("www.instagram.com/p/abc")).toContain("screenshot");
});
