import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import { CostCeilingError, GatewayError, SpendCapError } from "@/lib/ai/gateway";
import { ideasHeading, ideasIntro } from "@/lib/idea-view";
import {
  BAD_REPLY_MESSAGE,
  CAP_MESSAGE,
  CAP_OFF_MESSAGE,
  MODERATION_MESSAGE,
  PROVIDER_MESSAGE,
  TOO_BIG_MESSAGE,
  IdeaFlowError,
  buildPitchRequest,
  buildRemixRequest,
  clearSavedIdeas,
  ideaErrorMessage,
  parseIdeas,
  parseOneIdea,
  savedIdeasForPrompt,
  setIdeaSaved,
  shouldFetchLink,
  snippetsForPrompt,
} from "@/lib/ideas";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const photo = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const five = {
  ideas: [1, 2, 3, 4, 5].map((n) => ({
    title: `Idea ${n}`,
    hook: `Hook ${n}`,
    why: `Why ${n}`,
    source: n === 5 ? "From the season" : "From your note",
  })),
};

test("five ideas parse from a fenced reply, and a short list does not", () => {
  const parsed = parseIdeas("```json\n" + JSON.stringify(five) + "\n```", "From what you shared");
  expect(parsed).toHaveLength(5);
  expect(parsed[0]).toEqual({ title: "Idea 1", hook: "Hook 1", why: "Why 1", source: "From your note" });
  expect(parseOneIdea('{"title":"Remixed idea","hook":"\\"Remade\\"","why":"Because.","source":""}', "From your note").source).toBe(
    "From your note",
  );
  expect(() => parseIdeas(JSON.stringify({ ideas: five.ideas.slice(0, 4) }), "From the season")).toThrow(BAD_REPLY_MESSAGE);
  expect(() => parseIdeas("not json", "From the season")).toThrow(IdeaFlowError);
});

test("cap, moderation, and provider failures become plain sentences", () => {
  expect(ideaErrorMessage(new SpendCapError("This workspace's monthly cap is $0, so generation is turned off."))).toBe(
    CAP_OFF_MESSAGE,
  );
  expect(ideaErrorMessage(new SpendCapError("This call could cost up to $0.18 and $0.02 is left this month."))).toBe(
    CAP_MESSAGE,
  );
  expect(ideaErrorMessage(new CostCeilingError("over the ceiling"))).toBe(TOO_BIG_MESSAGE);
  expect(ideaErrorMessage(new GatewayError("Azure MAI blocked this request through content moderation."))).toBe(
    MODERATION_MESSAGE,
  );
  expect(MODERATION_MESSAGE).not.toContain("Azure");
  expect(ideaErrorMessage(new GatewayError("OpenRouter returned 500."))).toBe(PROVIDER_MESSAGE);
  expect(ideaErrorMessage(new IdeaFlowError(BAD_REPLY_MESSAGE))).toBe(BAD_REPLY_MESSAGE);
});

test("a new set uses the top text tier and a variation uses the small tier", () => {
  const pitch = buildPitchRequest({
    mode: "shared",
    kind: "pitch",
    note: "Made hot sauce.",
    steer: "",
    now: new Date("2026-12-05T12:00:00.000Z"),
    photos: [{ fileName: "kitchen-peppers.png", mediaType: "image/png", base64: photo }],
    links: [
      { label: "www.instagram.com/p/abc", social: true, read: null },
      { label: "seriouseats.com/hot-sauce-guide", social: false, read: { ok: true, excerpt: "Roast the peppers." } },
    ],
    saved: [{ title: "Homemade gift", hook: "Everyone's getting hot sauce." }],
    handles: [{ name: "@dave.grows", platform: "Instagram" }],
    workspaceId,
    userId,
  });
  expect(pitch.assetType).toBe("text");
  expect(pitch.qualityTier).toBe("best");
  expect(pitch.prompt).toContain("Made hot sauce.");
  expect(pitch.prompt).toContain("Roast the peppers.");
  expect(pitch.prompt).toContain("not read");
  expect(pitch.prompt).toContain("kitchen-peppers.png");
  expect(pitch.prompt).toContain("2026-12-05");
  expect(pitch.prompt).not.toContain(photo);
  expect(pitch.images?.[0]?.base64).toBe(photo);
  expect(JSON.stringify(pitch)).not.toMatch(/claude|gpt|gemini|openrouter\/auto/i);

  const inspire = buildPitchRequest({ ...pitchFacts(pitch), mode: "inspire", photos: [], links: [] });
  expect(inspire.qualityTier).toBe("best");
  expect(inspire.prompt).toContain("inspired");
  expect(inspire.images).toBeUndefined();

  const more = buildPitchRequest({
    ...pitchFacts(pitch),
    kind: "variation",
    photos: [{ fileName: "kitchen-peppers.png", mediaType: "image/png", base64: photo }],
    direction: { title: "The first taste test", hook: "12 peppers.", why: "A reaction.", source: "From your note" },
  });
  expect(more.qualityTier).toBe("draft");
  expect(more.images).toBeUndefined();
  expect(more.prompt.length).toBeLessThanOrEqual(4000);
  expect(more.prompt).not.toContain(photo);

  const remix = buildRemixRequest({
    workspaceId,
    userId,
    change: "make it about my dad's recipe",
    idea: { title: "The first taste test", hook: "12 peppers.", why: "A reaction.", source: "From your note" },
  });
  expect(remix.qualityTier).toBe("draft");
  expect(remix.prompt).toContain("make it about my dad's recipe");
  expect(remix.images).toBeUndefined();
});

test("social links are not fetched", () => {
  expect(shouldFetchLink({ url: "https://www.instagram.com/p/abc", readable: false })).toBe(false);
  expect(shouldFetchLink({ url: "https://www.tiktok.com/@dave", readable: null })).toBe(false);
  expect(shouldFetchLink({ url: "https://x.com/dave", readable: null })).toBe(false);
  expect(shouldFetchLink({ url: "https://facebook.com/dave", readable: null })).toBe(false);
  expect(shouldFetchLink({ url: "https://www.threads.net/@dave", readable: null })).toBe(false);
  expect(shouldFetchLink({ url: "https://seriouseats.com/hot-sauce-guide", readable: null })).toBe(true);
  expect(ideasHeading("inspire")).toBe("A few ideas to get you going");
  expect(ideasHeading("shared")).toBe("Ideas from what you shared");
  expect(ideasIntro("shared", 1, 2)).toBe(
    "Based on your note, 1 image and 2 links. Pick one, remix it, or ask for different ones.",
  );
  expect(ideasIntro("inspire", 0, 0)).toContain("season, upcoming dates and your past posts");
});

test("the ideas migration is idempotent and keeps workspaces apart", () => {
  const sql = readFileSync(join(import.meta.dirname, "../../supabase/migrations/20261205180000_post_ideas.sql"), "utf8");
  expect(sql).toContain("create table if not exists public.post_idea_sets");
  expect(sql).toContain("create table if not exists public.post_ideas");
  expect(sql).toContain("private.is_workspace_member(workspace_id)");
  expect(sql).toContain("drop policy if exists");
  expect(sql).not.toMatch(/delete\s+from/i);
  const actions = readFileSync(join(import.meta.dirname, "../app/ideas/actions.ts"), "utf8");
  expect(actions).toContain('MAD_ACORNS_IDEAS_FIXTURE !== "1"');
  expect(actions).toContain('NODE_ENV === "production"');
});

type PromptRow = {
  workspace_id: string;
  title: string;
  hook: string;
  picked: boolean;
  saved_at: string | null;
};

function savedSection(prompt: string): string {
  const start = prompt.indexOf("Ideas saved earlier and not used:\n");
  const note = prompt.indexOf("\nNote:", start);
  return prompt.slice(start, note);
}

function atMinute(minute: number): string {
  return new Date(Date.UTC(2026, 11, 5, 12, minute, 0)).toISOString();
}

test("unsaved ideas stay out of the prompt, and at most 8 saved unpicked ideas are included newest first", async () => {
  const rows: PromptRow[] = [
    { workspace_id: workspaceId, title: "Unsaved garden note", hook: "Leave this out.", picked: false, saved_at: null },
    {
      workspace_id: workspaceId,
      title: "Picked pepper jar",
      hook: "Already chosen.",
      picked: true,
      saved_at: atMinute(30),
    },
  ];
  for (let minute = 1; minute <= 9; minute += 1) {
    const label = String(minute).padStart(2, "0");
    rows.push({
      workspace_id: workspaceId,
      title: `Saved batch ${label}`,
      hook: `Hook for batch ${label}`,
      picked: false,
      saved_at: atMinute(minute),
    });
  }
  const calls: string[] = [];
  const client = {
    from(table: string) {
      const filters: ((row: PromptRow) => boolean)[] = [];
      let limit = rows.length;
      let order: { column: keyof PromptRow; ascending: boolean } | null = null;
      const builder = {
        select(columns: string) {
          calls.push(`select:${columns}`);
          return builder;
        },
        eq(column: keyof PromptRow, value: unknown) {
          calls.push(`eq:${column}=${String(value)}`);
          filters.push((row) => row[column] === value);
          return builder;
        },
        not(column: keyof PromptRow, operator: string, value: unknown) {
          calls.push(`not:${column}.${operator}.${String(value)}`);
          if (operator === "is" && value === null) filters.push((row) => row[column] != null);
          return builder;
        },
        order(column: keyof PromptRow, options: { ascending: boolean }) {
          calls.push(`order:${column}:${options.ascending ? "asc" : "desc"}`);
          order = { column, ascending: options.ascending };
          return builder;
        },
        limit(count: number) {
          calls.push(`limit:${count}`);
          limit = count;
          return builder;
        },
        then(onFulfilled: (value: { data: PromptRow[]; error: null }) => unknown) {
          let result = rows.filter((row) => filters.every((keep) => keep(row)));
          if (order) {
            const sort = order;
            result = [...result].sort((left, right) => {
              const a = String(left[sort.column] ?? "");
              const b = String(right[sort.column] ?? "");
              return sort.ascending ? a.localeCompare(b) : b.localeCompare(a);
            });
          }
          return Promise.resolve({ data: result.slice(0, limit), error: null }).then(onFulfilled);
        },
      };
      calls.push(`from:${table}`);
      return builder;
    },
  } as unknown as SupabaseClient;

  const saved = await savedIdeasForPrompt(client, workspaceId);
  const prompt = buildPitchRequest({ ...pitchFacts({ workspaceId, userId }), saved }).prompt;
  const expected = [9, 8, 7, 6, 5, 4, 3, 2].map((minute) => {
    const label = String(minute).padStart(2, "0");
    return `- Saved batch ${label}: Hook for batch ${label}`;
  });
  expect(calls).toEqual([
    "from:post_ideas",
    "select:title, hook, picked, saved_at",
    `eq:workspace_id=${workspaceId}`,
    "eq:picked=false",
    "not:saved_at.is.null",
    "order:saved_at:desc",
    "limit:8",
  ]);
  expect(saved).toHaveLength(8);
  expect(savedSection(prompt)).toBe(["Ideas saved earlier and not used:", ...expected].join("\n"));
  expect(prompt.startsWith("Pitch ideas from what this person shared.\n")).toBe(true);
  expect(prompt).toContain("Today is 2026-12-05");
  expect(prompt).not.toContain("Unsaved garden note");
  expect(prompt).not.toContain("Picked pepper jar");
  expect(prompt).not.toContain("Saved batch 01");

  const none = buildPitchRequest({
    ...pitchFacts({ workspaceId, userId }),
    saved: snippetsForPrompt(rows.map((row) => ({ ...row, saved_at: null }))),
  }).prompt;
  expect(savedSection(none)).toBe("Ideas saved earlier and not used:\nnone");
  expect(none).not.toContain("Saved batch 09");
});

test("clearing saved ideas unsets the flag and drops them from the prompt", async () => {
  const rows = [
    { title: "Kept for later", hook: "Bring this back.", picked: false, saved_at: "2026-12-05T12:00:00.000Z" as string | null },
    { title: "Never saved", hook: "Leave this out.", picked: false, saved_at: null as string | null },
  ];
  const calls: string[] = [];
  const client = {
    from(table: string) {
      const builder = {
        update(payload: { saved_at?: string | null }) {
          calls.push(`update:${table}:${JSON.stringify(payload)}`);
          if (payload.saved_at === null) {
            for (const row of rows) row.saved_at = null;
          }
          return builder;
        },
        delete() {
          calls.push(`delete:${table}`);
          return builder;
        },
        select() {
          calls.push("select");
          return builder;
        },
        eq(column: string, value: unknown) {
          calls.push(`eq:${column}=${String(value)}`);
          return builder;
        },
        not(column: string, operator: string, value: unknown) {
          calls.push(`not:${column}.${operator}.${String(value)}`);
          return builder;
        },
        then(onFulfilled: (value: { data: { id: string }[]; error: null }) => unknown) {
          return Promise.resolve({ data: [{ id: "1" }], error: null }).then(onFulfilled);
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  await clearSavedIdeas(client, workspaceId);
  expect(calls).toEqual([
    'update:post_ideas:{"saved_at":null}',
    `eq:workspace_id=${workspaceId}`,
    "not:saved_at.is.null",
    "select",
  ]);
  expect(calls.some((call) => call.startsWith("delete:"))).toBe(false);
  expect(rows.every((row) => row.saved_at === null)).toBe(true);
  const prompt = buildPitchRequest({
    ...pitchFacts({ workspaceId, userId }),
    saved: snippetsForPrompt(rows),
  }).prompt;
  expect(savedSection(prompt)).toBe("Ideas saved earlier and not used:\nnone");
  expect(prompt).not.toContain("Kept for later");
  expect(prompt).not.toContain("Never saved");
});

test("saving writes saved_at and unsaving clears only that flag", async () => {
  const updates: unknown[] = [];
  const ideaId = "11111111-1111-4111-8111-111111111111";
  const client = {
    from() {
      const builder = {
        select() {
          return builder;
        },
        eq() {
          return builder;
        },
        update(payload: unknown) {
          updates.push(payload);
          return builder;
        },
        maybeSingle() {
          return Promise.resolve({
            data: {
              id: ideaId,
              post_input_id: "22222222-2222-4222-8222-222222222222",
              title: "Kept for later",
              hook: "Bring this back.",
              reason: "Because.",
              source: "From your note",
            },
            error: null,
          });
        },
        then(onFulfilled: (value: { data: { id: string }[]; error: null }) => unknown) {
          return Promise.resolve({ data: [{ id: ideaId }], error: null }).then(onFulfilled);
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  await setIdeaSaved(client, workspaceId, ideaId, true);
  await setIdeaSaved(client, workspaceId, ideaId, false);
  const savedAt = (updates[0] as { saved_at: string }).saved_at;
  expect(Object.keys(updates[0] as object)).toEqual(["saved_at"]);
  expect(typeof savedAt).toBe("string");
  expect(Number.isNaN(Date.parse(savedAt))).toBe(false);
  expect(updates[1]).toEqual({ saved_at: null });
});

test("the saved flag migration is idempotent and does not delete rows", () => {
  const sql = readFileSync(join(import.meta.dirname, "../../supabase/migrations/20261205220000_post_ideas_saved_at.sql"), "utf8");
  expect(sql).toContain("add column if not exists saved_at timestamptz");
  expect(sql).toContain("private.is_workspace_member");
  expect(sql).toContain("private.guard_post_idea()");
  expect(sql).not.toMatch(/delete\s+from/i);
  expect(sql).not.toMatch(/drop\s+table/i);
  expect(sql).not.toContain("not null default");
});

function pitchFacts(request: { workspaceId: string; userId: string }) {
  return {
    mode: "shared" as const,
    kind: "pitch" as const,
    note: "Made hot sauce.",
    steer: "",
    now: new Date("2026-12-05T12:00:00.000Z"),
    photos: [],
    links: [],
    saved: [],
    handles: [],
    workspaceId: request.workspaceId,
    userId: request.userId,
  };
}
