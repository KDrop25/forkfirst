import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Public pages a visitor sees first. Serious and critical axe findings fail the run; moderate ones are reported.
const PAGES = ["/", "/docs/mcp", "/sign-in", "/maintainers/opt-out", "/issues/999999999"];

for (const path of PAGES) {
  test(`axe finds no serious or critical WCAG 2.2 AA issues on ${path}`, async ({ page }) => {
    await page.goto(path);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    const summary = blocking.map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.length} nodes)`);
    expect(summary, summary.join("\n")).toEqual([]);
  });
}

// Reflow: no sideways scrolling at phone and tablet widths.
for (const width of [375, 768]) {
  for (const path of ["/", "/docs/mcp", "/sign-in"]) {
    test(`${path} does not scroll sideways at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
}
