import { mkdirSync } from "node:fs";
import path from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { waitForMessage } from "./fixtures";

const QA_DIR = process.env.QA_DIR ?? path.join(__dirname, "..", ".e2e", "qa");
const WIDTHS = [375, 768, 1440] as const;
const THEMES = ["light", "dark"] as const;
const MAGIC_LINK = /(http:\/\/localhost:3100\/api\/auth\/callback\/nodemailer\?[^\s]+)/;
const PUBLIC_PAGES = [
  { name: "feed", path: "/" },
  { name: "issue", path: "/issues/1" },
  { name: "sign-in", path: "/sign-in" },
  { name: "opt-out", path: "/maintainers/opt-out" },
];
const ACCOUNT_PAGES = [
  { name: "filters", path: "/settings/filters" },
  { name: "filter-new", path: "/settings/filters/new" },
  { name: "alerts", path: "/settings/alerts" },
  { name: "profile", path: "/settings/profile" },
  { name: "quiz", path: "/settings/profile/quiz/git" },
  { name: "resume", path: "/settings/profile/resume" },
  { name: "for-me", path: "/for-me" },
  { name: "account", path: "/settings/account" },
];

mkdirSync(QA_DIR, { recursive: true });

async function checkPage(page: Page, name: string, width: number, theme: string) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ colorScheme: theme as "light" | "dark" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name} ${width} ${theme}: horizontal overflow`).toBeLessThanOrEqual(0);
  await page.waitForLoadState("networkidle");
  await page.screenshot({
    path: path.join(QA_DIR, `${name}-${width}-${theme}.png`),
    fullPage: true,
    caret: "initial",
  });
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
  const serious = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(
    serious.map((v) => `${v.id}: ${v.nodes.length}`),
    `${name} ${width} ${theme}: axe`,
  ).toEqual([]);
}

test.describe("visual QA", () => {
  test("public pages at three widths in light and dark", async ({ browser }) => {
    test.setTimeout(600_000);
    const context = await browser.newContext();
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });
    for (const theme of THEMES) {
      await context.addCookies([{ name: "ff-theme", value: theme, url: "http://localhost:3100" }]);
      for (const p of PUBLIC_PAGES) {
        for (const w of WIDTHS) {
          await page.goto(p.path);
          await checkPage(page, p.name, w, theme);
        }
      }
    }
    expect(consoleErrors.filter((e) => !e.includes("favicon"))).toEqual([]);
    await context.close();
  });

  test("account pages at three widths in light and dark", async ({ browser }) => {
    test.setTimeout(600_000);
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/sign-in");
    await page.getByLabel("Email", { exact: true }).fill("visual@example.com");
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    const mail = await waitForMessage(
      (m) => m.to === "visual@example.com" && m.subject === "Your ForkFirst sign-in link",
    );
    await page.goto(mail.text?.match(MAGIC_LINK)?.[1] as string);
    for (const theme of THEMES) {
      await context.addCookies([{ name: "ff-theme", value: theme, url: "http://localhost:3100" }]);
      for (const p of ACCOUNT_PAGES) {
        for (const w of WIDTHS) {
          await page.goto(p.path);
          await checkPage(page, p.name, w, theme);
        }
      }
    }
    await context.close();
  });

  test("admin label review page at three widths in light and dark", async ({ browser }) => {
    test.setTimeout(600_000);
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("/sign-in");
    // Its own admin address: the outbox keeps older messages, and a magic link can only be used once.
    await page.getByLabel("Email", { exact: true }).fill("admin-visual@example.test");
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    const mail = await waitForMessage(
      (m) => m.to === "admin-visual@example.test" && m.subject === "Your ForkFirst sign-in link",
    );
    await page.goto(mail.text?.match(MAGIC_LINK)?.[1] as string);
    for (const theme of THEMES) {
      await context.addCookies([{ name: "ff-theme", value: theme, url: "http://localhost:3100" }]);
      for (const w of WIDTHS) {
        await page.goto("/admin/label-aliases");
        await checkPage(page, "label-aliases", w, theme);
      }
    }
    await context.close();
  });
});
