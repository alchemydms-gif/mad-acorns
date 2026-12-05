import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Board } from "./board";

const room = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Dave" };

test("draws the try-a-generation form, including image tiers", () => {
  const html = renderToStaticMarkup(<Board rooms={[room]} initialWorkspaceId={room.id} />);
  expect(html).toContain("Try a generation");
  expect(html).toContain("monthly cap");
  expect(html).toContain("generation log");
  expect(html).toContain(">Dave<");
  expect(html).toContain(">text<");
  expect(html).toContain(">image<");
  expect(html).toContain(">draft<");
  expect(html).toContain(">standard<");
  expect(html).toContain(">best<");
  expect(html).toContain("Say hello in one sentence");
  expect(html).toContain(">Send<");
});

test("draws nothing when the admin has no workspace", () => {
  expect(renderToStaticMarkup(<Board rooms={[]} />)).toBe("");
});
