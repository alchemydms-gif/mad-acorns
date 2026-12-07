import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import {
  createHandle,
  deleteHandle,
  getHandle,
  HandleDataError,
  listHandles,
  parseAudience,
  parseDefaultTones,
  parseExamples,
  parseHandleName,
  parseKeptPostCount,
  parseLearnedSummary,
  parsePlatform,
  parseWordsToAvoid,
  updateHandle,
} from "./handles";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const handleId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const stored = {
  id: handleId,
  workspace_id: workspaceId,
  platform: "Instagram",
  name: "@dave.grows",
  learned_summary: "Short and jokey.",
  kept_post_count: 9,
  default_tones: ["Funny"],
  audience: "",
  words_to_avoid: ["#blessed"],
  examples: "Past post\nhttps://example.com/one",
  last_learned_at: null,
  learned_from: "",
  default_logo_id: null,
  logo_corner: "bottom-right",
  logo_size_percent: "12.00",
  logo_margin_percent: "3.00",
  created_at: "2026-12-05T00:00:00.000Z",
  updated_at: "2026-12-05T00:00:00.000Z",
};

const mapped = {
  id: handleId,
  workspaceId,
  platform: "Instagram",
  name: "@dave.grows",
  learnedSummary: "Short and jokey.",
  keptPostCount: 9,
  defaultTones: ["Funny"],
  audience: "",
  wordsToAvoid: ["#blessed"],
  examples: "Past post\nhttps://example.com/one",
  lastLearnedAt: null,
  learnedFrom: "",
  defaultLogoId: null,
  logoCorner: "bottom-right",
  logoSizePercent: 12,
  logoMarginPercent: 3,
  createdAt: "2026-12-05T00:00:00.000Z",
  updatedAt: "2026-12-05T00:00:00.000Z",
};

type QueryResult = { data: unknown; error: { message: string; code?: string } | null };

function fakeClient(result: QueryResult, trace: string[] = []): SupabaseClient {
  const builder = {
    select(value: string) {
      trace.push(`select:${value}`);
      return builder;
    },
    insert(value: unknown) {
      trace.push(`insert:${JSON.stringify(value)}`);
      return builder;
    },
    update(value: unknown) {
      trace.push(`update:${JSON.stringify(value)}`);
      return builder;
    },
    delete() {
      trace.push("delete");
      return builder;
    },
    eq(column: string, value: unknown) {
      trace.push(`eq:${column}=${String(value)}`);
      return builder;
    },
    order(column: string, options?: { ascending?: boolean }) {
      trace.push(`order:${column}:${options?.ascending === false ? "desc" : "asc"}`);
      return builder;
    },
    maybeSingle() {
      return Promise.resolve(result);
    },
    single() {
      return Promise.resolve(result);
    },
    then(onFulfilled: (value: QueryResult) => unknown, onRejected?: (reason: unknown) => unknown) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
  return {
    from(table: string) {
      trace.push(`from:${table}`);
      return builder;
    },
  } as unknown as SupabaseClient;
}

test("lists handles for one workspace, oldest first", async () => {
  const trace: string[] = [];
  const handles = await listHandles(fakeClient({ data: [stored], error: null }, trace), workspaceId);
  expect(handles).toEqual([mapped]);
  expect(trace[0]).toBe("from:handles");
  expect(trace).toContain(`eq:workspace_id=${workspaceId}`);
  expect(trace).toContain("order:created_at:asc");
  expect(trace).toContain("order:name:asc");
  expect(trace.join(" ")).toContain("default_logo_id");
  expect(trace.join(" ")).not.toMatch(/token|secret|password|color/i);
});

test("reads one handle and treats a hidden row as missing", async () => {
  const found = await getHandle(fakeClient({ data: stored, error: null }), handleId);
  expect(found?.name).toBe("@dave.grows");
  const missing = await getHandle(fakeClient({ data: null, error: null }), handleId);
  expect(missing).toBeNull();
});

test("creates a handle from a platform and a trimmed name", async () => {
  const trace: string[] = [];
  const created = await createHandle(fakeClient({ data: stored, error: null }, trace), {
    workspaceId: workspaceId.toUpperCase(),
    platform: " Instagram ",
    name: " @dave.grows ",
  });
  expect(created.platform).toBe("Instagram");
  expect(trace).toContain(
    `insert:${JSON.stringify({ workspace_id: workspaceId, platform: "Instagram", name: "@dave.grows" })}`,
  );
});

test("saves only the profile fields that changed", async () => {
  const trace: string[] = [];
  const saved = await updateHandle(fakeClient({ data: stored, error: null }, trace), handleId, {
    learnedSummary: " Short and jokey. ",
    defaultTones: ["Funny", "Matter-of-fact"],
    audience: " friends and gardeners ",
    wordsToAvoid: [" #blessed ", "mild"],
    examples: " one\ntwo ",
    keptPostCount: 4,
  });
  expect(saved.id).toBe(handleId);
  const update = trace.find((line) => line.startsWith("update:"));
  expect(update).toBe(
    `update:${JSON.stringify({
      learned_summary: "Short and jokey.",
      examples: "one\ntwo",
      audience: "friends and gardeners",
      default_tones: ["Funny", "Matter-of-fact"],
      words_to_avoid: ["#blessed", "mild"],
      kept_post_count: 4,
    })}`,
  );
  expect(update).not.toContain("workspace_id");
  expect(update).not.toContain("default_logo_id");
});

test("keeps the starting logo placement when a handle has never chosen one", async () => {
  const unset: Record<string, unknown> = { ...stored };
  delete unset.default_logo_id;
  delete unset.logo_corner;
  delete unset.logo_size_percent;
  delete unset.logo_margin_percent;
  const [handle] = await listHandles(fakeClient({ data: [unset], error: null }), workspaceId);
  expect(handle?.defaultLogoId).toBeNull();
  expect(handle?.logoCorner).toBe("bottom-right");
  expect(handle?.logoSizePercent).toBe(12);
  expect(handle?.logoMarginPercent).toBe(3);
});

test("saves a usual logo and its placement", async () => {
  const logoId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const trace: string[] = [];
  const saved = await updateHandle(fakeClient({ data: { ...stored, default_logo_id: logoId }, error: null }, trace), handleId, {
    defaultLogoId: logoId,
    logoCorner: "top-left",
    logoSizePercent: 18,
    logoMarginPercent: 5,
  });
  expect(saved.defaultLogoId).toBe(logoId);
  const update = trace.find((line) => line.startsWith("update:"));
  expect(update).toBe(
    `update:${JSON.stringify({
      default_logo_id: logoId,
      logo_corner: "top-left",
      logo_size_percent: 18,
      logo_margin_percent: 5,
    })}`,
  );
  await expect(updateHandle(fakeClient({ data: stored, error: null }), handleId, { logoCorner: "middle" })).rejects.toThrow(
    /corner/i,
  );
  await expect(updateHandle(fakeClient({ data: stored, error: null }), handleId, { logoSizePercent: 2 })).rejects.toThrow(
    /4 to 40/,
  );
  await expect(updateHandle(fakeClient({ data: stored, error: null }), handleId, { defaultLogoId: null })).resolves.toMatchObject({
    defaultLogoId: null,
  });
});

test("does not query when the id or the change is unusable", async () => {
  const trace: string[] = [];
  const client = fakeClient({ data: null, error: null }, trace);
  await expect(listHandles(client, "workspace")).rejects.toThrow(HandleDataError);
  await expect(updateHandle(client, handleId, {})).rejects.toThrow("Nothing to save.");
  await expect(createHandle(client, { workspaceId, platform: "MySpace", name: "@nope" })).rejects.toThrow(
    "Unknown platform.",
  );
  await expect(deleteHandle(client, "not-an-id")).rejects.toThrow("Unknown handle.");
  expect(trace).toEqual([]);
});

test("explains a repeated handle in plain language", async () => {
  const duplicate = { data: null, error: { message: "duplicate key value", code: "23505" } };
  await expect(
    createHandle(fakeClient(duplicate), { workspaceId, platform: "Instagram", name: "@Dave.Grows" }),
  ).rejects.toThrow("This workspace already has that handle on this platform.");
  await expect(updateHandle(fakeClient(duplicate), handleId, { name: "@dave.grows" })).rejects.toThrow(
    "This workspace already has that handle on this platform.",
  );
});

test("reports a database failure and a missing row on write", async () => {
  await expect(listHandles(fakeClient({ data: null, error: { message: "down" } }), workspaceId)).rejects.toThrow(
    "Handle lookup failed: down",
  );
  await expect(updateHandle(fakeClient({ data: null, error: null }), handleId, { name: "@dave.grows" })).rejects.toThrow(
    "No handle with that id.",
  );
  await expect(deleteHandle(fakeClient({ data: [], error: null }), handleId)).rejects.toThrow("No handle with that id.");
  const removed = deleteHandle(fakeClient({ data: [{ id: handleId }], error: null }), handleId);
  await expect(removed).resolves.toBeUndefined();
});

test("rejects a row that is missing profile fields", async () => {
  await expect(listHandles(fakeClient({ data: [{ id: handleId }], error: null }), workspaceId)).rejects.toThrow(
    "Handle row was incomplete.",
  );
});

test("accepts the Handles screen platforms, page names, and tone chips", () => {
  expect(parsePlatform("YouTube Shorts")).toBe("YouTube Shorts");
  expect(parseHandleName(" Dave (personal page) ")).toBe("Dave (personal page)");
  expect(parseDefaultTones(["Nostalgic", "Calm"])).toEqual(["Nostalgic", "Calm"]);
  expect(parseDefaultTones([])).toEqual([]);
  expect(parseAudience("")).toBe("");
  expect(parseLearnedSummary("")).toBe("");
  expect(parseExamples("")).toBe("");
  expect(parseKeptPostCount(0)).toBe(0);
  expect(parseWordsToAvoid([])).toEqual([]);
});

test("rejects tones, names, and counts the Handles screen does not allow", () => {
  expect(() => parseDefaultTones(["dry"])).toThrow("Unknown default tone.");
  expect(() => parseDefaultTones(["Funny", "Funny"])).toThrow("Default tones cannot repeat.");
  expect(() => parseHandleName("   ")).toThrow(/1 to 80/);
  expect(() => parseHandleName(`line\nbreak`)).toThrow(/one line/);
  expect(() => parseAudience(`${"a".repeat(201)}`)).toThrow(/200/);
  expect(() => parseLearnedSummary("a".repeat(2001))).toThrow(/2000/);
  expect(() => parseExamples("a".repeat(10001))).toThrow(/10000/);
  expect(() => parseWordsToAvoid(["ok", "\n"])).toThrow(/1 to 40/);
  expect(() => parseWordsToAvoid(["a".repeat(41)])).toThrow(/1 to 40/);
  expect(parseWordsToAvoid(["a".repeat(40)])).toEqual(["a".repeat(40)]);
  expect(() => parseWordsToAvoid(Array.from({ length: 101 }, (_, index) => `w${index}`))).toThrow(/100/);
  expect(parseWordsToAvoid(Array.from({ length: 100 }, (_, index) => `w${index}`))).toHaveLength(100);
  expect(() => parseKeptPostCount(-1)).toThrow(/whole number/);
  expect(() => parseKeptPostCount(1.5)).toThrow(/whole number/);
});
