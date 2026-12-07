// Words and limits for the workspace logo library.
// This file does not read files or talk to the database.

export const LOGO_NAME_MAX = 80;
export const LOGO_MAX_BYTES = 4 * 1024 * 1024;
export const LOGO_LONG_SIDE = 1024;
export const PNG_MAX_LONG_SIDE = 2048;

export const LOGO_CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
export type LogoCorner = (typeof LOGO_CORNERS)[number];

export const LOGO_CORNER_LABELS: Record<LogoCorner, string> = {
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};

export const DEFAULT_LOGO_CORNER: LogoCorner = "bottom-right";
export const DEFAULT_LOGO_SIZE = 12;
export const DEFAULT_LOGO_MARGIN = 3;
export const LOGO_SIZE_MIN = 4;
export const LOGO_SIZE_MAX = 40;
export const LOGO_MARGIN_MIN = 0;
export const LOGO_MARGIN_MAX = 15;

export const LOGO_ROLES = ["main", "light", "dark"] as const;
export type LogoRole = (typeof LOGO_ROLES)[number];

export const LOGO_EMPTY_MESSAGE = "Choose a logo file first.";
export const LOGO_SIZE_MESSAGE = "Each logo file must be 4 MB or smaller.";
export const LOGO_TYPE_MESSAGE = "Use a PNG or an SVG. Other file types are not kept.";
export const LOGO_READ_MESSAGE = "That PNG couldn't be read. Try a different file.";
export const LOGO_SVG_MESSAGE = "That SVG couldn't be read. Try a PNG.";
export const LOGO_NAME_EMPTY = "Type a name for this logo first.";
export const LOGO_NAME_MESSAGE = `Logo name must be 1 to ${LOGO_NAME_MAX} characters on one line.`;
export const DUPLICATE_LOGO_MESSAGE = "This workspace already has a logo with that name.";
export const LOGO_SIZE_RANGE_MESSAGE = "Size is a percent of the picture width, from 4 to 40.";
export const LOGO_MARGIN_RANGE_MESSAGE = "The gap is a percent of the picture width, from 0 to 15.";
export const LOGO_CORNER_MESSAGE = "Pick a corner: bottom right, bottom left, top right, or top left.";
export const LOGO_WORKSPACE_MESSAGE = "Pick a logo from this workspace.";

export const LOGO_HARD_TO_SEE =
  "Your logo may be hard to see on this picture. Add a light or dark version on the Handles page.";
export const LOGO_OVERLAY_FAILED = "The logo couldn't be added. Try again.";
export const LOGO_PLACE_FAILED = "The logo couldn't be moved. Try again.";
export const LOGO_PLACE_INVALID = "That placement doesn't fit. Move the logo inside the picture and try again.";
export const ADD_LOGO_AGAIN = "Add logo again";
export const MOVE_LOGO = "Move logo";
export const MOVE_LOGOS = "Move logos";
export const SAVE_PLACEMENT = "Save placement";
export const CANCEL_PLACEMENT = "Cancel";
export const RESET_TO_CORNER = "Reset to corner";
export const PLACEMENT_HINT =
  "Drag a logo to move it, or use the corners and the size. Arrow keys nudge the selected logo. Saving redraws it on this picture and does not use a model.";
export const PLACEMENT_SIZE_LABEL = "Size";
export const PLACE_IN_CORNER = "Place in a corner";
export const SAVE_TO_LIBRARY_LABEL = "Save to logo library";
export const CORNER_TAKEN_MESSAGE = "That corner already has a logo.";
export const LOGO_LIMIT_MESSAGE = "A picture can have one logo in each corner, up to four.";

export class LogoDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LogoDataError";
  }
}

export function parseLogoName(value: string): string {
  const name = value.trim();
  if (name.length < 1) throw new LogoDataError(LOGO_NAME_EMPTY);
  if (name.length > LOGO_NAME_MAX || /[\r\n]/.test(name)) throw new LogoDataError(LOGO_NAME_MESSAGE);
  return name;
}

export function parseLogoCorner(value: string): LogoCorner {
  const corner = value.trim();
  if (!(LOGO_CORNERS as readonly string[]).includes(corner)) throw new LogoDataError(LOGO_CORNER_MESSAGE);
  return corner as LogoCorner;
}

function parsePercent(value: number, min: number, max: number, message: string): number {
  if (!Number.isFinite(value) || value < min || value > max) throw new LogoDataError(message);
  return Math.round(value * 100) / 100;
}

export function parseLogoSize(value: number): number {
  return parsePercent(value, LOGO_SIZE_MIN, LOGO_SIZE_MAX, LOGO_SIZE_RANGE_MESSAGE);
}

export function parseLogoMargin(value: number): number {
  return parsePercent(value, LOGO_MARGIN_MIN, LOGO_MARGIN_MAX, LOGO_MARGIN_RANGE_MESSAGE);
}

export function logoDeleteWarning(name: string, handleNames: readonly string[]): string {
  if (handleNames.length === 0) return `This removes ${name}. The file is deleted.`;
  const who =
    handleNames.length === 1
      ? handleNames[0]
      : handleNames.length === 2
        ? `${handleNames[0]} and ${handleNames[1]}`
        : `${handleNames.slice(0, -1).join(", ")}, and ${handleNames[handleNames.length - 1]}`;
  const choice = handleNames.length === 1 ? "that choice" : "those choices";
  return `${name} is the usual logo for ${who}. Removing it clears ${choice}. Pictures you already made stay as they are.`;
}

export function isLogoRole(value: string): value is LogoRole {
  return (LOGO_ROLES as readonly string[]).includes(value);
}
