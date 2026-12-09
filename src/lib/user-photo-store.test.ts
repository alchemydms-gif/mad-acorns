import { expect, test } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PHOTO_NOT_IN_WORKSPACE } from "@/lib/user-photo";
import { loadUserPhotoBytes, loadVersionOnePhoto } from "@/lib/user-photo-store";

const workspaceA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const workspaceB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const inputId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const photoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

function client(downloads: string[]): SupabaseClient {
  return {
    storage: {
      from(bucket: string) {
        return {
          download(path: string) {
            downloads.push(`${bucket}:${path}`);
            return Promise.resolve({ data: null, error: { message: "missing" } });
          },
        };
      },
    },
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({ data: null, error: null }),
              };
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;
}

test("another workspace's photo is refused before any download", async () => {
  const downloads: string[] = [];
  const supabase = client(downloads);
  const foreign = `${workspaceB}/${inputId}/picture.jpg`;
  const version = await loadVersionOnePhoto(supabase, workspaceA, "user_photo", foreign);
  expect(version).toEqual({ error: PHOTO_NOT_IN_WORKSPACE });

  const choice = await loadUserPhotoBytes(supabase, workspaceA, "user_photo", {
    kind: "upload",
    fileName: "theirs.jpg",
    shrunkPath: foreign,
    originalPath: `${workspaceB}/${inputId}/${photoId}.jpg`,
    originalBucket: "post-photo-originals",
    inspirationId: null,
  });
  expect(choice).toEqual({ error: PHOTO_NOT_IN_WORKSPACE });
  expect(downloads).toEqual([]);

  const ai = await loadVersionOnePhoto(supabase, workspaceA, "ai", `${workspaceA}/${inputId}/picture.jpg`);
  expect(ai).toBeNull();
  expect(downloads).toEqual([]);
});
