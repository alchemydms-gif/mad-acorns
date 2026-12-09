// Uploads the untouched original straight to private storage.
// A 25 MB file does not fit through the app server, which stops around 4.5 MB on Vercel.
// The browser already holds the signed-in session, and storage rules limit the write to this workspace.

import { createBrowserClient } from "@supabase/ssr";
import { ORIGINAL_BUCKET, PHOTO_SAVE_MESSAGE, originalContentType, originalExtension } from "@/lib/user-photo";

export async function uploadPhotoOriginal(file: File, path: string): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return PHOTO_SAVE_MESSAGE;
  const supabase = createBrowserClient(url, key);
  const contentType = originalContentType(originalExtension(file.name) ?? "") ?? undefined;
  const uploaded = await supabase.storage.from(ORIGINAL_BUCKET).upload(path, file, {
    contentType,
    upsert: false,
  });
  if (uploaded.error) return PHOTO_SAVE_MESSAGE;
  return null;
}
