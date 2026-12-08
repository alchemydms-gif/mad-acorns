import { expect, test } from "vitest";
import { knockOutNearWhite } from "./brand-matte.mjs";

function fill(width, height, color) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = color[0];
    data[i + 1] = color[1];
    data[i + 2] = color[2];
    data[i + 3] = 255;
  }
  return data;
}

function paint(data, width, x, y, color) {
  const i = (y * width + x) * 4;
  data[i] = color[0];
  data[i + 1] = color[1];
  data[i + 2] = color[2];
  data[i + 3] = 255;
}

function alphaAt(data, width, x, y) {
  return data[(y * width + x) * 4 + 3];
}

const paper = [255, 255, 255];
const brown = [120, 72, 36];
const cream = [254, 246, 227];

test("clears paper at the border and keeps white trapped inside the drawing", () => {
  const width = 11;
  const height = 11;
  const data = fill(width, height, paper);
  for (let y = 3; y <= 7; y += 1) {
    for (let x = 3; x <= 7; x += 1) paint(data, width, x, y, brown);
  }
  for (let y = 4; y <= 6; y += 1) {
    for (let x = 4; x <= 6; x += 1) paint(data, width, x, y, paper);
  }

  const cut = knockOutNearWhite(data, width, height);

  expect(alphaAt(cut, width, 0, 0)).toBe(0);
  expect(alphaAt(cut, width, 10, 10)).toBe(0);
  expect(alphaAt(cut, width, 3, 3)).toBe(255);
  expect(alphaAt(cut, width, 5, 5)).toBe(255);
  expect(cut[(5 * width + 5) * 4]).toBe(255);
});

test("keeps an enclosed cream puff opaque", () => {
  const width = 11;
  const height = 11;
  const data = fill(width, height, paper);
  for (let y = 3; y <= 7; y += 1) {
    for (let x = 3; x <= 7; x += 1) paint(data, width, x, y, brown);
  }
  for (let y = 4; y <= 6; y += 1) {
    for (let x = 4; x <= 6; x += 1) paint(data, width, x, y, cream);
  }

  const cut = knockOutNearWhite(data, width, height);
  const i = (5 * width + 5) * 4;
  expect(cut[i + 3]).toBe(255);
  expect([cut[i], cut[i + 1], cut[i + 2]]).toEqual(cream);
});

test("letter counters can be opened without touching white above them", () => {
  const width = 11;
  const height = 22;
  const data = fill(width, height, paper);
  for (const top of [3, 14]) {
    for (let y = top; y <= top + 4; y += 1) {
      for (let x = 3; x <= 7; x += 1) paint(data, width, x, y, brown);
    }
    for (let y = top + 1; y <= top + 3; y += 1) {
      for (let x = 4; x <= 6; x += 1) paint(data, width, x, y, paper);
    }
  }

  const cut = knockOutNearWhite(data, width, height);
  expect(alphaAt(cut, width, 5, 5)).toBe(255);
  expect(alphaAt(cut, width, 5, 16)).toBe(255);

  const opened = knockOutNearWhite(cut, width, height, { enclosed: true, y0: 12, y1: 21 });
  expect(alphaAt(opened, width, 5, 5)).toBe(255);
  expect(alphaAt(opened, width, 5, 16)).toBe(0);
  expect(alphaAt(opened, width, 3, 14)).toBe(255);
});

test("softens a light pixel sitting on the cut edge", () => {
  const width = 9;
  const height = 9;
  const data = fill(width, height, paper);
  for (let y = 3; y <= 5; y += 1) {
    for (let x = 3; x <= 5; x += 1) paint(data, width, x, y, brown);
  }
  paint(data, width, 2, 4, [232, 220, 208]);

  const cut = knockOutNearWhite(data, width, height);
  const alpha = alphaAt(cut, width, 2, 4);
  expect(alpha).toBeGreaterThan(10);
  expect(alpha).toBeLessThan(255);
  expect(alphaAt(cut, width, 0, 0)).toBe(0);
  expect(alphaAt(cut, width, 4, 4)).toBe(255);
});
