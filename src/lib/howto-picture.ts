// The How-to screenshot stand-in can return a real practice photo.
// Production never sets the flag, and the post fixture is off in production.

import { readFileSync } from "node:fs";
import { join } from "node:path";

export const HOWTO_PICTURE_ENV = "MAD_ACORNS_HOWTO_PICTURE";
export const HOWTO_PICTURE_FILE = "tests/fixtures/howto-picnic.jpg";

let cached: string | null = null;

export function howtoPictureEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[HOWTO_PICTURE_ENV] === "1" && env.NODE_ENV !== "production";
}

export function howtoPictureDataUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  if (!howtoPictureEnabled(env)) return null;
  if (!cached) {
    const bytes = readFileSync(join(process.cwd(), HOWTO_PICTURE_FILE));
    cached = `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`;
  }
  return cached;
}
