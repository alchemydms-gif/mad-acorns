// A draft picture is private. The page may render only a short-lived signed link.

export const DRAFT_IMAGE_BUCKET = "post-draft-images";
export const DRAFT_URL_SECONDS = 15 * 60;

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
