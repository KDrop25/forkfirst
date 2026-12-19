import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { waitForMessage } from "./fixtures";

// Keyboard-only pass over the screens a visitor and a signed-in user reach. For each page: the skip link is the
// first stop and works, every Tab stop shows a visible focus ring, and reduced motion removes transitions.
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const MAGIC_LINK = /(http:\/\/localhost:3100\/api\/auth\/callback\/nodemailer\?[^\s]+)/;
const tag = `kb${Date.now()}`;
const EMAIL = `${tag}@example.test`;
const USER_ID = `u-${tag}`;

function dbOp(op: string, args: Record<string, unknown> = {}): void {
  execFileSync(process.execPath, [path.join(__dirname, "alerts-db.mjs")], {
    input: JSON.stringify({ op, args }),
    env: {
      ...process.env,
      DATABASE_URL,
      SITE_URL: "http://localhost:3100",
      ALERT_LINK_SECRET: "e2e-only-link-secret-0123456789",
    },
    encoding: "utf8",
  });
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const mail = await waitForMessage((m) => m.to === email && m.subject === "Your ForkFirst sign-in link");
  await page.goto(mail.text?.match(MAGIC_LINK)?.[1] as string);
}

/** Tabs through the page and returns one record per stop: what has focus and whether its ring is visible. */
async function walkTabs(page: Page, maxStops = 60) {
  const stops: Array<{ label: string; ring: boolean }> = [];
  for (let i = 0; i < maxStops; i += 1) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      // The Next.js dev overlay is a focusable host that exists only in development. It is not app UI.
      if (el.closest("nextjs-portal")) return { label: "dev-overlay", ring: true };
      const style = getComputedStyle(el);
      const ring = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
      const label = `${el.tagName.toLowerCase()} ${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}`;
      return { label, ring };
    });
    if (!stop) break;
    if (stop.label !== "dev-overlay") stops.push(stop);
  }
  return stops;
}

async function expectKeyboardPass(page: Page, url: string) {
  await page.goto(url);
  await page.keyboard.press("Tab");
  const first = await page.evaluate(() => (document.activeElement?.textContent ?? "").trim());
  expect(first, `first Tab stop on ${url}`).toBe("Skip to content");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#content$/);
  await page.keyboard.press("Tab");
  const inMain = await page.evaluate(() => !!document.activeElement?.closest("main"));
  expect(inMain, `after the skip link, focus goes into main on ${url}`).toBe(true);

  const stops = await walkTabs(page);
  expect(stops.length, `focusable stops on ${url}`).toBeGreaterThan(0);
  const invisible = stops.filter((s) => !s.ring).map((s) => s.label);
  expect(invisible, `stops without a visible focus ring on ${url}`).toEqual([]);
}

test.describe("keyboard-only pass, visitor screens", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("feed", async ({ page }) => {
    await expectKeyboardPass(page, "/");
  });
  test("issue page", async ({ page }) => {
    await page.goto("/");
    const href = await page.locator('a[href^="/issues/"]').first().getAttribute("href");
    expect(href).toBeTruthy();
    await expectKeyboardPass(page, href as string);
  });
  test("docs", async ({ page }) => {
    await expectKeyboardPass(page, "/docs/mcp");
  });
  test("opt-out", async ({ page }) => {
    await expectKeyboardPass(page, "/maintainers/opt-out");
  });
  test("sign-in", async ({ page }) => {
    await expectKeyboardPass(page, "/sign-in");
  });
});

test.describe("keyboard-only pass, signed-in screens", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.beforeAll(() => {
    dbOp("insertUser", { id: USER_ID, email: EMAIL });
  });
  test.afterAll(() => {
    dbOp("deleteUser", { id: USER_ID });
  });

  test("settings screens are reachable and focusable from the keyboard", async ({ page }) => {
    await signIn(page, EMAIL);
    for (const url of ["/settings/alerts", "/settings/filters", "/settings/profile", "/settings/account"]) {
      await expectKeyboardPass(page, url);
    }
  });
});

test.describe("reduced motion", () => {
  test("reduced motion removes transitions and animations on controls", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const durations = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll<HTMLElement>("a, button")].slice(0, 20);
      return buttons.map((el) => {
        const s = getComputedStyle(el);
        return Math.max(parseFloat(s.transitionDuration) || 0, parseFloat(s.animationDuration) || 0);
      });
    });
    expect(durations.length).toBeGreaterThan(0);
    // Durations are in seconds. Anything under 1 ms counts as no motion.
    for (const d of durations) expect(d).toBeLessThanOrEqual(0.001);
  });

  test("reduced motion: a button on the sign-in page has no transition", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/sign-in");
    const transition = await page.evaluate(() => {
      const el = document.querySelector("button");
      return el ? getComputedStyle(el).transitionDuration : "none";
    });
    expect(parseFloat(transition)).toBeLessThanOrEqual(0.001);
  });
});
