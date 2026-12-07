// How an uploaded photo is used when the picture is made.
// Inspiration is a loose reference. Keep likeness names the person and needs
// their OK. Use exactly as-is is drawn on the finished picture in code and
// is never sent to a model. The bytes stay in storage. A picture version
// stores only the id, path, file name, and choice. Nothing here logs image data.

export const LIKENESS_LINE = "Keep the person's face and features exactly as in the reference photo.";

export const PHOTO_USE_LABEL = "How to use this photo";
export const INSPIRATION_OPTION = "Inspiration";
export const LIKENESS_OPTION = "Keep likeness (people)";
export const EXACT_OPTION = "Use exactly as-is (logos)";
export const CONSENT_LABEL = "I have this person's OK to use their photo";

export const SECOND_PERSON_MESSAGE =
  "This post can keep one person's likeness. Switch the other photo to Inspiration first.";
export const CONSENT_MESSAGE = "Check “I have this person's OK to use their photo” before this post can be made.";
export const PHOTO_REFUSED_MESSAGE =
  "The picture model wouldn't use this photo. Try a different photo or switch it to Inspiration.";
export const PHOTO_OVER_CEILING_MESSAGE =
  "These photos would cost more than this picture's price limit. Remove a photo and try again.";
export const PHOTO_FALLBACK_DROPPED =
  "The backup picture model can't use your photo, so this picture was made without it.";
export const PHOTO_MISSING_MESSAGE = "A reference photo couldn't be opened. Try again.";

const GPT_IMAGE = "openai/gpt-image-2.6-sunburst";
const MAI_IMAGE = "microsoft/mai-image-2.7";

// Measured simple pictures, 2026-12-04: MAI $0.0349, GPT Image $0.0412.
// MAI with four reference photos was about $0.066, under the $0.07 ceiling.
// Per photo: ($0.066 - $0.0349) / 4 = $0.007775. A further 25 percent on top
// of that measurement would put four photos over $0.07, so it is not added.
// GPT Image uses the same input reserve as an edit, $0.016 per photo.
const MEASURED_OUTPUT_MICROS: Record<string, number> = {
  [MAI_IMAGE]: 34_900,
  [GPT_IMAGE]: 41_200,
};
const PHOTO_MICROS: Record<string, number> = {
  [MAI_IMAGE]: 7_775,
  [GPT_IMAGE]: 16_000,
};
const SAFE_PHOTO_MICROS = 16_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

export type PhotoUse = "inspiration" | "likeness" | "exact";
export type PhotoContentType = "image/png" | "image/jpeg" | "image/webp";

export type ReferencePhoto = {
  id: string;
  path: string;
  fileName: string;
  contentType: PhotoContentType;
  use: PhotoUse;
  consent: boolean;
};

export type ReferenceImage = ReferencePhoto & { base64: string };

type UseUpdate = { id: string; use: PhotoUse; consent: boolean };

type Item = {
  kind: "image" | "link";
  label: string;
  id?: string;
  path?: string;
  contentType?: PhotoContentType;
  use?: PhotoUse;
  consent?: boolean;
};

export function modelAcceptsReferenceImages(modelId: string): boolean {
  return modelId === GPT_IMAGE || modelId === MAI_IMAGE;
}

// The amount reserved for one picture call that includes reference photos.
// Zero when there are no photos, so a normal picture keeps today's reserve.
export function referenceCallMicros(modelId: string, imageCount: number): number {
  if (!Number.isInteger(imageCount) || imageCount <= 0) return 0;
  const output = MEASURED_OUTPUT_MICROS[modelId] ?? 0;
  const perPhoto = PHOTO_MICROS[modelId] ?? SAFE_PHOTO_MICROS;
  return output + perPhoto * imageCount;
}

export function postPhotoProblem(photos: readonly { use?: string; consent?: boolean }[]): string {
  const likeness = photos.filter((photo) => photo.use === "likeness");
  if (likeness.length > 1) return SECOND_PERSON_MESSAGE;
  if (likeness.some((photo) => photo.consent !== true)) return CONSENT_MESSAGE;
  return "";
}

export function photosForModel<T extends { use?: string; consent?: boolean }>(photos: readonly T[]): T[] {
  return photos.filter((photo) => photo.use === "inspiration" || (photo.use === "likeness" && photo.consent === true));
}

export function withLikenessLine(prompt: string, include: boolean): string {
  if (!include || prompt.includes(LIKENESS_LINE)) return prompt;
  const mark = "Aspect ratio: ";
  const at = prompt.lastIndexOf(mark);
  if (at >= 0) {
    const body = prompt.slice(0, at).trim();
    const tail = prompt.slice(at);
    return body ? `${body} ${LIKENESS_LINE} ${tail}` : `${LIKENESS_LINE} ${tail}`;
  }
  const trimmed = prompt.trim();
  return trimmed ? `${trimmed} ${LIKENESS_LINE}` : LIKENESS_LINE;
}

export function photoUseName(use: string): string {
  if (use === "likeness") return "Keep likeness";
  if (use === "exact") return "Use exactly as-is";
  return "Inspiration";
}

export function photoSetupLine(photos: readonly { fileName: string; use: string }[]): string {
  if (photos.length === 0) return "";
  const parts = photos.map((photo) => `${photo.fileName} (${photoUseName(photo.use)})`);
  return `Photos used: ${parts.join(", ")}.`;
}

export function choosePhotoUse<T extends UseUpdate>(
  photos: readonly T[],
  id: string,
  use: PhotoUse,
  consent?: boolean,
): { photos: T[] } | { error: string } {
  const next = photos.map((photo) => {
    if (photo.id !== id) return photo;
    const chosen = use;
    return {
      ...photo,
      use: chosen,
      consent: chosen === "likeness" ? (consent ?? photo.consent) : false,
    };
  });
  if (next.filter((photo) => photo.use === "likeness").length > 1) return { error: SECOND_PERSON_MESSAGE };
  return { photos: next };
}

export function applyPhotoUses<T extends Item>(
  items: readonly T[],
  uses: readonly UseUpdate[] | undefined,
): { items: T[] } | { error: string } {
  if (!uses) return { items: items.map((item) => ({ ...item })) };
  const next = items.map((item) => {
    if (item.kind !== "image" || !item.id) return { ...item };
    const chosen = uses.find((use) => use.id === item.id);
    if (!chosen) return { ...item };
    if (chosen.use === "likeness") return { ...item, use: "likeness" as const, consent: chosen.consent === true };
    if (chosen.use === "exact") return { ...item, use: "exact" as const, consent: false };
    return { ...item, use: "inspiration" as const, consent: false };
  });
  if (next.filter((item) => item.kind === "image" && item.use === "likeness").length > 1) {
    return { error: SECOND_PERSON_MESSAGE };
  }
  return { items: next };
}

function contentTypeOf(value: unknown): PhotoContentType | null {
  if (value === "image/png" || value === "image/jpeg" || value === "image/webp") return value;
  return null;
}

function photoUseOf(value: unknown): PhotoUse | null {
  if (value === "inspiration" || value === "likeness" || value === "exact") return value;
  return null;
}

export function referencePhotoFromParts(value: {
  id?: unknown;
  path?: unknown;
  fileName?: unknown;
  contentType?: unknown;
  use?: unknown;
  consent?: unknown;
}): ReferencePhoto | null {
  const id = typeof value.id === "string" && UUID.test(value.id) ? value.id : "";
  const path = typeof value.path === "string" ? value.path : "";
  const fileName = typeof value.fileName === "string" ? value.fileName.trim() : "";
  const contentType = contentTypeOf(value.contentType);
  const use = photoUseOf(value.use) ?? "inspiration";
  const parts = path.split("/");
  if (!id || !contentType || !fileName || fileName.length > 120 || parts.length !== 3) return null;
  if (!UUID.test(parts[0] ?? "") || !UUID.test(parts[1] ?? "") || !FILE_NAME.test(parts[2] ?? "")) return null;
  if (parts.some((part) => part === "." || part === "..")) return null;
  return {
    id,
    path,
    fileName,
    contentType,
    use,
    consent: use === "likeness" && value.consent === true,
  };
}

export function referencePhotosFromBrief(items: readonly Item[]): ReferencePhoto[] {
  const photos: ReferencePhoto[] = [];
  for (const item of items) {
    if (item.kind !== "image") continue;
    const photo = referencePhotoFromParts({
      id: item.id,
      path: item.path,
      fileName: item.label,
      contentType: item.contentType,
      use: item.use,
      consent: item.consent,
    });
    if (photo) photos.push(photo);
  }
  return photos;
}

export function referencePhotosFromCalls(value: unknown): ReferencePhoto[] {
  if (!Array.isArray(value)) return [];
  const photos: ReferencePhoto[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const marker = (item as { referencePhotos?: unknown }).referencePhotos;
    if (!Array.isArray(marker)) continue;
    for (const entry of marker) {
      if (!entry || typeof entry !== "object") continue;
      const row = entry as Record<string, unknown>;
      const photo = referencePhotoFromParts({
        id: row.id,
        path: row.path,
        fileName: row.fileName,
        contentType: row.contentType,
        use: row.use,
        consent: row.consent,
      });
      if (photo) photos.push(photo);
    }
  }
  return photos;
}

export function callsWithReferencePhotos<T>(calls: readonly T[], photos: readonly ReferencePhoto[]): T[] | (T | { referencePhotos: ReferencePhoto[] })[] {
  if (photos.length === 0) return [...calls];
  const stored = photos.map((photo) => ({
    id: photo.id,
    path: photo.path,
    fileName: photo.fileName,
    contentType: photo.contentType,
    use: photo.use,
    consent: photo.consent === true,
  }));
  return [...calls, { referencePhotos: stored }];
}

export function attachReferenceImages<T extends { prompt: string }>(
  request: T,
  references: readonly ReferenceImage[] | undefined,
): T & { imageInput?: "reference"; images?: { mediaType: PhotoContentType; base64: string }[] } {
  const send = photosForModel(references ?? []);
  if (send.length === 0) return request;
  return {
    ...request,
    prompt: withLikenessLine(request.prompt, send.some((photo) => photo.use === "likeness")),
    imageInput: "reference",
    images: send.map((photo) => ({ mediaType: photo.contentType, base64: photo.base64 })),
  };
}

export function storedReferencePhotos(references: readonly ReferenceImage[] | undefined): ReferencePhoto[] {
  return photosForModel(references ?? []).map((photo) => ({
    id: photo.id,
    path: photo.path,
    fileName: photo.fileName,
    contentType: photo.contentType,
    use: photo.use,
    consent: photo.consent === true,
  }));
}
