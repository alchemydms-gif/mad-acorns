// Wording for the shaping screens. Safe to import from the browser.

import { SHAPE_STEPS, type ShapeStep } from "@/lib/brief-schema";

export const BRIEF_LATER_MESSAGE = "Checking the brief comes in the next update. This brief stays saved.";
export const VERSION_COST_NOTE = "Each version costs about $0.05";
export const NO_IDEA_MESSAGE = "Pick an idea first.";
export const SAVE_MESSAGE = "Couldn't save that. Try again.";
export const LOAD_MESSAGE = "We couldn't load this step.";
export const MIGRATION_MESSAGE = "Shaping isn't available yet. The latest database update still needs to be run.";
export const CAP_MESSAGE = "This would go over the monthly budget. Ask Dave to raise the cap.";
export const CAP_OFF_MESSAGE = "This workspace's monthly cap is $0, so the brief can't be written.";
export const MODERATION_MESSAGE = "The model declined this. Change the note or a choice, then try again.";
export const PROVIDER_MESSAGE = "The brief didn't come back. Try again in a moment.";
export const BAD_REPLY_MESSAGE = "The model didn't return a brief we could use. Try again.";
export const TOO_BIG_MESSAGE = "That's too much for one brief. Shorten the note, then try again.";

export const QUESTIONS: Record<ShapeStep, { title: string; hint: string; suggest: boolean }> = {
  handles: {
    title: "Which accounts is this for?",
    hint: "Pick one or more handles. Each gets an image sized for its platform and its own caption.",
    suggest: true,
  },
  tone: {
    title: "What tone?",
    hint: "Pick one or more, or add your own word. This is for this post only.",
    suggest: true,
  },
  type: {
    title: "What kind of post?",
    hint: "Decides what gets made: an image, a carousel or just text.",
    suggest: true,
  },
  look: {
    title: "What should it look like?",
    hint: "Your own photo beats a generated one, so you can add it on the next screen.",
    suggest: true,
  },
  details: {
    title: "Anything else?",
    hint: "All optional. Skip straight to the brief if nothing comes to mind.",
    suggest: false,
  },
};

export function stepLabel(step: ShapeStep): string {
  return `Shape the post · ${SHAPE_STEPS.indexOf(step) + 1} of ${SHAPE_STEPS.length}`;
}

export type ShapeActionResult = {
  error?: string;
  notice?: string;
  redirectTo?: string;
};
