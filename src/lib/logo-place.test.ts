import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { expect, test, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FINISHED_CACHE_CONTROL } from "@/lib/draft-image";
import { placementKey } from "@/lib/logo-placement";
import { saveLogoPlacements } from "@/lib/post-drafts";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherWorkspace = "99999999-9999-4999-8999-999999999999";
const draftId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const briefId = "11111111-1111-4111-8111-111111111111";
const postInputId = "33333333-3333-4333-8333-333333333333";
const logoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const laterId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const otherPictureId = "ffffffff-ffff-4fff-8fff-ffffffffffff";

const brief = {
  idea: {
    id: briefId,
    title: "Homemade gift",
    hook: "This year everyone's getting hot sauce.",
    why: "",
    source: "",
    remix: "",
  },
  inspiration: { note: "", items: [] },
  handles: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      name: "@dave.grows",
      platform: "Instagram",
      learnedStyle: "Short.",
      wordsToAvoid: [],
    },
  ],
  tones: ["Funny"],
  postType: "Single image",
  look: "Phone-camera style",
  goal: "",
  takeaway: "",
  mustInclude: "",
  callToAction: "",
  timing: "",
  angle: "A homemade gift.",
  keyMessage: "Hot sauce.",
  visualConcept: "A jar.",
  imagePrompt: "A glass jar of red sauce.",
  imageAspectRatio: "1:1",
  variations: 1,
};

function placement(filePath: string) {
  return {
    source: "library",
    logoId,
    photoId: "",
    name: "Garden mark",
    role: "main",
    filePath,
    corner: "bottom-right",
    sizePercent: 12,
    marginPercent: 3,
    x: 0.85,
    y: 0.8,
    width: 0.12,
    height: 0.12,
    lowContrast: false,
  };
}

async function png(width: number, height: number, color: { r: number; g: number; b: number }): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: color } })
      .png()
      .toBuffer(),
  );
}

test("moving logos redraws one version, spends nothing, and can be retried", async () => {
  const overlay = readFileSync(join(import.meta.dirname, "logo-overlay.ts"), "utf8");
  const placementSource = readFileSync(join(import.meta.dirname, "logo-placement.ts"), "utf8");
  const actions = readFileSync(join(import.meta.dirname, "../app/shape/actions.ts"), "utf8");
  expect(overlay).not.toContain("gateway");
  expect(overlay).not.toContain("openrouter");
  expect(overlay).not.toContain("reserve");
  expect(placementSource).not.toContain("gateway");
  const action = actions.slice(actions.indexOf("export async function placeLogosAction"));
  expect(action).toContain("saveLogoPlacements");
  expect(action.slice(0, action.indexOf("export async function", 10) === -1 ? undefined : action.indexOf("export async function", 10))).not.toContain(
    "generate(",
  );

  const clean = await png(160, 80, { r: 8, g: 8, b: 12 });
  const white = await png(40, 20, { r: 250, g: 250, b: 250 });
  const black = await png(40, 20, { r: 5, g: 5, b: 5 });
  const mainPath = `${workspaceId}/${logoId}/main.png`;
  const lightPath = `${workspaceId}/${logoId}/light.png`;
  const darkPath = `${workspaceId}/${logoId}/dark.png`;
  const cleanPath = `${workspaceId}/${draftId}/picture.png`;
  const laterPath = `${workspaceId}/${draftId}/${laterId}.png`;
  const files = new Map<string, Uint8Array>([
    [`post-draft-images:${cleanPath}`, clean],
    [`post-draft-images:${laterPath}`, clean],
    [`workspace-logos:${mainPath}`, black],
    [`workspace-logos:${lightPath}`, white],
    [`workspace-logos:${darkPath}`, black],
  ]);
  const stored = placement(mainPath);
  const key = placementKey(stored);
  const edits = [{ key, x: 0.62, y: 0.15, width: 0.2 }];
  const fetchSpy = vi.spyOn(globalThis, "fetch");

  const { client, trace, uploads, updates } = fakeClient({
    files,
    pictures: [
      {
        id: laterId,
        post_draft_id: draftId,
        image_path: laterPath,
        finished_image_path: `${workspaceId}/${draftId}/${laterId}-finished.png`,
        logo_placements: [{ ...stored, x: 0.1 }],
        logo_overlay_failed: false,
        created_at: "2026-12-07T00:00:00Z",
        calls: [],
        alt_text: "Later",
        alt_stale: false,
      },
      {
        id: otherPictureId,
        post_draft_id: draftId,
        image_path: `${workspaceId}/${draftId}/${otherPictureId}.png`,
        finished_image_path: null,
        logo_placements: [{ ...stored, x: 0.2 }],
        logo_overlay_failed: false,
        created_at: "2026-12-07T01:00:00Z",
        calls: [],
        alt_text: "",
        alt_stale: false,
      },
    ],
  });

  const moved = await saveLogoPlacements(client, { workspaceId, draftId, pictureId: "original", edits });
  expect(moved).toEqual({ error: null, saved: true });
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(trace.join("\n")).not.toContain("generations");
  expect(trace.join("\n")).not.toContain("workspace_monthly_spend");
  expect(trace).toContain(`eq:post_drafts:workspace_id=${workspaceId}`);
  expect(uploads).toHaveLength(1);
  expect(uploads[0]?.path).toBe(`${workspaceId}/${draftId}/picture-finished.png`);
  expect(uploads[0]?.path).not.toBe(cleanPath);
  expect(uploads[0]?.options.cacheControl).toBe(FINISHED_CACHE_CONTROL);
  expect(updates).toEqual([
    expect.objectContaining({
      table: "post_drafts",
      filters: expect.arrayContaining([`workspace_id=${workspaceId}`, `id=${draftId}`]),
    }),
  ]);
  expect(updates.some((update) => update.table === "post_draft_pictures")).toBe(false);
  const saved = updates[0]?.payload.logo_placements?.[0];
  expect(saved?.role).toBe("light");
  expect(saved?.x).toBeGreaterThan(0.5);
  expect(saved?.corner).toBe("bottom-right");
  expect(saved?.lowContrast).toBe(false);
  const pixels = await sharp(uploads[0]?.body).raw().toBuffer({ resolveWithObject: true });
  const logoX = Math.round((saved?.x ?? 0) * pixels.info.width) + 1;
  const logoY = Math.round((saved?.y ?? 0) * pixels.info.height) + 1;
  const index = (logoY * pixels.info.width + logoX) * pixels.info.channels;
  expect(pixels.data[index]).toBeGreaterThan(200);

  const again = await saveLogoPlacements(client, { workspaceId, draftId, pictureId: "original", edits });
  expect(again.saved).toBe(true);
  expect(uploads).toHaveLength(2);
  expect(Buffer.from(uploads[0]!.body).equals(Buffer.from(uploads[1]!.body))).toBe(true);

  const missing = await saveLogoPlacements(client, { workspaceId: otherWorkspace, draftId, pictureId: "original", edits });
  expect(missing).toEqual({ error: "That post isn't in this workspace.", saved: false });
  expect(uploads).toHaveLength(2);

  const stranger = await saveLogoPlacements(client, {
    workspaceId,
    draftId,
    pictureId: "original",
    edits: [{ key: placementKey({ source: "library", logoId: otherPictureId, photoId: "", corner: "top-left" }), x: 0.1, y: 0.1, width: 0.12 }],
  });
  expect(stranger.saved).toBe(false);
  expect(uploads).toHaveLength(2);

  const onLater = await saveLogoPlacements(client, { workspaceId, draftId, pictureId: laterId, edits });
  expect(onLater.saved).toBe(true);
  expect(uploads[2]?.path).toBe(`${workspaceId}/${draftId}/${laterId}-finished.png`);
  const laterUpdate = updates.find((update) => update.table === "post_draft_pictures");
  expect(laterUpdate?.filters).toContain(`id=${laterId}`);
  expect(laterUpdate?.filters).toContain(`post_draft_id=${draftId}`);
  expect(laterUpdate?.filters.join(" ")).not.toContain(otherPictureId);
  fetchSpy.mockRestore();
});

type PictureSeed = {
  id: string;
  post_draft_id: string;
  image_path: string;
  finished_image_path: string | null;
  logo_placements: unknown;
  logo_overlay_failed: boolean;
  created_at: string;
  calls: unknown[];
  alt_text: string;
  alt_stale: boolean;
};

function fakeClient(input: { files: Map<string, Uint8Array>; pictures: PictureSeed[] }) {
  const trace: string[] = [];
  const uploads: { bucket: string; path: string; body: Uint8Array; options: { cacheControl?: string; upsert?: boolean } }[] = [];
  const updates: {
    table: string;
    filters: string[];
    payload: { logo_placements?: { role?: string; x?: number; y?: number; corner?: string; lowContrast?: boolean }[] };
  }[] = [];
  const mainPath = `${workspaceId}/${logoId}/main.png`;
  const draftRow = {
    id: draftId,
    workspace_id: workspaceId,
    post_brief_id: briefId,
    post_input_id: postInputId,
    brief_version: 1,
    variant: 1,
    status: "ready",
    notice: "",
    image_path: `${workspaceId}/${draftId}/picture.png`,
    finished_image_path: `${workspaceId}/${draftId}/picture-finished.png`,
    logo_placements: [placement(mainPath)],
    logo_overlay_failed: false,
    calls: [],
  };
  function result(state: { table: string; op: string; filters: string[]; payload: unknown }) {
    if (state.table === "generations" || state.table === "workspace_monthly_spend") {
      throw new Error(`spend path touched ${state.table}`);
    }
    if (state.op === "update") {
      updates.push({
        table: state.table,
        filters: state.filters,
        payload: state.payload as {
          logo_placements?: { role?: string; x?: number; y?: number; corner?: string; lowContrast?: boolean }[];
        },
      });
      const id = state.filters.find((filter) => filter.startsWith("id="))?.slice(3) ?? draftId;
      return { data: [{ id }], error: null };
    }
    if (state.table === "post_drafts") {
      const workspace = state.filters.find((filter) => filter.startsWith("workspace_id="))?.slice("workspace_id=".length);
      if (workspace !== workspaceId) return { data: null, error: null };
      return { data: draftRow, error: null };
    }
    if (state.table === "post_brief_versions") return { data: { workspace_id: workspaceId, post_brief_id: briefId, version: 1, body: brief }, error: null };
    if (state.table === "post_draft_pictures") return { data: input.pictures, error: null };
    if (state.table === "workspace_logos") {
      return { data: [{ id: logoId, workspace_id: workspaceId, name: "Garden mark", created_at: "2026-12-07T00:00:00Z" }], error: null };
    }
    if (state.table === "workspace_logo_files") {
      return {
        data: (["main", "light", "dark"] as const).map((role, index) => ({
          id: `12121212-1212-4121-8121-12121212121${index}`,
          workspace_id: workspaceId,
          logo_id: logoId,
          role,
          path: `${workspaceId}/${logoId}/${role}.png`,
          size_bytes: 100,
          width_px: 40,
          height_px: 20,
        })),
        error: null,
      };
    }
    throw new Error(`unexpected table ${state.table}`);
  }
  function query(table: string) {
    const state = { table, op: "select", filters: [] as string[], payload: undefined as unknown };
    const api = {
      select() {
        if (state.op !== "update") state.op = "select";
        return api;
      },
      update(payload: unknown) {
        state.op = "update";
        state.payload = payload;
        return api;
      },
      insert() {
        throw new Error(`insert ${table}`);
      },
      delete() {
        throw new Error(`delete ${table}`);
      },
      eq(column: string, value: unknown) {
        state.filters.push(`${column}=${String(value)}`);
        trace.push(`eq:${table}:${column}=${String(value)}`);
        return api;
      },
      in() {
        return api;
      },
      order() {
        return api;
      },
      maybeSingle() {
        return Promise.resolve(result(state));
      },
      then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
        return Promise.resolve(result(state)).then(onFulfilled, onRejected);
      },
    };
    return api;
  }
  const client = {
    from(table: string) {
      trace.push(`from:${table}`);
      if (table === "generations" || table === "workspace_monthly_spend") throw new Error(`spend path touched ${table}`);
      return query(table);
    },
    storage: {
      from(bucket: string) {
        return {
          async download(path: string) {
            trace.push(`download:${bucket}:${path}`);
            const bytes = input.files.get(`${bucket}:${path}`);
            if (!bytes) return { data: null, error: { message: "missing" } };
            const copy = bytes.slice();
            return { data: { arrayBuffer: async () => copy.buffer }, error: null };
          },
          async upload(path: string, body: Uint8Array, options: { cacheControl?: string; upsert?: boolean }) {
            trace.push(`upload:${bucket}:${path}`);
            const copy = Uint8Array.from(body);
            uploads.push({ bucket, path, body: copy, options });
            input.files.set(`${bucket}:${path}`, copy);
            return { data: { path }, error: null };
          },
        };
      },
    },
  } as unknown as SupabaseClient;
  return { client, trace, uploads, updates };
}
