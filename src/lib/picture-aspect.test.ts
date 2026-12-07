import { expect, test } from "vitest";
import { parseCreativeBrief } from "@/lib/brief-schema";
import { pictureAspectRatio } from "@/lib/platform-norms";

const idea = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Homemade gift",
  hook: "This year everyone's getting hot sauce.",
  why: "",
  source: "",
  remix: "",
};

function brief(patch: { platform?: string; postType?: string; imageAspectRatio?: string; handles?: { platform: string }[] } = {}) {
  const handles = patch.handles ?? [{ platform: patch.platform ?? "Instagram" }];
  return parseCreativeBrief({
    idea,
    inspiration: { note: "", items: [] },
    handles: handles.map((handle, index) => ({
      id: `22222222-2222-4222-8222-22222222222${index}`,
      name: "@dave",
      platform: handle.platform,
      learnedStyle: "Short.",
      wordsToAvoid: [],
    })),
    tones: ["Funny"],
    postType: patch.postType ?? "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "",
    mustInclude: "",
    callToAction: "",
    timing: "",
    variations: 1,
    ...(patch.imageAspectRatio ? { imageAspectRatio: patch.imageAspectRatio } : {}),
  });
}

test("an older brief uses the first handle and the post type, and a saved shape wins", () => {
  const older = brief();
  expect(older?.imageAspectRatio).toBe("");
  expect(pictureAspectRatio(older ?? { handles: [], postType: "" })).toBe("4:5");

  const xSingle = brief({ platform: "X" });
  expect(pictureAspectRatio(xSingle ?? {})).toBe("16:9");
  expect(pictureAspectRatio(brief({ platform: "X", postType: "Meme" }) ?? {})).toBe("1:1");
  expect(pictureAspectRatio(brief({ platform: "X", postType: "Quote or stat card" }) ?? {})).toBe("1:1");
  expect(pictureAspectRatio(brief({ platform: "X", postType: "Text post" }) ?? {})).toBe("16:9");
  expect(pictureAspectRatio(brief({ platform: "X", postType: "Pin" }) ?? {})).toBe("16:9");

  const multi = brief({ handles: [{ platform: "X" }, { platform: "Instagram" }] });
  expect(pictureAspectRatio(multi ?? {})).toBe("16:9");
  const flipped = brief({ handles: [{ platform: "Instagram" }, { platform: "X" }] });
  expect(pictureAspectRatio(flipped ?? {})).toBe("4:5");

  const chosen = brief({ platform: "X", imageAspectRatio: "1:1" });
  expect(chosen?.imageAspectRatio).toBe("1:1");
  expect(pictureAspectRatio(chosen ?? {})).toBe("1:1");
  expect(pictureAspectRatio(brief({ platform: "X", imageAspectRatio: "21:9" }) ?? {})).toBe("16:9");
  expect(pictureAspectRatio({ handles: [], postType: "Single image" })).toBe("1:1");
});
