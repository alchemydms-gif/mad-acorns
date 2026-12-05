import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Board } from "./board";

const room = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Dave" };

test("Try a generation offers the image tiers and a prompt", () => {
  const html = renderToStaticMarkup(<Board rooms={[room]} initialWorkspaceId={room.id} />);
  expect(html).toContain("Try a generation");
  expect(html).toContain("monthly cap");
  expect(html).toContain("Dave");
  expect(html).toContain('value="image"');
  expect(html).toContain('value="text"');
  expect(html).toContain('value="draft"');
  expect(html).toContain('value="standard"');
  expect(html).toContain('value="best"');
  expect(html).toContain("Ask a model");
  expect(html).toContain(">Send<");
});

test("no workspaces means no form", () => {
  const html = renderToStaticMarkup(<Board rooms={[]} />);
  expect(html).toBe("");
});
