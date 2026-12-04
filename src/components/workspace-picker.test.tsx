import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { WorkspacePicker } from "./workspace-picker";

const garden = "11111111-1111-4111-8111-111111111111";
const kitchen = "22222222-2222-4222-8222-222222222222";

test("several workspaces are listed for the person to pick", () => {
  const html = renderToStaticMarkup(
    <WorkspacePicker
      action="/workspaces"
      workspaces={[
        { id: garden, name: "Dave", spendUsd: 4.2, capUsd: 20 },
        { id: kitchen, name: "Backyard Heat", spendUsd: 1.35, capUsd: 10 },
      ]}
    />,
  );
  expect(html).toContain("Which workspace?");
  expect(html).toContain("Each workspace has its own handles, posts and AI budget.");
  expect(html).toContain("Choose Dave");
  expect(html).toContain("Choose Backyard Heat");
  expect(html).toContain(">D</span>");
  expect(html).toContain(">BH</span>");
  expect(html).toContain("$4.20 of $20.00 this month");
  expect(html).toContain("$1.35 of $10.00 this month");
  expect(html).toContain(`value="${garden}"`);
  expect(html).toContain(`value="${kitchen}"`);
  expect(html.match(/<form /g)?.length).toBe(2);
});
