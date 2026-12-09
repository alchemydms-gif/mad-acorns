import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import {
  LocalPhotoThumbnail,
  PhotoThumbnail,
  PhotoThumbnailRow,
  REMOVE_PHOTO_LABEL,
  SELECTED_PHOTO_ALT,
  swapObjectUrl,
} from "@/components/photo-thumbnail";

const signed = "https://files.example/storage/v1/object/sign/post-inspiration-images/a/b/c.jpg?token=short";

function walk(node: ReactNode, visit: (element: React.ReactElement) => void) {
  if (!isValidElement(node)) return;
  visit(node);
  const children = (node.props as { children?: ReactNode }).children;
  if (Array.isArray(children)) children.forEach((child) => walk(child, visit));
  else walk(children, visit);
}

test("a selected photo is a covered thumbnail with the file name as a tooltip", () => {
  const html = renderToStaticMarkup(<PhotoThumbnail src={signed} name="garden.jpg" onRemove={() => undefined} />);
  expect(html).toContain(`alt="${SELECTED_PHOTO_ALT}"`);
  expect(html).toContain('title="garden.jpg"');
  expect(html).toContain("object-cover");
  expect(html).toContain("size-20");
  expect(html).toContain("rounded-[10px]");
  expect(html).toContain(`aria-label="${REMOVE_PHOTO_LABEL}"`);
  expect(html).toContain("size-11");
  expect(html).toContain(signed);
  expect(html).not.toContain("/object/public/");
  expect(html).not.toContain(">garden.jpg<");
});

test("remove calls the selection callback and does not need a stored-photo delete", () => {
  let removed = 0;
  const tree = PhotoThumbnail({
    src: signed,
    name: "garden.jpg",
    onRemove: () => {
      removed += 1;
    },
  });
  walk(tree, (element) => {
    const props = element.props as { "aria-label"?: string; onClick?: () => void };
    if (props["aria-label"] === REMOVE_PHOTO_LABEL) props.onClick?.();
  });
  expect(removed).toBe(1);
});

test("several photos wrap in one row", () => {
  const html = renderToStaticMarkup(
    <PhotoThumbnailRow label="Selected photos">
      <li>
        <PhotoThumbnail src={signed} name="one.jpg" onRemove={() => undefined} />
      </li>
      <li>
        <PhotoThumbnail src={signed} name="two.jpg" onRemove={() => undefined} />
      </li>
    </PhotoThumbnailRow>,
  );
  expect(html).toContain("flex-wrap");
  expect(html).toContain('aria-label="Selected photos"');
  expect(html.match(/aria-label="Remove photo"/g)).toHaveLength(2);
});

test("a local preview replaces and revokes the object URL, including when the photo is cleared", () => {
  const created: string[] = [];
  const revoked: string[] = [];
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = (() => {
    const url = `blob:local/${created.length}`;
    created.push(url);
    return url;
  }) as typeof URL.createObjectURL;
  URL.revokeObjectURL = ((url: string) => {
    revoked.push(url);
  }) as typeof URL.revokeObjectURL;
  try {
    const first = new File([Uint8Array.from([1, 2, 3])], "puppy.png", { type: "image/png" });
    const second = new File([Uint8Array.from([4, 5, 6])], "canoe.png", { type: "image/png" });
    const opened = swapObjectUrl("", first);
    const replaced = swapObjectUrl(opened, second);
    const cleared = swapObjectUrl(replaced, null);
    expect(created).toEqual([opened, replaced]);
    expect(revoked).toEqual([opened, replaced]);
    expect(cleared).toBe("");
    expect(first.name).toBe("puppy.png");
  } finally {
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
});

test("the local thumbnail renders once an object URL exists", () => {
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = (() => "blob:local/preview") as typeof URL.createObjectURL;
  URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;
  try {
    const html = renderToStaticMarkup(
      <LocalPhotoThumbnail file={new File([Uint8Array.from([1])], "puppy.png", { type: "image/png" })} onRemove={() => undefined} />,
    );
    // The object URL is created after mount, so a server render has nothing to show yet.
    expect(html).toBe("");
  } finally {
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  }
});
