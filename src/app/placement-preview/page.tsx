import { connection } from "next/server";
import { notFound } from "next/navigation";
import sharp from "sharp";
import { DraftScreen } from "@/components/draft-screen";
import { placementKey } from "@/lib/logo-placement";
import type { DraftView } from "@/lib/post-view";

export const instant = false;

// A fixture screen for the placement tests. It is not linked from the app.
// Production and a normal dev server do not serve it.
export default async function PlacementPreviewPage() {
  await connection();
  if (process.env.MAD_ACORNS_POST_FIXTURE !== "1" || process.env.NODE_ENV === "production") notFound();
  const jar = await sharp({
    create: { width: 220, height: 300, channels: 3, background: { r: 154, g: 62, b: 48 } },
  })
    .png()
    .toBuffer();
  const picture = await sharp({
    create: { width: 800, height: 1000, channels: 3, background: { r: 214, g: 228, b: 204 } },
  })
    .composite([{ input: jar, left: 290, top: 360 }])
    .png()
    .toBuffer();
  const logo = await sharp({
    create: { width: 240, height: 240, channels: 4, background: { r: 45, g: 106, b: 62, alpha: 1 } },
  })
    .png()
    .toBuffer();
  const pictureUrl = `data:image/png;base64,${picture.toString("base64")}`;
  const logoUrl = `data:image/png;base64,${logo.toString("base64")}`;
  const view: DraftView = {
    draftId: "",
    hook: "This year everyone's getting hot sauce.",
    notice: "",
    canFinish: false,
    pictureNote: "",
    captionRedoLabel: null,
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
        ratio: "4:5",
        imagePrompts: [],
        chosenPictureId: null,
        captionAhead: false,
        pictures: [
          {
            id: "original",
            imageUrl: pictureUrl,
            cleanImageUrl: pictureUrl,
            modelId: "",
            prompts: [],
            switchNote: "",
            versionNote: "",
            photoNote: "",
            altText: "A jar of red sauce on a green cloth.",
            altStale: false,
            logos: [
              {
                key: placementKey({
                  source: "library",
                  logoId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
                  photoId: "",
                  corner: "bottom-right",
                }),
                name: "Garden mark",
                corner: "bottom-right",
                sizePercent: 18,
                marginPercent: 4,
                x: 0.78,
                y: 0.8,
                width: 0.18,
                height: 0.144,
                imageUrl: logoUrl,
                lowContrast: false,
              },
            ],
          },
        ],
        captions: [
          {
            handleId: "22222222-2222-4222-8222-222222222222",
            handleName: "@dave.grows",
            platform: "Instagram",
            caption: "Wear gloves when you bottle the hot sauce.",
            hashtags: ["#hotsauce"],
            altText: "A jar of red sauce on a green cloth.",
            limit: 2200,
            prompts: [],
          },
        ],
      },
    ],
  };
  return <DraftScreen workspaceId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" view={view} openPlacement />;
}
