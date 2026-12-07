import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import { isPngMagic } from "@/lib/logo-file";
import {
  createWorkspaceLogo,
  deleteLogoVariant,
  deleteWorkspaceLogo,
  isLogoSignedUrl,
  LOGO_BUCKET,
  LOGO_URL_SECONDS,
  renameWorkspaceLogo,
  saveLogoFile,
  signedUrlForLogo,
} from "@/lib/logos";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const logoId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const fileId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const sentinel = "MADACORNS_SCRIPT_SENTINEL";

const logoRow = {
  id: logoId,
  workspace_id: workspaceId,
  name: "Garden mark",
  created_at: "2026-12-07T00:00:00.000Z",
  updated_at: "2026-12-07T00:00:00.000Z",
};

const fileRow = {
  id: fileId,
  workspace_id: workspaceId,
  logo_id: logoId,
  role: "main",
  path: `${workspaceId}/${logoId}/main.png`,
  size_bytes: 32,
  width_px: 1024,
  height_px: 512,
};

const scriptSvg = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="10" height="10" fill="red"/><script>${sentinel}</script></svg>`,
);

const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function fakeClient(
  trace: string[],
  uploads: { path: string; bytes: Uint8Array; contentType: string }[],
  fail: { upload?: string; fileInsert?: string; duplicate?: boolean } = {},
): SupabaseClient {
  function chain(table: string) {
    let op = "select";
    const api = {
      select() {
        trace.push(`select:${table}`);
        return api;
      },
      insert(value: unknown) {
        op = "insert";
        trace.push(`insert:${table}:${JSON.stringify(value)}`);
        return api;
      },
      update(value: unknown) {
        op = "update";
        trace.push(`update:${table}:${JSON.stringify(value)}`);
        return api;
      },
      upsert(value: unknown) {
        op = "upsert";
        trace.push(`upsert:${table}:${JSON.stringify(value)}`);
        return api;
      },
      delete() {
        op = "delete";
        trace.push(`delete:${table}`);
        return api;
      },
      eq(column: string, value: unknown) {
        trace.push(`eq:${table}:${column}=${String(value)}`);
        return api;
      },
      order() {
        return api;
      },
      maybeSingle() {
        if (table === "workspace_logos") return Promise.resolve({ data: logoRow, error: null });
        return Promise.resolve({
          data: { ...fileRow, role: "light", path: `${workspaceId}/${logoId}/light.png` },
          error: null,
        });
      },
      single() {
        if (op === "insert" && table === "workspace_logos" && fail.duplicate) {
          return Promise.resolve({ data: null, error: { message: "duplicate key", code: "23505" } });
        }
        if ((op === "insert" || op === "upsert") && table === "workspace_logo_files" && fail.fileInsert) {
          return Promise.resolve({ data: null, error: { message: fail.fileInsert } });
        }
        return Promise.resolve({ data: table === "workspace_logos" ? logoRow : fileRow, error: null });
      },
      then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
        const data =
          op === "delete" || op === "update" ? [{ id: table === "workspace_logo_files" ? fileId : logoId }] : [table === "workspace_logos" ? logoRow : fileRow];
        return Promise.resolve({ data, error: null }).then(onFulfilled, onRejected);
      },
    };
    return api;
  }
  return {
    from(table: string) {
      trace.push(`from:${table}`);
      return chain(table);
    },
    storage: {
      from(bucket: string) {
        trace.push(`bucket:${bucket}`);
        return {
          upload(path: string, body: Uint8Array, file: { contentType: string }) {
            trace.push(`upload:${path}:${file.contentType}`);
            uploads.push({ path, bytes: body, contentType: file.contentType });
            if (fail.upload) return Promise.resolve({ data: null, error: { message: fail.upload } });
            return Promise.resolve({ data: { path }, error: null });
          },
          remove(paths: string[]) {
            trace.push(`remove:${paths.join(",")}`);
            return Promise.resolve({ data: paths, error: null });
          },
          createSignedUrl(path: string, expiresIn: number) {
            trace.push(`sign:${bucket}:${path}:${expiresIn}`);
            return Promise.resolve({
              data: {
                signedUrl: `https://files.example/storage/v1/object/sign/${bucket}/${path}?token=short-lived`,
              },
              error: null,
            });
          },
        };
      },
    },
  } as unknown as SupabaseClient;
}

test("stores an uploaded SVG as PNG only", async () => {
  const trace: string[] = [];
  const uploads: { path: string; bytes: Uint8Array; contentType: string }[] = [];
  const saved = await createWorkspaceLogo(fakeClient(trace, uploads), {
    workspaceId,
    name: " Garden mark ",
    bytes: new Uint8Array(scriptSvg),
  });
  expect(saved.name).toBe("Garden mark");
  expect(saved.main?.role).toBe("main");
  expect(uploads).toHaveLength(1);
  const upload = uploads[0];
  expect(upload?.contentType).toBe("image/png");
  expect(upload?.path).toBe(`${workspaceId}/${logoId}/main.png`);
  expect(upload?.path.endsWith(".svg")).toBe(false);
  expect(isPngMagic(upload?.bytes ?? new Uint8Array())).toBe(true);
  expect(Buffer.from(upload?.bytes ?? []).includes(sentinel)).toBe(false);
  expect(Buffer.from(upload?.bytes ?? []).includes("<svg")).toBe(false);
  const insert = trace.find((line) => line.startsWith("insert:workspace_logo_files:"));
  const payload = JSON.parse(insert?.slice("insert:workspace_logo_files:".length) ?? "{}") as {
    path: string;
    role: string;
    size_bytes: number;
  };
  expect(payload.path).toBe(upload?.path);
  expect(payload.role).toBe("main");
  expect(payload.size_bytes).toBe(upload?.bytes.byteLength);
  expect(JSON.stringify(trace)).not.toMatch(/\.svg|image\/svg/);
  expect(trace.join(" ")).toContain(`bucket:${LOGO_BUCKET}`);
});

test("does not store a JPEG, a duplicate name, or a file when the row fails", async () => {
  const trace: string[] = [];
  const uploads: { path: string; bytes: Uint8Array; contentType: string }[] = [];
  await expect(
    createWorkspaceLogo(fakeClient(trace, uploads), {
      workspaceId,
      name: "Nope",
      bytes: Uint8Array.from([0xff, 0xd8, 0xff]),
    }),
  ).rejects.toThrow(/PNG or an SVG/);
  expect(uploads).toHaveLength(0);
  expect(trace).toEqual([]);

  await expect(
    createWorkspaceLogo(fakeClient(trace, uploads, { duplicate: true }), {
      workspaceId,
      name: "Garden mark",
      bytes: new Uint8Array(tinyPng),
    }),
  ).rejects.toThrow("This workspace already has a logo with that name.");
  expect(uploads).toHaveLength(0);

  trace.length = 0;
  await expect(
    createWorkspaceLogo(fakeClient(trace, uploads, { fileInsert: "row rejected" }), {
      workspaceId,
      name: "Garden mark",
      bytes: new Uint8Array(tinyPng),
    }),
  ).rejects.toThrow(/row rejected/);
  expect(trace.some((line) => line.startsWith("remove:"))).toBe(true);
  expect(trace).toContain("delete:workspace_logos");
});

test("removing a logo deletes its files first, and a light version can be removed on its own", async () => {
  const trace: string[] = [];
  await deleteWorkspaceLogo(fakeClient(trace, []), logoId);
  const removeAt = trace.findIndex((line) => line.startsWith("remove:"));
  const deleteAt = trace.findIndex((line) => line === "delete:workspace_logos");
  expect(removeAt).toBeGreaterThan(-1);
  expect(deleteAt).toBeGreaterThan(removeAt);
  expect(trace[removeAt]).toContain(`${workspaceId}/${logoId}/main.png`);

  trace.length = 0;
  await deleteLogoVariant(fakeClient(trace, []), logoId, "light");
  expect(trace.some((line) => line === "delete:workspace_logos")).toBe(false);
  expect(trace).toContain("delete:workspace_logo_files");
  await expect(deleteLogoVariant(fakeClient([], []), logoId, "main")).rejects.toThrow(/main file stays/);
});

test("replacing a file uploads a PNG and renaming keeps the same logo", async () => {
  const trace: string[] = [];
  const uploads: { path: string; bytes: Uint8Array; contentType: string }[] = [];
  await saveLogoFile(fakeClient(trace, uploads), {
    logoId,
    role: "light",
    bytes: new Uint8Array(scriptSvg),
  });
  expect(trace.some((line) => line.startsWith("upsert:workspace_logo_files:") && line.includes('"role":"light"'))).toBe(
    true,
  );
  expect(uploads[0]?.path).toBe(`${workspaceId}/${logoId}/light.png`);
  expect(uploads[0]?.contentType).toBe("image/png");
  expect(isPngMagic(uploads[0]?.bytes ?? new Uint8Array())).toBe(true);
  expect(Buffer.from(uploads[0]?.bytes ?? []).includes(sentinel)).toBe(false);

  trace.length = 0;
  await renameWorkspaceLogo(fakeClient(trace, []), logoId, " New mark ");
  expect(trace).toContain(`update:workspace_logos:${JSON.stringify({ name: "New mark" })}`);
});

test("signs only a private logo link", async () => {
  const trace: string[] = [];
  const path = `${workspaceId}/${logoId}/main.png`;
  const url = await signedUrlForLogo(fakeClient(trace, []), path);
  expect(trace).toContain(`sign:${LOGO_BUCKET}:${path}:${LOGO_URL_SECONDS}`);
  expect(isLogoSignedUrl(url)).toBe(true);
  expect(url).not.toContain("/object/public/");
  expect(isLogoSignedUrl(url.replace("/object/sign/", "/object/public/"))).toBe(false);
  expect(isLogoSignedUrl("https://files.example/storage/v1/object/sign/other/a.png?token=x")).toBe(false);
});
