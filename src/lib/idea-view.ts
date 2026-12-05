// Wording and layout text for the idea screen. Safe to import from the browser.

export const STEER_MAX = 280;
export const REMIX_MAX = 280;

export const EMPTY_REMIX_MESSAGE = "Say what you would change first.";
export const LONG_STEER_MESSAGE = `Keep that to ${STEER_MAX} characters or fewer.`;
export const SHAPE_LATER_MESSAGE = "Shaping the post comes in the next update. This idea stays saved.";

export type IdeaActionState = { error?: string };

export const emptyIdeaAction: IdeaActionState = {};

export type IdeaMode = "shared" | "inspire";

export type IdeaCard = {
  id: string;
  title: string;
  hook: string;
  why: string;
  source: string;
  remix: string;
  picked: boolean;
};

export function ideasHeading(mode: IdeaMode): string {
  return mode === "inspire" ? "A few ideas to get you going" : "Ideas from what you shared";
}

export function ideasIntro(mode: IdeaMode, imageCount: number, linkCount: number): string {
  const lead =
    mode === "inspire"
      ? "Based on the season, upcoming dates and your past posts."
      : `Based on your note, ${imageCount} image${imageCount === 1 ? "" : "s"} and ${linkCount} link${linkCount === 1 ? "" : "s"}.`;
  return `${lead} Pick one, remix it, or ask for different ones.`;
}
