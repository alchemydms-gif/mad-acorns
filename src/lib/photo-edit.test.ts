import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { generate, type GenerateRequest } from "@/lib/ai/gateway";
import { parseCreativeBrief } from "@/lib/brief-schema";
import { editDraftById, imagePathOnDraft, restoreOriginalPhoto } from "@/lib/post-drafts";
import { newTextLayer } from "@/lib/picture-text";
import { ORIGINAL_BUCKET } from "@/lib/user-photo";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const briefId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const postInputId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const draftId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const otherDraftId = "99999999-9999-4999-8999-999999999999";
const handleId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const logoId = "12121212-1212-4121-8121-121212121212";
const textId = "13131313-1313-4131-8131-131313131313";

const cleanPath = `${workspaceId}/${draftId}/picture.jpg`;
const finishedPath = `${workspaceId}/${draftId}/picture-finished.jpg`;
const originalPath = `${workspaceId}/${postInputId}/acdeacde-acde-4acd-8acd-acdeacdeacde.jpg`;
const foreignPath = `${workspaceId}/${otherDraftId}/picture.jpg`;

const adjustments = { crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.6 }, rotation: 90 as const, brightness: 20 };
const captionText = "The backyard tomatoes are ready to bottle.";
const captionAlt = "Ripe red tomatoes in a backyard garden bed.";
const line = { ...newTextLayer(textId), text: "Garden line" };
const logo = {
  source: "library",
  logoId,
  photoId: "",
  name: "Garden mark",
  role: "main",
  filePath: `${workspaceId}/logos/mark.png`,
  corner: "bottom-right",
  sizePercent: 12,
  marginPercent: 3,
  x: 0.7,
  y: 0.7,
  width: 0.12,
  height: 0.12,
  lowContrast: false,
};

type ModelRow = {
  asset_type: string;
  quality_tier: string;
  model_id: string;
  max_cost_usd: string;
  max_output_tokens: number;
  max_prompt_usd_per_million: string;
  max_completion_usd_per_million: string;
  max_image_usd: string;
  enabled: boolean;
  request_api?: string;
  image_resolution?: string | null;
  image_quality?: string | null;
  image_aspect_ratio?: string | null;
  fallback_quality_tier?: string | null;
};

const fluxRow: ModelRow = {
  asset_type: "image",
  quality_tier: "draft",
  model_id: "black-forest-labs/flux-3-1-image",
  max_cost_usd: "0.050000",
  max_output_tokens: 1,
  max_prompt_usd_per_million: "0",
  max_completion_usd_per_million: "0",
  max_image_usd: "0.050000",
  enabled: true,
  request_api: "images",
  image_resolution: "1K",
  image_quality: "low",
  image_aspect_ratio: null,
  fallback_quality_tier: null,
};

const gptRow: ModelRow = {
  ...fluxRow,
  quality_tier: "best",
  model_id: "openai/gpt-image-2.6-sunburst",
  max_cost_usd: "0.150000",
  max_image_usd: "0.150000",
  image_resolution: null,
  image_quality: "high",
  fallback_quality_tier: "standard",
};

const textRow: ModelRow = {
  asset_type: "text",
  quality_tier: "draft",
  model_id: "example/alt-text",
  max_cost_usd: "1.000000",
  max_output_tokens: 100,
  max_prompt_usd_per_million: "1.000000",
  max_completion_usd_per_million: "1.000000",
  max_image_usd: "0",
  enabled: true,
  request_api: "chat",
};

function briefBody() {
  return {
    idea: {
      id: "11111111-1111-4111-8111-111111111112",
      title: "Homemade gift",
      hook: "This year everyone's getting hot sauce.",
      why: "Timely.",
      source: "From the season",
      remix: "",
    },
    inspiration: { note: "", items: [] },
    handles: [
      {
        id: handleId,
        name: "@dave.grows",
        platform: "Instagram",
        learnedStyle: "Short and jokey.",
        wordsToAvoid: [],
      },
    ],
    tones: ["Funny"],
    postType: "Single image",
    look: "Phone-camera style",
    goal: "",
    takeaway: "Wear gloves.",
    mustInclude: "",
    callToAction: "",
    timing: "",
    angle: "A homemade gift feels personal.",
    keyMessage: "Homemade hot sauce beats a store gift.",
    visualConcept: "A jar of red sauce on a wooden table.",
    imagePrompt: "A glass jar of red sauce on a wooden table.",
    variations: 1,
    logos: [],
  };
}

function chain(result: { data: unknown; error: { message: string } | null }) {
  const builder = {
    eq() {
      return builder;
    },
    in() {
      return builder;
    },
    order() {
      return builder;
    },
    select() {
      return Promise.resolve(result);
    },
    maybeSingle() {
      return Promise.resolve(result);
    },
    single() {
      return Promise.resolve(result);
    },
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return builder;
}

function moneyMicros(value: unknown): number {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  const negative = text.startsWith("-");
  const [whole, fraction = ""] = text.replace("-", "").split(".");
  const digits = (fraction + "000000").slice(0, 6);
  return (negative ? -1 : 1) * (Number(whole) * 1_000_000 + Number(digits));
}

function gateway(options: { fail: boolean }) {
  const requests: { url: string; body: string }[] = [];
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  let spendIndex = 0;
  const catalog = [fluxRow, gptRow, textRow];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? init.body : "";
    requests.push({ url: String(url), body });
    if (options.fail) {
      return Response.json({ error: { message: "provider down" } }, { status: 500 });
    }
    if (String(url).includes("/images")) {
      return Response.json(
        {
          created: 1748372400,
          data: [{ b64_json: outputPng, media_type: "image/png" }],
          usage: { prompt_tokens: 4, completion_tokens: 10, cost: 0.008 },
        },
        { status: 200, headers: { "X-Generation-Id": "gen-photoeditflux01" } },
      );
    }
    return Response.json({
      id: "gen-photoalttext01",
      choices: [{ message: { content: "A greener crop of the same garden." } }],
      usage: { prompt_tokens: 20, completion_tokens: 12, cost: 0.001 },
    });
  }) as typeof fetch;

  const supabase = {
    from(table: string) {
      if (table === "model_configs") {
        const filters: Record<string, string | boolean> = {};
        const filter = {
          eq(column: string, value: string | boolean) {
            filters[column] = value;
            return filter;
          },
          maybeSingle() {
            const match =
              catalog.find(
                (row) =>
                  row.asset_type === filters.asset_type &&
                  row.quality_tier === filters.quality_tier &&
                  row.enabled === true,
              ) ?? null;
            return Promise.resolve({ data: match, error: null });
          },
        };
        return { select: () => filter };
      }
      if (table === "workspace_monthly_spend") throw new Error("cap check must use reserve_spend");
      if (table === "generations") {
        return {
          insert() {
            return { select: () => chain({ data: { id: "gen-row" }, error: null }) };
          },
        };
      }
      throw new Error(`unexpected gateway table ${table}`);
    },
    rpc(name: string, args: Record<string, unknown> = {}) {
      rpcCalls.push({ name, args });
      if (name === "settle_spend" || name === "release_spend") {
        return Promise.resolve({ data: { ok: true, code: name === "settle_spend" ? "settled" : "released" }, error: null });
      }
      if (name !== "reserve_spend") return Promise.resolve({ data: null, error: { message: name } });
      spendIndex += 1;
      const ceiling = moneyMicros(args.p_ceiling_usd);
      if (ceiling <= 0 || ceiling > 10_000_000) {
        return Promise.resolve({ data: { ok: false, code: "cap", cap_usd: "10", spent_usd: "0", held_usd: "0", ceiling_usd: args.p_ceiling_usd }, error: null });
      }
      return Promise.resolve({
        data: { ok: true, hold_id: `hold-${spendIndex}`, code: "reserved", cap_usd: "10.000000", spent_usd: "0.000000", held_usd: "0.000000", ceiling_usd: args.p_ceiling_usd },
        error: null,
      });
    },
  } as unknown as SupabaseClient;

  return { deps: { supabase, fetchImpl, apiKey: "unit-test-openrouter-key" }, requests, rpcCalls };
}

let outputPng = "";
let originalBytes = new Uint8Array();
let cleanBytes = new Uint8Array();
let finishedBytes = new Uint8Array();
let foreignBytes = new Uint8Array();

async function photos() {
  if (outputPng) return;
  originalBytes = new Uint8Array(await sharp({ create: { width: 30, height: 20, channels: 3, background: { r: 200, g: 20, b: 20 } } }).jpeg().toBuffer());
  cleanBytes = new Uint8Array(await sharp({ create: { width: 18, height: 12, channels: 3, background: { r: 20, g: 160, b: 40 } } }).jpeg().toBuffer());
  finishedBytes = new Uint8Array(
    await sharp({ create: { width: 18, height: 12, channels: 3, background: { r: 20, g: 40, b: 180 } } })
      .composite([{ input: await sharp({ create: { width: 6, height: 4, channels: 3, background: "white" } }).png().toBuffer(), left: 2, top: 2 }])
      .jpeg()
      .toBuffer(),
  );
  foreignBytes = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 10, g: 10, b: 10 } } }).jpeg().toBuffer());
  outputPng = Buffer.from(
    await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 240, g: 220, b: 40 } } }).png().toBuffer(),
  ).toString("base64");
}

function photoClient(imagePath = cleanPath) {
  const draft: Record<string, unknown> = {
    id: draftId,
    workspace_id: workspaceId,
    post_brief_id: briefId,
    post_input_id: postInputId,
    brief_version: 1,
    variant: 1,
    status: "ready",
    notice: "",
    image_path: imagePath,
    finished_image_path: finishedPath,
    logo_placements: [logo],
    logo_overlay_failed: false,
    text_layers: [line],
    photo_adjustments: adjustments,
    calls: [],
    chosen_picture_kind: "unset",
    chosen_picture_id: null,
    picture_source: "user_photo",
    original_bucket: ORIGINAL_BUCKET,
    original_image_path: originalPath,
  };
  const pictures: Record<string, unknown>[] = [];
  const updates: { table: string; row: Record<string, unknown> }[] = [];
  const downloads: { bucket: string; path: string }[] = [];
  const uploads: { bucket: string; path: string; bytes: Uint8Array }[] = [];
  const files = new Map<string, Uint8Array>([
    [`${ORIGINAL_BUCKET}\0${originalPath}`, originalBytes],
    [`post-draft-images\0${cleanPath}`, cleanBytes],
    [`post-draft-images\0${finishedPath}`, finishedBytes],
    [`post-draft-images\0${foreignPath}`, foreignBytes],
  ]);
  const caption = {
    id: "14141414-1414-4141-8141-141414141414",
    post_draft_id: draftId,
    handle_id: handleId,
    handle_name: "@dave.grows",
    platform: "Instagram",
    caption: captionText,
    hashtags: ["#fromthephoto"],
    alt_text: captionAlt,
    calls: [],
  };

  const supabase = {
    from(table: string) {
      if (table === "model_configs") {
        const filters: Record<string, string | boolean> = {};
        const filter = {
          eq(column: string, value: string | boolean) {
            filters[column] = value;
            return filter;
          },
          maybeSingle() {
            const match =
              [fluxRow, gptRow, textRow].find(
                (row) => row.asset_type === filters.asset_type && row.quality_tier === filters.quality_tier,
              ) ?? null;
            return Promise.resolve({ data: match, error: null });
          },
        };
        return { select: () => filter };
      }
      if (table === "workspace_logos" || table === "workspace_logo_files") {
        throw new Error("logos are not loaded for this edit");
      }
      return {
        select() {
          if (table === "post_drafts") return chain({ data: draft, error: null });
          if (table === "post_brief_versions") {
            return chain({
              data: { workspace_id: workspaceId, post_brief_id: briefId, version: 1, body: briefBody() },
              error: null,
            });
          }
          if (table === "post_draft_pictures") return chain({ data: pictures, error: null });
          if (table === "post_draft_captions") return chain({ data: [caption], error: null });
          if (table === "post_draft_caption_takes") return chain({ data: [], error: null });
          throw new Error(`unexpected read ${table}`);
        },
        insert(row: Record<string, unknown>) {
          if (table === "post_draft_pictures") pictures.push(row);
          else throw new Error(`unexpected insert ${table}`);
          return chain({ data: [{ id: row.id }], error: null });
        },
        update(row: Record<string, unknown>) {
          updates.push({ table, row });
          if (table === "post_drafts") Object.assign(draft, row);
          return chain({ data: [{ id: draftId }], error: null });
        },
      };
    },
    storage: {
      from(bucket: string) {
        return {
          async download(path: string) {
            downloads.push({ bucket, path });
            const bytes = files.get(`${bucket}\0${path}`);
            if (!bytes) return { data: null, error: { message: "missing" } };
            const copy = Uint8Array.from(bytes);
            return { data: { arrayBuffer: async () => copy.buffer }, error: null };
          },
          async upload(path: string, body: Uint8Array) {
            const bytes = Uint8Array.from(body);
            uploads.push({ bucket, path, bytes });
            files.set(`${bucket}\0${path}`, bytes);
            return { error: null };
          },
          async remove() {
            return { error: null };
          },
        };
      },
    },
  } as unknown as SupabaseClient;

  return { supabase, draft, pictures, updates, downloads, uploads, files, caption };
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

test("an edit only accepts a file stored on this draft", () => {
  expect(imagePathOnDraft(workspaceId, draftId, cleanPath)).toBe(true);
  expect(imagePathOnDraft(workspaceId, draftId, foreignPath)).toBe(false);
  expect(imagePathOnDraft(workspaceId, draftId, `${workspaceId}/${draftId}/../picture.jpg`)).toBe(false);
  expect(parseCreativeBrief(briefBody())?.logos).toEqual([]);
});

test("a notes edit on a photo sends the clean adjusted file, settles the hold, and keeps the original", async () => {
  await photos();
  const quiet = ["log", "info", "warn", "error", "debug"].map((method) => vi.spyOn(console, method as "log").mockImplementation(() => {}));
  try {
    const store = photoClient();
    const calls = gateway({ fail: false });
    const clean64 = Buffer.from(cleanBytes).toString("base64");
    const finished64 = Buffer.from(finishedBytes).toString("base64");
    const original64 = Buffer.from(originalBytes).toString("base64");
    const edited = await editDraftById(store.supabase, {
      workspaceId,
      userId,
      draftId,
      pictureId: "original",
      note: "make the leaves brighter",
      mode: "notes",
      generateImpl: (request: GenerateRequest) => generate(request, calls.deps),
    });
    expect(edited.saved).toBe(true);
    expect(calls.rpcCalls.map((call) => call.name)).toEqual(["reserve_spend", "settle_spend", "reserve_spend", "settle_spend"]);
    expect(calls.rpcCalls[0]?.args.p_kind).toBe("image_edit");
    expect(calls.requests[0]?.url).toContain("/images");
    expect(calls.requests[0]?.body).toContain(clean64);
    expect(calls.requests[0]?.body).not.toContain(finished64);
    expect(calls.requests[0]?.body).not.toContain(original64);
    expect(calls.requests[0]?.body).toContain("make the leaves brighter");
    expect(calls.requests[0]?.body).toContain("black-forest-labs/flux-3-1-image");
    expect(calls.requests.some((request) => request.body.includes("mai-image"))).toBe(false);
    expect(store.downloads.map((item) => `${item.bucket}:${item.path}`)).toEqual([`post-draft-images:${cleanPath}`]);
    expect(store.pictures).toHaveLength(1);
    expect(store.pictures[0]?.picture_source).toBe("ai");
    expect(store.pictures[0]?.alt_text).toBe("A greener crop of the same garden.");
    expect(store.pictures[0]?.photo_adjustments).toEqual(adjustments);
    expect(JSON.stringify(store.pictures[0]?.text_layers)).toContain("Garden line");
    expect(JSON.stringify(store.pictures[0]?.logo_placements)).toContain("Garden mark");
    expect(store.pictures[0]?.image_path).not.toBe(cleanPath);
    expect(store.pictures[0]?.image_path).not.toBe(originalPath);
    const cleanUpload = store.uploads.find((item) => item.path === store.pictures[0]?.image_path);
    expect(cleanUpload?.bucket).toBe("post-draft-images");
    expect(Buffer.from(cleanUpload?.bytes ?? []).toString("base64")).toBe(outputPng);
    expect(store.uploads.some((item) => item.bucket === ORIGINAL_BUCKET)).toBe(false);
    expect(store.uploads.some((item) => item.path === cleanPath || item.path === originalPath)).toBe(false);
    expect(sameBytes(store.files.get(`${ORIGINAL_BUCKET}\0${originalPath}`) ?? new Uint8Array(), originalBytes)).toBe(true);
    expect(sameBytes(store.files.get(`post-draft-images\0${cleanPath}`) ?? new Uint8Array(), cleanBytes)).toBe(true);
    expect(store.caption.caption).toBe(captionText);
    expect(store.caption.alt_text).toBe(captionAlt);
    expect(store.updates.every((update) => update.table !== "post_draft_captions")).toBe(true);

    const beforeRestore = calls.rpcCalls.length;
    const uploadsBefore = store.uploads.length;
    const restored = await restoreOriginalPhoto(store.supabase, { workspaceId, draftId });
    expect(restored.error).toBeNull();
    expect(calls.rpcCalls).toHaveLength(beforeRestore);
    expect(store.uploads).toHaveLength(uploadsBefore);
    expect(store.draft.chosen_picture_kind).toBe("original");
    expect(store.draft.chosen_picture_id).toBeNull();
    expect(store.draft.text_layers).toEqual([line]);
    expect(store.draft.logo_placements).toEqual([logo]);
    expect(store.draft.photo_adjustments).toEqual(adjustments);
    expect(store.pictures).toHaveLength(1);
    expect(sameBytes(store.files.get(`${ORIGINAL_BUCKET}\0${originalPath}`) ?? new Uint8Array(), originalBytes)).toBe(true);
    const choice = store.updates.at(-1)?.row;
    expect(choice).toEqual({ chosen_picture_kind: "original", chosen_picture_id: null });
  } finally {
    for (const spy of quiet) spy.mockRestore();
  }
});

test("a failed photo edit releases the hold and leaves the original file alone", async () => {
  await photos();
  const quiet = ["log", "info", "warn", "error", "debug"].map((method) => vi.spyOn(console, method as "log").mockImplementation(() => {}));
  try {
    const store = photoClient();
    const calls = gateway({ fail: true });
    const failed = await editDraftById(store.supabase, {
      workspaceId,
      userId,
      draftId,
      pictureId: "original",
      note: "make the leaves brighter",
      mode: "precise",
      generateImpl: (request: GenerateRequest) => generate(request, calls.deps),
    });
    expect(failed.saved).toBe(false);
    expect(calls.rpcCalls.map((call) => call.name)).toEqual(["reserve_spend", "release_spend"]);
    expect(calls.rpcCalls.some((call) => call.name === "settle_spend")).toBe(false);
    expect(store.pictures).toHaveLength(0);
    expect(store.uploads).toHaveLength(0);
    expect(store.caption.caption).toBe(captionText);
    expect(sameBytes(store.files.get(`${ORIGINAL_BUCKET}\0${originalPath}`) ?? new Uint8Array(), originalBytes)).toBe(true);
    expect(sameBytes(store.files.get(`post-draft-images\0${cleanPath}`) ?? new Uint8Array(), cleanBytes)).toBe(true);
    const early = await restoreOriginalPhoto(store.supabase, { workspaceId, draftId });
    expect(early.error).toMatch(/no edited version/i);
    expect(store.draft.chosen_picture_kind).toBe("unset");
  } finally {
    for (const spy of quiet) spy.mockRestore();
  }
});

test("a photo edit refuses another draft's file and does not call the model", async () => {
  await photos();
  const store = photoClient(foreignPath);
  let called = false;
  const refused = await editDraftById(store.supabase, {
    workspaceId,
    userId,
    draftId,
    pictureId: "original",
    note: "make the leaves brighter",
    mode: "notes",
    generateImpl: async () => {
      called = true;
      throw new Error("the model must not be called");
    },
  });
  expect(refused.saved).toBe(false);
  expect(called).toBe(false);
  expect(store.downloads).toHaveLength(0);
  expect(store.uploads).toHaveLength(0);
  expect(sameBytes(store.files.get(`${ORIGINAL_BUCKET}\0${originalPath}`) ?? new Uint8Array(), originalBytes)).toBe(true);
  expect(sameBytes(store.files.get(`post-draft-images\0${foreignPath}`) ?? new Uint8Array(), foreignBytes)).toBe(true);
});
