import { expect, test } from "vitest";
import {
  cardSpendLabel,
  continueDestination,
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

test("a Handles visit survives the cookie hop, and other addresses do not", () => {
  const enter = { destination: "enter" as const, workspaceId: garden, setCookie: true };
  expect(continueDestination(enter, "/handles")).toBe("/handles");
  expect(continueDestination(enter, "/admin")).toBe("/admin");
  expect(continueDestination(enter, "/ideas")).toBe("/ideas");
  expect(continueDestination(enter, "/shape")).toBe("/shape");
  expect(continueDestination(enter, "/history")).toBe("/history");
  expect(continueDestination(enter, "/how-to")).toBe("/how-to");
  expect(continueDestination(enter, "/draft")).toBe("/draft");
  expect(continueDestination(enter, `/draft/${garden}`)).toBe(`/draft/${garden}`);
  expect(continueDestination(enter, "/draft/not-a-uuid")).toBe("/");
  expect(continueDestination(enter, `/draft/${garden}/extra`)).toBe("/");
  expect(continueDestination(enter, null)).toBe("/");
  expect(continueDestination(enter, "/settings")).toBe("/");
  expect(continueDestination(enter, "https://example.com")).toBe("/");
  expect(continueDestination({ destination: "pick" }, "/handles")).toBe("/workspaces");
  expect(continueDestination({ destination: "empty" }, "/handles")).toBe("/");
});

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
