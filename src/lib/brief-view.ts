// Wording for the shaping screens. Safe to import from the browser.

import {
  ANGLE_MAX,
  KEY_MESSAGE_MAX,
  PICTURE_DIRECTION_MAX,
  SHAPE_STEPS,
  VISUAL_CONCEPT_MAX,
  type ShapeStep,
} from "@/lib/brief-schema";

export const VERSION_COST_NOTE = "Each version costs about $0.05";
export const PICK_HANDLE_MESSAGE = "Pick at least one handle.";
export const POST_CAP_MESSAGE = "This would go over the monthly budget. Ask Dave to raise the cap.";
export const BRIEF_SAVED_MESSAGE = "Saved.";
export const COST_UNAVAILABLE_MESSAGE = "The cost estimate isn't available right now.";
export const HOOK_REQUIRED_MESSAGE = "The idea needs a hook.";
export const HOOK_LONG_MESSAGE = "Keep the hook to 280 characters or fewer.";
export const PICTURE_SHAPE_MESSAGE = "Pick a picture shape from the list.";
export const POST_TYPE_MESSAGE = "Pick a post type from the list.";
export const LOOK_MESSAGE = "Pick a look from the list.";
export const GOAL_MESSAGE = "Pick a goal from the list.";
export const TEXT_LONG_MESSAGE = "Keep that to 280 characters or fewer.";
export const CTA_LONG_MESSAGE = "Keep the call to action to 80 characters or fewer.";
export const ANGLE_LONG_MESSAGE = `Keep the angle to ${ANGLE_MAX} characters or fewer.`;
export const KEY_MESSAGE_LONG_MESSAGE = `Keep the key message to ${KEY_MESSAGE_MAX} characters or fewer.`;
export const VISUAL_LONG_MESSAGE = `Keep the visual concept to ${VISUAL_CONCEPT_MAX} characters or fewer.`;
export const PICTURE_DIRECTION_LONG_MESSAGE = `Keep the picture direction to ${PICTURE_DIRECTION_MAX} characters or fewer.`;
export const IMAGE_BAD_REPLY_MESSAGE = "The model didn't return a picture prompt we could use. Try again.";
export const IMAGE_PROVIDER_MESSAGE = "The picture prompt didn't come back. Try again in a moment.";
export const IMAGE_MODERATION_MESSAGE =
  "The model declined the picture prompt. Change the picture direction, the visual concept, or the look, then try again.";
export const IMAGE_CAP_OFF_MESSAGE = "This workspace's monthly cap is $0, so the picture prompt can't be rewritten.";
export const IMAGE_TOO_BIG_MESSAGE = "That edit is too long to rewrite the picture prompt. Shorten it, then try again.";
export const IMAGE_REWRITE_NOTE =
  "The maximum does not include a small rewrite of the picture prompt. That runs only when you change the picture direction, the visual concept, the look, the key message, or the post type.";
export const HANDLE_MESSAGE = "That handle isn't in this workspace.";
export const TONE_LONG_MESSAGE = "Keep that word to 40 characters or fewer.";
export const TONES_LONG_MESSAGE = "You can pick up to 8 tones.";
export const LATER_TYPE_MESSAGE = "Short video comes later.";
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
