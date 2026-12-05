"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BriefFlowError, loadShapeScreen } from "@/lib/brief-shape";
import {
  CAP_MESSAGE,
  MODERATION_MESSAGE,
  PROVIDER_MESSAGE,
  clearSavedIdeas,
  createIdeaSet,
  ideaErrorMessage,
  loadIdeaScreen,
  pickIdea,
  remixIdea,
  setIdeaSaved,
  type IdeaDraft,
} from "@/lib/ideas";
import { type IdeaActionState, type IdeaMode } from "@/lib/idea-view";
import type { PageRead } from "@/lib/link-fetch";
import { PostInputError } from "@/lib/post-inputs";
import { createClient } from "@/lib/supabase/server";
import { parseWorkspaceId } from "@/lib/workspace-choice";
import { listMyWorkspaces } from "@/lib/workspaces";

const FIXTURE_COOKIE = "mad_acorns_ideas_fixture";

const SHARED: IdeaDraft[] = [
  {
    title: "The first taste test",
    hook: "12 peppers, 1 blender, 0 regrets.",
    why: "A reaction moment people relate to.",
    source: "From your note and photo",
  },
  {
    title: "Garden to bottle",
    hook: "From garden bed to bottle in one afternoon.",
    why: "Before-and-after is easy to shoot.",
    source: "From your photo",
  },
  {
    title: "Rate my heat",
    hook: "How hot is too hot? Three batches, ranked.",
    why: "Asks a question, so people answer.",
    source: "From your screenshot",
  },
  {
    title: "Recipe on a card",
    hook: "My 4-ingredient hot sauce, on one card.",
    why: "People save recipe cards.",
    source: "From your link",
  },
  {
    title: "The neighbor taste panel",
    hook: "I made the neighbors try it.",
    why: "Faces and reactions get more comments.",
    source: "From your note",
  },
];

const INSPIRE: IdeaDraft[] = [
  {
    title: "Homemade gift",
    hook: "This year everyone's getting hot sauce.",
    why: "Homemade gifts are timely.",
    source: "From the season",
  },
  {
    title: "Pepper of the week",
    hook: "Meet the habanero: small, orange, rude.",
    why: "A weekly series means you are never stuck.",
    source: "From the season",
  },
  {
    title: "Lesson learned",
    hook: "Batch one lesson: wear gloves.",
    why: "A small story from the garden.",
    source: "From the season",
  },
  {
    title: "What to plant next",
    hook: "The bed is empty. Here is what goes in.",
    why: "The season gives the post a reason to exist now.",
    source: "From the season",
  },
  {
    title: "Saved for later",
    hook: "An idea you skipped, brought back.",
    why: "Earlier ideas are still here.",
    source: "From ideas you saved",
  },
];

const MORE: IdeaDraft[] = [
  {
    title: "More like the first",
    hook: "Same heat, a new batch.",
    why: "Another pass in that direction.",
    source: "From your note",
  },
  {
    title: "The second tasting",
    hook: "Batch two, still no gloves.",
    why: "Keeps the same joke going.",
    source: "From your note",
  },
  {
    title: "Heat, ranked again",
    hook: "Three jars, one winner.",
    why: "The same question, a new lineup.",
    source: "From your note",
  },
  {
    title: "One more pepper",
    hook: "There is always one pepper left.",
    why: "Stays with the garden story.",
    source: "From your photo",
  },
  {
    title: "Pass the jar",
    hook: "Who wants the hot one?",
    why: "Invites the same kind of comment.",
    source: "From your note",
  },
];

const DIFFERENT: IdeaDraft[] = [
  {
    title: "A different batch",
    hook: "Forget the recipe. Show the mess.",
    why: "A new direction from the steer.",
    source: "From your note",
  },
  {
    title: "The quiet kitchen",
    hook: "No jokes. Just the jars cooling.",
    why: "Steers away from the first set.",
    source: "From your photo",
  },
  {
    title: "Neighbors off duty",
    hook: "This one stays in the family.",
    why: "Leaves the panel idea behind.",
    source: "From your note",
  },
  {
    title: "Seeds, not sauce",
    hook: "Save the seeds before the blender.",
    why: "A different story from the same note.",
    source: "From your note",
  },
  {
    title: "Label day",
    hook: "The sauce is done. The names are not.",
    why: "Shifts to the finishing step.",
    source: "From your note",
  },
];

type FixtureMode = "off" | "ok" | "cap" | "moderation" | "provider" | "unread";

function fixtureMode(cookie: string | undefined): FixtureMode {
  if (process.env.MAD_ACORNS_IDEAS_FIXTURE !== "1" || process.env.NODE_ENV === "production") return "off";
  if (cookie === "cap" || cookie === "moderation" || cookie === "provider" || cookie === "unread") return cookie;
  return "ok";
}

function fixtureError(mode: FixtureMode): string | null {
  if (mode === "cap") return CAP_MESSAGE;
  if (mode === "moderation") return MODERATION_MESSAGE;
  if (mode === "provider") return PROVIDER_MESSAGE;
  return null;
}

function canned(which: "shared" | "inspire" | "more" | "different"): string {
  const ideas = which === "inspire" ? INSPIRE : which === "more" ? MORE : which === "different" ? DIFFERENT : SHARED;
  return JSON.stringify({ ideas });
}

function fixtureDeps(mode: FixtureMode, which: "shared" | "inspire" | "more" | "different") {
  if (mode === "off") return {};
  return {
    generateImpl: async () => ({
      generationId: "fixture",
      modelId: "fixture/ideas",
      reply: canned(which),
      inputTokens: 1,
      outputTokens: 1,
      imageCount: null,
      costUsd: 0,
    }),
    readPageImpl: async (): Promise<PageRead> =>
      mode === "unread" ? { ok: false, failure: "unavailable" } : { ok: true, excerpt: "Roast the peppers." },
  };
}

async function memberClient(workspaceId: string): Promise<
  | { supabase: SupabaseClient; workspaceId: string; userId: string; fixture: FixtureMode }
  | { supabase: SupabaseClient; workspaceId: null; userId: null; fixture: FixtureMode }
> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  const id = parseWorkspaceId(workspaceId);
  const loaded = await listMyWorkspaces(supabase);
  const fixture = fixtureMode((await cookies()).get(FIXTURE_COOKIE)?.value);
  if (!id || !loaded.ok || !loaded.workspaces.some((workspace) => workspace.id === id)) {
    return { supabase, workspaceId: null, userId: null, fixture };
  }
  return { supabase, workspaceId: id, userId: data.user.id, fixture };
}

function actionError(error: unknown): IdeaActionState {
  if (error instanceof PostInputError) return { error: error.message };
  return { error: ideaErrorMessage(error) };
}

function refresh() {
  revalidatePath("/");
  revalidatePath("/ideas");
  revalidatePath("/shape");
}

export async function startIdeasAction(
  _previous: IdeaActionState,
  formData: FormData,
): Promise<IdeaActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId || !access.userId) return { error: "Unknown workspace." };
  const blocked = fixtureError(access.fixture);
  if (blocked) return { error: blocked };
  const mode: IdeaMode = formData.get("mode") === "inspire" ? "inspire" : "shared";
  try {
    await createIdeaSet(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      note: String(formData.get("note") ?? ""),
      mode,
      kind: "pitch",
      now: new Date(),
      ...fixtureDeps(access.fixture, mode === "inspire" ? "inspire" : "shared"),
    });
  } catch (error) {
    return actionError(error);
  }
  refresh();
  redirect("/ideas");
}

export async function moreIdeasAction(formData: FormData): Promise<IdeaActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId || !access.userId) return { error: "Unknown workspace." };
  const blocked = fixtureError(access.fixture);
  if (blocked) return { error: blocked };
  try {
    const screen = await loadIdeaScreen(access.supabase, access.workspaceId);
    const idea = screen?.ideas.find((item) => item.id === String(formData.get("ideaId") ?? ""));
    if (!idea) return { error: "That idea is already gone." };
    await createIdeaSet(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      mode: "shared",
      kind: "variation",
      direction: idea,
      ...fixtureDeps(access.fixture, "more"),
    });
  } catch (error) {
    return actionError(error);
  }
  refresh();
  return {};
}

export async function differentIdeasAction(formData: FormData): Promise<IdeaActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId || !access.userId) return { error: "Unknown workspace." };
  const blocked = fixtureError(access.fixture);
  if (blocked) return { error: blocked };
  try {
    await createIdeaSet(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      mode: "shared",
      kind: "pitch",
      steer: String(formData.get("steer") ?? ""),
      ...fixtureDeps(access.fixture, "different"),
    });
  } catch (error) {
    return actionError(error);
  }
  refresh();
  return {};
}

export async function remixIdeaAction(formData: FormData): Promise<IdeaActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId || !access.userId) return { error: "Unknown workspace." };
  const blocked = fixtureError(access.fixture);
  if (blocked) return { error: blocked };
  const change = String(formData.get("change") ?? "");
  try {
    await remixIdea(access.supabase, {
      workspaceId: access.workspaceId,
      userId: access.userId,
      ideaId: String(formData.get("ideaId") ?? ""),
      change,
      ...(access.fixture === "off"
        ? {}
        : {
            generateImpl: async () => ({
              generationId: "fixture",
              modelId: "fixture/ideas",
              reply: JSON.stringify({
                title: "Remixed idea",
                hook: `Remade: ${change.trim()}`,
                why: "Rewritten from the change you asked for.",
                source: "From your note",
              }),
              inputTokens: 1,
              outputTokens: 1,
              imageCount: null,
              costUsd: 0,
            }),
          }),
    });
  } catch (error) {
    return actionError(error);
  }
  refresh();
  return {};
}

export async function pickIdeaAction(formData: FormData): Promise<IdeaActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace." };
  try {
    await pickIdea(access.supabase, access.workspaceId, String(formData.get("ideaId") ?? ""));
    const screen = await loadShapeScreen(access.supabase, access.workspaceId);
    if (!screen) return { error: "Couldn't save that. Try again." };
  } catch (error) {
    if (error instanceof BriefFlowError) return { error: error.message };
    return actionError(error);
  }
  refresh();
  return {};
}

export async function setIdeaSavedAction(formData: FormData): Promise<IdeaActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace." };
  const flag = String(formData.get("saved") ?? "");
  if (flag !== "1" && flag !== "0") return { error: "Couldn't save those ideas. Try again." };
  try {
    await setIdeaSaved(access.supabase, access.workspaceId, String(formData.get("ideaId") ?? ""), flag === "1");
  } catch (error) {
    return actionError(error);
  }
  refresh();
  return {};
}

export async function clearSavedIdeasAction(formData: FormData): Promise<IdeaActionState> {
  const access = await memberClient(String(formData.get("workspaceId") ?? ""));
  if (!access.workspaceId) return { error: "Unknown workspace." };
  try {
    await clearSavedIdeas(access.supabase, access.workspaceId);
  } catch (error) {
    return actionError(error);
  }
  refresh();
  return {};
}
