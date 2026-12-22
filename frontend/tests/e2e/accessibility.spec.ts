import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const PAGES = [
  { name: "marketplace", path: "/marketplace" },
  { name: "audit",       path: "/audit" },
];

for (const { name, path } of PAGES) {
  test(`${name} page has no axe-core WCAG 2.1 AA violations`, async ({ page }) => {
    await page.goto(path);
    // Wait for main content to be rendered
    await page.waitForSelector("main", { timeout: 10_000 });

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();

    expect(
      results.violations,
      `axe violations on ${path}:\n${formatViolations(results.violations)}`
    ).toHaveLength(0);
  });
}

test("heading hierarchy never skips levels and has a single h1", async ({ page }) => {
  for (const { path } of PAGES) {
    await page.goto(path);
    await page.waitForSelector("main", { timeout: 10_000 });

    const levels = await page.evaluate(() =>
      Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6")).map(el =>
        Number(el.tagName.slice(1))
      )
    );

    expect(levels.filter(l => l === 1), `expected exactly one h1 on ${path}`).toHaveLength(1);

    let previous = 0;
    for (const level of levels) {
      expect(
        level - previous,
        `heading order skips a level on ${path}: ${levels.join(",")}`
      ).toBeLessThanOrEqual(1);
      previous = level;
    }
  }
});

function formatViolations(violations: { id: string; impact?: string | null; description: string; nodes: { html: string }[] }[]) {
  return violations
    .map(v => `[${v.impact}] ${v.id}: ${v.description}\n  ${v.nodes.map(n => n.html).join("\n  ")}`)
    .join("\n\n");
}
