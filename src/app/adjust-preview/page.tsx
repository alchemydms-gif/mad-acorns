import { connection } from "next/server";
import { notFound } from "next/navigation";
import sharp from "sharp";
import { DraftScreen } from "@/components/draft-screen";
import { drawTextOnImage } from "@/lib/picture-text-draw";
import { newTextLayer } from "@/lib/picture-text";
import { renderAdjustedPhoto } from "@/lib/photo-adjust-render";
import { identityAdjustments, type PhotoAdjustments } from "@/lib/photo-adjust";
import type { DraftView } from "@/lib/post-view";

export const instant = false;

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

// A fixture screen for the adjust tests. It is not linked from the app.
// Production and a normal dev server do not serve it.
export default async function AdjustPreviewPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await connection();
  if (process.env.MAD_ACORNS_POST_FIXTURE !== "1" || process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const saved = params.view === "saved";
  const source = await samplePhoto();
  const adjustments: PhotoAdjustments = saved
    ? { crop: { x: 0.15, y: 0.1, width: 0.7, height: 0.8 }, rotation: 90, brightness: 20 }
    : { crop: { x: 0.12, y: 0.08, width: 0.76, height: 0.84 }, rotation: 0, brightness: 15 };
  const sourceUrl = `data:image/jpeg;base64,${Buffer.from(source).toString("base64")}`;
  let pictureUrl = sourceUrl;
  if (saved) {
    const rendered = await renderAdjustedPhoto(source, adjustments);
    if (!rendered.ok) notFound();
    const text = { ...newTextLayer("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), text: "Garden", color: "#ffffff", outline: true };
    const painted = await drawTextOnImage({ base: rendered.bytes, contentType: "image/jpeg", layers: [text] });
    const bytes = painted.ok ? painted.bytes : rendered.bytes;
    pictureUrl = `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`;
  }
  const view: DraftView = {
    draftId: "",
    hook: "The tomatoes are ready.",
    notice: "",
    canFinish: false,
    pictureNote: "",
    captionRedoLabel: "Redo caption · up to $0.05",
    imageRedoLabel: null,
    notesEditLabel: null,
    preciseEditLabel: null,
    redoBothLabel: "Redo both",
    altRewriteLabel: "Rewrite alt text",
    variants: [
      {
        draftId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        variant: 1,
        label: "Version A",
        status: "ready",
        hasImage: true,
        imageUrl: pictureUrl,
        ratio: saved ? "4:5" : "3:2",
        imagePrompts: [],
        chosenPictureId: null,
        captionAhead: false,
        pictures: [
          {
            id: "original",
            imageUrl: pictureUrl,
            cleanImageUrl: saved ? sourceUrl : pictureUrl,
            modelId: "",
            prompts: [],
            switchNote: "",
            versionNote: "",
            photoNote: "",
            altText: "Ripe red tomatoes in a backyard garden bed.",
            altStale: false,
            source: "user_photo",
            adjustments: saved ? adjustments : { ...identityAdjustments(), ...adjustments },
            adjustBaseUrl: sourceUrl,
            textLayers: [],
          },
        ],
        captions: [
          {
            handleId: "22222222-2222-4222-8222-222222222222",
            handleName: "@dave.grows",
            platform: "Instagram",
            caption: "The backyard tomatoes are ready to bottle.",
            hashtags: ["#fromthephoto"],
            altText: "Ripe red tomatoes in a backyard garden bed.",
            limit: 2200,
            prompts: [],
          },
        ],
      },
    ],
  };
  return <DraftScreen workspaceId={workspaceId} view={view} openAdjust={!saved} />;
}

async function samplePhoto(): Promise<Uint8Array> {
  const sky = await sharp({ create: { width: 900, height: 280, channels: 3, background: { r: 126, g: 176, b: 214 } } })
    .jpeg()
    .toBuffer();
  const bed = await sharp({ create: { width: 900, height: 320, channels: 3, background: { r: 72, g: 122, b: 58 } } })
    .jpeg()
    .toBuffer();
  const fruit = await sharp({ create: { width: 220, height: 160, channels: 3, background: { r: 196, g: 48, b: 36 } } })
    .jpeg()
    .toBuffer();
  return new Uint8Array(
    await sharp({ create: { width: 900, height: 600, channels: 3, background: { r: 214, g: 196, b: 150 } } })
      .composite([
        { input: sky, left: 0, top: 0 },
        { input: bed, left: 0, top: 280 },
        { input: fruit, left: 340, top: 300 },
      ])
      .jpeg()
      .toBuffer(),
  );
}
