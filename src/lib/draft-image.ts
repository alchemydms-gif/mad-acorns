// A draft picture is private. The page may render only a short-lived signed link.

export const DRAFT_IMAGE_BUCKET = "post-draft-images";
export const DRAFT_URL_SECONDS = 15 * 60;
// The finished file name is fixed by the database check, so a redraw overwrites
// the same object. max-age 0 plus a v= query on the signed link shows the new drawing.
export const FINISHED_CACHE_CONTROL = "0";

export function finishedImageUpload(contentType: string): {
  contentType: string;
  upsert: true;
  cacheControl: string;
} {
  return { contentType, upsert: true, cacheControl: FINISHED_CACHE_CONTROL };
}

export function withCacheBust(url: string, revision: string): string {
  if (!url || !revision) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("v", revision);
    return parsed.toString();
  } catch {
    return url;
  }
}

export function isDraftImageUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.pathname.includes("/object/public/")) return false;
  if (!url.pathname.includes(`/object/sign/${DRAFT_IMAGE_BUCKET}/`)) return false;
  const token = url.searchParams.get("token");
  return typeof token === "string" && token.length > 0;
}
