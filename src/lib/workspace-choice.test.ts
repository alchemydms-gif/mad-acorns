import { expect, test } from "vitest";
import {
  cardSpendLabel,
  headerSpendLabel,
  parseWorkspaceId,
  routeAfterSignIn,
  showWorkspacePicker,
  spendMeterPercent,
  workspaceCookieOptions,
  workspaceInitials,
} from "./workspace-choice";

const garden = "11111111-1111-4111-8111-111111111111";
const kitchen = "22222222-2222-4222-8222-222222222222";

test("one workspace skips the picker and is the one we remember", () => {
  expect(showWorkspacePicker(1)).toBe(false);
  expect(routeAfterSignIn([{ id: garden }], null)).toEqual({
    destination: "enter",
    workspaceId: garden,
    setCookie: true,
  });
  expect(routeAfterSignIn([{ id: garden }], garden)).toEqual({
    destination: "enter",
    workspaceId: garden,
    setCookie: false,
  });
  expect(routeAfterSignIn([{ id: garden }], kitchen)).toEqual({
    destination: "enter",
    workspaceId: garden,
    setCookie: true,
  });
});

test("several workspaces show the picker unless the remembered one is still theirs", () => {
  const rooms = [{ id: garden }, { id: kitchen }];
  expect(showWorkspacePicker(2)).toBe(true);
  expect(routeAfterSignIn(rooms, null)).toEqual({ destination: "pick" });
  expect(routeAfterSignIn(rooms, "not-a-workspace")).toEqual({ destination: "pick" });
  expect(routeAfterSignIn(rooms, "33333333-3333-4333-8333-333333333333")).toEqual({
    destination: "pick",
  });
  expect(routeAfterSignIn(rooms, kitchen)).toEqual({
    destination: "enter",
    workspaceId: kitchen,
    setCookie: false,
  });
});

test("nobody in a workspace is sent to the empty state", () => {
  expect(routeAfterSignIn([], garden)).toEqual({ destination: "empty" });
  expect(showWorkspacePicker(0)).toBe(false);
});

test("only a workspace id may be stored in the cookie", () => {
  expect(parseWorkspaceId(`  ${garden.toUpperCase()}  `)).toBe(garden);
  expect(parseWorkspaceId("garden")).toBeNull();
  expect(parseWorkspaceId("")).toBeNull();
  expect(parseWorkspaceId(null)).toBeNull();
  expect(workspaceCookieOptions("production").httpOnly).toBe(true);
  expect(workspaceCookieOptions("production").secure).toBe(true);
  expect(workspaceCookieOptions("development").secure).toBe(false);
});

test("cards and the header show this month's spend against the cap", () => {
  expect(workspaceInitials("Dave")).toBe("D");
  expect(workspaceInitials("Backyard Heat")).toBe("BH");
  expect(cardSpendLabel(4.2, 20)).toBe("$4.20 of $20.00 this month");
  expect(headerSpendLabel(4.2, 20)).toBe("$4.20 of $20.00");
  expect(spendMeterPercent(4.2, 20)).toBeCloseTo(21);
  expect(spendMeterPercent(0, 0)).toBe(0);
  expect(spendMeterPercent(3, 1)).toBe(100);
});
