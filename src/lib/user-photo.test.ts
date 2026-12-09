import { expect, test } from "vitest";
import { estimateCaptionOnlyCost } from "@/lib/brief-edit";
import {
  ORIGINAL_BUCKET,
  PHOTO_NOT_IN_WORKSPACE,
  hidesRedoPicture,
  showsOriginalPhotoButton,
  parseUserPhotoChoice,
  pathInWorkspace,
  photoRedoBothLabel,
  redoBothPiece,
  referencePhotoProblem,
  reservesPictureCost,
  shrunkPathForOriginal,
  sniffOriginal,
  versionOnePhotoPath,
} from "@/lib/user-photo";

const workspaceA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const workspaceB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const inputId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const photoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

test("a photo post does not reserve a picture cost, and an AI post does", () => {
  expect(reservesPictureCost("user_photo")).toBe(false);
  expect(reservesPictureCost("ai")).toBe(true);
  const captionOnly = estimateCaptionOnlyCost(0.1824, 1, 1);
  expect(captionOnly).toEqual({ perVersionUsd: 0.1824, totalUsd: 0.1824 });
  const twoHandles = estimateCaptionOnlyCost(0.1824, 1, 2);
  expect(twoHandles).toEqual({ perVersionUsd: 0.3648, totalUsd: 0.3648 });
});

test("redo picture stays off for a photo, and an edited photo can go back to the original", () => {
  expect(hidesRedoPicture("user_photo")).toBe(true);
  expect(hidesRedoPicture("ai")).toBe(false);
  expect(showsOriginalPhotoButton([{ source: "user_photo" }])).toBe(false);
  expect(showsOriginalPhotoButton([{ source: "ai" }])).toBe(false);
  expect(showsOriginalPhotoButton([{ source: "user_photo" }, { source: "ai" }])).toBe(true);
  expect(showsOriginalPhotoButton([{ source: "user_photo" }, {}])).toBe(false);
  expect(redoBothPiece("user_photo", "both")).toBe("caption");
  expect(redoBothPiece("user_photo", "image")).toBe("image");
  expect(redoBothPiece("ai", "both")).toBe("both");
  expect(photoRedoBothLabel("Redo caption · up to $0.18")).toBe("Redo both · caption only · up to $0.18");
});

test("version 1 is the draft JPEG, and another workspace's path is refused", () => {
  const own = `${workspaceA}/${inputId}/picture.jpg`;
  expect(versionOnePhotoPath(workspaceA, "ai", own)).toBeNull();
  expect(versionOnePhotoPath(workspaceA, "user_photo", own)).toEqual({ path: own });
  expect(versionOnePhotoPath(workspaceA, "user_photo", `${workspaceB}/${inputId}/picture.jpg`)).toEqual({
    error: PHOTO_NOT_IN_WORKSPACE,
  });
  expect(versionOnePhotoPath(workspaceA, "user_photo", `${workspaceA}/${inputId}/../picture.jpg`)).toEqual({
    error: PHOTO_NOT_IN_WORKSPACE,
  });
});

test("a path or reference photo from another workspace is refused", () => {
  const own = `${workspaceA}/${inputId}/kitchen.jpg`;
  const foreign = `${workspaceB}/${inputId}/kitchen.jpg`;
  expect(pathInWorkspace(workspaceA, own)).toBe(true);
  expect(pathInWorkspace(workspaceA, foreign)).toBe(false);
  expect(pathInWorkspace(workspaceA, `${workspaceA}/${inputId}/../secret.jpg`)).toBe(false);
  expect(
    referencePhotoProblem(workspaceA, photoId, {
      id: photoId,
      workspaceId: workspaceB,
      path: foreign,
      kind: "image",
      fileName: "kitchen.jpg",
      contentType: "image/jpeg",
    }),
  ).toBe(PHOTO_NOT_IN_WORKSPACE);
  expect(referencePhotoProblem(workspaceA, photoId, null)).toBe(PHOTO_NOT_IN_WORKSPACE);
  expect(
    referencePhotoProblem(workspaceA, photoId, {
      id: photoId,
      workspaceId: workspaceA,
      path: own,
      kind: "image",
      fileName: "kitchen.jpg",
      contentType: "image/jpeg",
    }),
  ).toBeNull();
  expect(parseUserPhotoChoice({ kind: "reference", fileName: "kitchen.jpg", shrunkPath: foreign, originalPath: foreign, originalBucket: "post-inspiration-images", inspirationId: photoId }, workspaceA)).toBeNull();
  const kept = parseUserPhotoChoice(
    {
      kind: "upload",
      fileName: "kitchen.png",
      shrunkPath: `${workspaceA}/${inputId}/shrunk.jpg`,
      originalPath: `${workspaceA}/${inputId}/original.png`,
      originalBucket: ORIGINAL_BUCKET,
      inspirationId: null,
    },
    workspaceA,
  );
  expect(kept?.kind).toBe("upload");
});

test("an original is recognized by its file bytes", () => {
  expect(sniffOriginal(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), "jpg")).toBe(true);
  expect(sniffOriginal(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), "png")).toBe(true);
  const heic = new Uint8Array(24);
  heic.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], 0);
  expect(sniffOriginal(heic, "heic")).toBe(true);
  expect(sniffOriginal(Uint8Array.from([1, 2, 3, 4]), "jpg")).toBe(false);
});

test("the shrunk file is named from the original, not from a client path", () => {
  const original = `${workspaceA}/${inputId}/${photoId}.png`;
  expect(shrunkPathForOriginal(original)).toBe(`${workspaceA}/${inputId}/${photoId}.jpg`);
  expect(shrunkPathForOriginal(`${workspaceB}/${inputId}/not-a-uuid.jpg`)).toBeNull();
  expect(shrunkPathForOriginal(`${workspaceB}/../${photoId}.jpg`)).toBeNull();
});
