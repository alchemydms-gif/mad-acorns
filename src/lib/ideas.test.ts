import { readFileSync } from "node:fs";
import { join } from "node:path";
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
  ideaErrorMessage,
  parseIdeas,
  parseOneIdea,
  shouldFetchLink,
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
