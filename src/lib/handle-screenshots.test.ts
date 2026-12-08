import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import {
  addHandleScreenshot,
  HANDLE_EXAMPLE_BUCKET,
  isPrivateSignedUrl,
  listHandleScreenshots,
  readHandleScreenshot,
  removeHandleScreenshot,
  parseScreenshotByteLength,
  SCREENSHOT_MAX_BYTES,
  SCREENSHOT_URL_SECONDS,
  signedUrlForHandleScreenshot,
} from "./handle-screenshots";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const handleId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const screenshotId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const handleRow = {
  id: handleId,
  workspace_id: workspaceId,
  platform: "Instagram",
  name: "@dave.grows",
  learned_summary: "",
  kept_post_count: 0,
  default_tones: [],
  audience: "",
  words_to_avoid: [],
  examples: "",
  last_learned_at: null,
  learned_from: "",
  created_at: "2026-12-05T00:00:00.000Z",
  updated_at: "2026-12-05T00:00:00.000Z",
};

const shotRow = {
  id: screenshotId,
  workspace_id: workspaceId,
  handle_id: handleId,
  path: `${workspaceId}/${handleId}/11111111-1111-4111-8111-111111111111.png`,
  size_bytes: 3,
  content_type: "image/png",
  created_at: "2026-12-05T00:00:00.000Z",
};

function fakeClient(trace: string[], options: { uploadError?: string; insertError?: string } = {}): SupabaseClient {
  const tableBuilder = (table: string) => {
    let op = "select";
    const builder = {
      select() {
        return builder;
      },
      insert(payload: unknown) {
        op = "insert";
        trace.push(`insert:${table}:${JSON.stringify(payload)}`);
        return builder;
      },
      delete() {
        op = "delete";
        trace.push(`delete:${table}`);
        return builder;
      },
      eq() {
        return builder;
      },
      order() {
        return builder;
      },
      maybeSingle() {
        if (table === "handles") return Promise.resolve({ data: handleRow, error: null });
        return Promise.resolve({ data: shotRow, error: null });
      },
      single() {
        if (options.insertError) return Promise.resolve({ data: null, error: { message: options.insertError } });
        return Promise.resolve({ data: shotRow, error: null });
      },
      then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
        const result =
          op === "delete"
            ? { data: [{ id: screenshotId }], error: null }
            : { data: [shotRow], error: null };
        return Promise.resolve(result).then(onFulfilled, onRejected);
      },
    };
    return builder;
  };
  return {
    from(table: string) {
      trace.push(`from:${table}`);
      return tableBuilder(table);
    },
    storage: {
      from(bucket: string) {
        trace.push(`bucket:${bucket}`);
        return {
          upload(path: string, body: Uint8Array, file: { contentType: string }) {
            trace.push(`upload:${path}:${body.byteLength}:${file.contentType}`);
            return Promise.resolve(
              options.uploadError
                ? { data: null, error: { message: options.uploadError } }
                : { data: { path }, error: null },
            );
          },
          download(path: string) {
            trace.push(`download:${path}`);
            return Promise.resolve({
              data: { arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer },
              error: null,
            });
          },
          remove(paths: string[]) {
            trace.push(`remove:${paths.join(",")}`);
            return Promise.resolve({ data: paths, error: null });
          },
        };
      },
    },
  } as unknown as SupabaseClient;
}

test("stores a screenshot link and the file, not the image bytes, in the row", async () => {
  const trace: string[] = [];
  const bytes = Uint8Array.from([1, 2, 3]);
  const saved = await addHandleScreenshot(fakeClient(trace), {
    workspaceId,
    handleId,
    bytes,
    contentType: " image/PNG ",
  });
  expect(saved.contentType).toBe("image/png");
  expect(saved.sizeBytes).toBe(3);
  expect(trace[0]).toBe("from:handles");
  expect(trace).toContain(`bucket:${HANDLE_EXAMPLE_BUCKET}`);
  const upload = trace.find((line) => line.startsWith("upload:"));
  const insert = trace.find((line) => line.startsWith("insert:handle_example_screenshots:"));
  expect(upload).toMatch(new RegExp(`^upload:${workspaceId}/${handleId}/[0-9a-f-]{36}\\.png:3:image/png$`));
  const payload = JSON.parse(insert?.slice("insert:handle_example_screenshots:".length) ?? "{}") as {
    path: string;
    size_bytes: number;
    content_type: string;
  };
  expect(payload.path).toBe(upload?.split(":")[1]);
  expect(payload.size_bytes).toBe(3);
  expect(payload.content_type).toBe("image/png");
  expect(JSON.stringify(payload)).not.toContain("1,2,3");
});

test("accepts a screenshot of exactly 4 MB and refuses one byte more", async () => {
  expect(SCREENSHOT_MAX_BYTES).toBe(4 * 1024 * 1024);
  expect(parseScreenshotByteLength(SCREENSHOT_MAX_BYTES)).toBe(SCREENSHOT_MAX_BYTES);
  const trace: string[] = [];
  await addHandleScreenshot(fakeClient(trace), {
    workspaceId,
    handleId,
    bytes: new Uint8Array(SCREENSHOT_MAX_BYTES),
    contentType: "image/jpeg",
  });
  const upload = trace.find((line) => line.startsWith("upload:"));
  expect(upload).toContain(`:${SCREENSHOT_MAX_BYTES}:image/jpeg`);
  expect(() => parseScreenshotByteLength(SCREENSHOT_MAX_BYTES + 1)).toThrow(
    "Each screenshot must be 4 MB or smaller.",
  );
});

test("refuses a screenshot before uploading when the file or the handle is unusable", async () => {
  const trace: string[] = [];
  const client = fakeClient(trace);
  await expect(
    addHandleScreenshot(client, {
      workspaceId,
      handleId,
      bytes: Uint8Array.from([1]),
      contentType: "image/gif",
    }),
  ).rejects.toThrow("Use a PNG, JPEG, or WebP image.");
  await expect(
    addHandleScreenshot(client, {
      workspaceId,
      handleId,
      bytes: new Uint8Array(SCREENSHOT_MAX_BYTES + 1),
      contentType: "image/jpeg",
    }),
  ).rejects.toThrow("Each screenshot must be 4 MB or smaller.");
  await expect(
    addHandleScreenshot(client, {
      workspaceId,
      handleId,
      bytes: new Uint8Array(),
      contentType: "image/webp",
    }),
  ).rejects.toThrow("Choose an image first.");
  expect(trace).toEqual([]);
});

test("does not keep an uploaded file when the link row fails", async () => {
  const trace: string[] = [];
  const client = fakeClient(trace, { insertError: "row rejected" });
  await expect(
    addHandleScreenshot(client, {
      workspaceId,
      handleId,
      bytes: Uint8Array.from([9]),
      contentType: "image/jpeg",
    }),
  ).rejects.toThrow("Screenshot save failed: row rejected");
  expect(trace.some((line) => line.startsWith("remove:"))).toBe(true);
});

test("signs a private thumbnail link and refuses a public one", async () => {
  const shot = {
    id: screenshotId,
    workspaceId,
    handleId,
    path: shotRow.path,
    sizeBytes: 3,
    contentType: "image/png" as const,
    createdAt: shotRow.created_at,
  };
  let signedFor = "";
  const client = {
    storage: {
      from(bucket: string) {
        return {
          createSignedUrl(path: string, expiresIn: number) {
            signedFor = `${bucket}:${path}:${expiresIn}`;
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
  const url = await signedUrlForHandleScreenshot(client, shot);
  expect(signedFor).toBe(`${HANDLE_EXAMPLE_BUCKET}:${shot.path}:${SCREENSHOT_URL_SECONDS}`);
  expect(url).toContain(`/object/sign/${HANDLE_EXAMPLE_BUCKET}/`);
  expect(url).toContain("token=short-lived");
  expect(url).not.toContain("/object/public/");
  expect(isPrivateSignedUrl(url)).toBe(true);
  expect(isPrivateSignedUrl(url.replace("/object/sign/", "/object/public/"))).toBe(false);
  expect(isPrivateSignedUrl("https://files.example/storage/v1/object/sign/other-bucket/a.png?token=x")).toBe(
    false,
  );
  expect(isPrivateSignedUrl("not a url")).toBe(false);

  const publicClient = {
    storage: {
      from() {
        return {
          createSignedUrl() {
            return Promise.resolve({
              data: {
                signedUrl: `https://files.example/storage/v1/object/public/${HANDLE_EXAMPLE_BUCKET}/${shot.path}`,
              },
              error: null,
            });
          },
        };
      },
    },
  } as unknown as SupabaseClient;
  await expect(signedUrlForHandleScreenshot(publicClient, shot)).rejects.toThrow(
    "Screenshot link was not private.",
  );
});

test("lists, reads, and removes a screenshot for one handle", async () => {
  const trace: string[] = [];
  const client = fakeClient(trace);
  const listed = await listHandleScreenshots(client, workspaceId.toUpperCase(), handleId);
  expect(listed).toEqual([
    {
      id: screenshotId,
      workspaceId,
      handleId,
      path: shotRow.path,
      sizeBytes: 3,
      contentType: "image/png",
      createdAt: shotRow.created_at,
    },
  ]);
  const read = await readHandleScreenshot(client, screenshotId);
  expect(Array.from(read.bytes)).toEqual([1, 2, 3]);
  await removeHandleScreenshot(client, screenshotId);
  expect(trace).toContain(`download:${shotRow.path}`);
  expect(trace).toContain(`remove:${shotRow.path}`);
  expect(trace).toContain("delete:handle_example_screenshots");
});
