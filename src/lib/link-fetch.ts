// Reads an article for idea generation. Social hosts are refused by the caller.
// Every hop is checked before it is followed. A private or internal address,
// including a redirect target, is not requested. Each hop has a timeout, and
// the body is capped.

import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { isUnreadableSocialHost } from "@/lib/post-inputs";

export const FETCH_TIMEOUT_MS = 8_000;
export const FETCH_MAX_BYTES = 1_000_000;
export const FETCH_MAX_REDIRECTS = 3;
export const PAGE_EXCERPT_MAX = 1_500;

export type PageFailure = "private" | "timeout" | "too-large" | "not-article" | "unavailable";

export type PageRead = { ok: true; excerpt: string } | { ok: false; failure: PageFailure };

export type LookupAddress = { address: string };

export type LinkFetchDeps = {
  fetchImpl?: typeof fetch;
  lookupImpl?: (hostname: string) => Promise<LookupAddress[]>;
  timeoutMs?: number;
};

const block = new BlockList();

function add(address: string, prefix: number, family: "ipv4" | "ipv6") {
  block.addSubnet(address, prefix, family);
}

add("0.0.0.0", 8, "ipv4");
add("10.0.0.0", 8, "ipv4");
add("100.64.0.0", 10, "ipv4");
add("127.0.0.0", 8, "ipv4");
add("169.254.0.0", 16, "ipv4");
add("172.16.0.0", 12, "ipv4");
add("192.0.0.0", 24, "ipv4");
add("192.0.2.0", 24, "ipv4");
add("192.168.0.0", 16, "ipv4");
add("198.18.0.0", 15, "ipv4");
add("198.51.100.0", 24, "ipv4");
add("203.0.113.0", 24, "ipv4");
add("224.0.0.0", 4, "ipv4");
add("240.0.0.0", 4, "ipv4");
block.addAddress("255.255.255.255", "ipv4");
block.addAddress("::", "ipv6");
block.addAddress("::1", "ipv6");
add("fc00::", 7, "ipv6");
add("fe80::", 10, "ipv6");
add("ff00::", 8, "ipv6");
add("2001:db8::", 32, "ipv6");

const BLOCKED_NAMES = new Set(["localhost", "metadata.google.internal", "metadata.goog"]);

export function pageFailureMessage(label: string, failure: PageFailure): string {
  if (failure === "private") return `${label} points at a private address, so it was not read.`;
  if (failure === "too-large") return `${label} is too large to read. The link is still saved.`;
  if (failure === "not-article") return `${label} isn't an article we can read. The link is still saved.`;
  if (failure === "timeout") return `Couldn't read ${label} in time. The link is still saved.`;
  return `Couldn't read ${label}. The link is still saved.`;
}

export function socialSkipMessage(label: string): string {
  return `Left unread: ${label}. Add a screenshot if you want that post included.`;
}

export function isSocialLink(url: string): boolean {
  try {
    return isUnreadableSocialHost(new URL(url).hostname);
  } catch {
    return true;
  }
}

function hostnameOf(url: URL): string {
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

function familyOf(address: string): { address: string; family: "ipv4" | "ipv6" } | null {
  if (isIP(address) === 4) return { address, family: "ipv4" };
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped?.[1] && isIP(mapped[1]) === 4) return { address: mapped[1], family: "ipv4" };
  if (isIP(address) === 6) return { address, family: "ipv6" };
  return null;
}

export function isPrivateAddress(address: string): boolean {
  const parsed = familyOf(address.trim().toLowerCase());
  if (!parsed) return true;
  return block.check(parsed.address, parsed.family);
}

function blockedName(hostname: string): boolean {
  if (BLOCKED_NAMES.has(hostname)) return true;
  if (hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    return true;
  }
  if (/^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) return true;
  return false;
}

async function assertPublic(url: URL, lookupImpl: LinkFetchDeps["lookupImpl"]): Promise<void> {
  const hostname = hostnameOf(url);
  if (!hostname || blockedName(hostname) || isSocialLink(url.toString())) {
    throw new Error("private");
  }
  if (isIP(hostname) !== 0 || familyOf(hostname)) {
    if (isPrivateAddress(hostname)) throw new Error("private");
    return;
  }
  const lookupHost = lookupImpl ?? defaultLookup;
  let records: LookupAddress[];
  try {
    records = await lookupHost(hostname);
  } catch {
    throw new Error("dns");
  }
  if (records.length === 0) throw new Error("dns");
  for (const record of records) {
    if (isPrivateAddress(record.address)) throw new Error("private");
  }
}

async function defaultLookup(hostname: string): Promise<LookupAddress[]> {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => ({ address: record.address }));
}

function redirectUrl(current: URL, location: string): URL | null {
  try {
    const next = new URL(location, current);
    if (next.protocol !== "http:" && next.protocol !== "https:") return null;
    if (next.username || next.password) return null;
    return next;
  } catch {
    return null;
  }
}

export function htmlToText(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function articleType(header: string | null): boolean {
  if (!header) return true;
  const type = header.split(";")[0]?.trim().toLowerCase() ?? "";
  return type === "text/html" || type === "application/xhtml+xml" || type === "text/plain" || type === "";
}

async function readBody(response: Response): Promise<{ text: string } | { failure: PageFailure }> {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (text.length > FETCH_MAX_BYTES) return { failure: "too-large" };
    return { text };
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    total += step.value.byteLength;
    if (total > FETCH_MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      return { failure: "too-large" };
    }
    chunks.push(step.value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(bytes) };
}

function failureOf(error: unknown): PageFailure {
  if (error instanceof Error && error.message === "private") return "private";
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "timeout";
  return "unavailable";
}

export async function readPage(rawUrl: string, deps: LinkFetchDeps = {}): Promise<PageRead> {
  let current: URL;
  try {
    current = new URL(rawUrl);
  } catch {
    return { ok: false, failure: "unavailable" };
  }
  if (current.protocol !== "http:" && current.protocol !== "https:") {
    return { ok: false, failure: "unavailable" };
  }
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? FETCH_TIMEOUT_MS;

  for (let hop = 0; hop <= FETCH_MAX_REDIRECTS; hop += 1) {
    try {
      await assertPublic(current, deps.lookupImpl);
    } catch (error) {
      return { ok: false, failure: error instanceof Error && error.message === "dns" ? "unavailable" : "private" };
    }

    let response: Response;
    try {
      response = await fetchImpl(current, {
        method: "GET",
        redirect: "manual",
        headers: { Accept: "text/html, text/plain;q=0.9", "User-Agent": "MadAcornsLinkReader/1.0" },
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
    } catch (error) {
      return { ok: false, failure: failureOf(error) };
    }

    if (response.status >= 300 && response.status < 400) {
      const next = redirectUrl(current, response.headers.get("location") ?? "");
      if (!next) return { ok: false, failure: "unavailable" };
      if (hop === FETCH_MAX_REDIRECTS) return { ok: false, failure: "unavailable" };
      current = next;
      continue;
    }

    if (!response.ok) return { ok: false, failure: "unavailable" };
    if (!articleType(response.headers.get("content-type"))) return { ok: false, failure: "not-article" };
    const body = await readBody(response);
    if ("failure" in body) return { ok: false, failure: body.failure };
    const excerpt = htmlToText(body.text).slice(0, PAGE_EXCERPT_MAX).trim();
    if (!excerpt) return { ok: false, failure: "unavailable" };
    return { ok: true, excerpt };
  }

  return { ok: false, failure: "unavailable" };
}
