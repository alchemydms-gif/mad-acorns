import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

import { PictureTierSetting } from "@/components/picture-tier-setting";

test("the admin setting offers Best and Standard, with Best pressed by default", () => {
  const html = renderToStaticMarkup(<PictureTierSetting tier="best" available />);
  expect(html).toContain("Make the post picture tier");
  expect(html).toContain("Best is the default.");
  expect(html).toContain('aria-pressed="true"');
  expect(html).toContain(">Best<");
  expect(html).toContain(">Standard<");
  const standard = renderToStaticMarkup(<PictureTierSetting tier="standard" available />);
  expect(standard).toContain("everyday image row");
  expect(standard.indexOf('aria-pressed="true"')).toBeGreaterThan(standard.indexOf(">Best<"));
});
