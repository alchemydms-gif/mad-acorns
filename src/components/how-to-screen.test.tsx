import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { HOW_TO_TOPICS } from "@/lib/how-to";
import { HowToScreen } from "./how-to-screen";

test("the how-to page lists every topic, anchor, and picture", () => {
  const html = renderToStaticMarkup(<HowToScreen />);
  expect(html).toContain("<h1>How-to</h1>");
  expect(html).toContain('aria-label="Topics"');
  expect(html).toContain("https://www.madacorns.com");
  const started = html.slice(html.indexOf('id="getting-started"'), html.indexOf('id="setting-up-a-handle"'));
  expect(started).toContain(
    "Your words and photos are sent to AI services to write captions and make or edit pictures. Only upload photos of people who are OK with that.",
  );
  const picture = html.slice(html.indexOf('id="the-picture"'), html.indexOf('id="captions"'));
  expect(picture).toContain("Only upload photos of people who are OK with that.");
  expect(picture).toContain("Keep likeness (people)");
  expect(picture).toContain("I have this person&#x27;s OK to use their photo");
  const headings = [...html.matchAll(/<h([12])\b/g)].map((match) => Number(match[1]));
  expect(headings[0]).toBe(1);
  expect(headings.filter((level) => level === 1)).toHaveLength(1);
  for (let index = 1; index < headings.length; index += 1) {
    expect(headings[index]).toBeLessThanOrEqual((headings[index - 1] ?? 1) + 1);
  }
  for (const topic of HOW_TO_TOPICS) {
    expect(html).toContain(`id="${topic.id}"`);
    expect(html).toContain(`href="#${topic.id}"`);
    expect(html).toContain(`>${topic.title}</h2>`);
    for (const item of topic.images) {
      expect(html).toContain(`alt="${item.alt.replaceAll("'", "&#x27;")}"`);
      expect(html).toContain(item.src);
      expect(html).toContain('loading="lazy"');
    }
  }
});
