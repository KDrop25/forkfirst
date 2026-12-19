import { expect, test } from "@playwright/test";

const countLabel = (n: number) => `Show ${n.toLocaleString("en-GB")} ${n === 1 ? "issue" : "issues"}`;

test.describe("mobile filter sheet", () => {
  test.use({ viewport: { width: 375, height: 800 } });

  test("stages changes, shows the live count, discards on Escape and applies on the footer button", async ({
    page,
  }) => {
    await page.goto("/");
    const trigger = page.getByRole("button", { name: /^Filters/ });
    await expect(trigger).toBeVisible();
    await trigger.click();

    const sheet = page.getByRole("dialog", { name: "Filters" });
    await expect(sheet).toBeVisible();
    const submit = sheet.getByRole("button", { name: /^Show / });
    await sheet.getByRole("checkbox", { name: "bug", exact: true }).check();

    // The footer count follows the staged value, taken from the same count the server computes.
    const expected = (await (await page.request.get("/api/feed/count?kind=bug")).json()) as { total: number };
    await expect(submit).toHaveText(countLabel(expected.total));

    // Nothing has been applied: the URL is unchanged.
    expect(new URL(page.url()).search).toBe("");

    // Escape closes and discards the staged change, and focus returns to the trigger.
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(sheet.getByRole("checkbox", { name: "bug", exact: true })).not.toBeChecked();
    await page.keyboard.press("Escape");

    // Applying from the footer navigates with the filter in the URL, and the trigger shows the count.
    await trigger.click();
    await sheet.getByRole("checkbox", { name: "bug", exact: true }).check();
    await expect(submit).toHaveText(countLabel(expected.total));
    await submit.click();
    await expect(page).toHaveURL(/[?&]kind=bug/);
    await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
  });

  test("keeps Tab inside the open sheet", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /^Filters/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    await expect(sheet).toBeVisible();
    for (let i = 0; i < 30; i += 1) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() => !!document.activeElement?.closest("dialog"));
      expect(inside).toBe(true);
    }
  });

  test("reduced motion: the sheet fades in with no slide", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.getByRole("button", { name: /^Filters/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    await expect(sheet).toBeVisible();
    const animation = await sheet.evaluate((el) => getComputedStyle(el).animationName);
    expect(animation).toBe("sheet-fade");
    expect(await sheet.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
  });

  test("motion is on by default: the sheet slides up", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    await page.getByRole("button", { name: /^Filters/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    await expect(sheet).toBeVisible();
    expect(await sheet.evaluate((el) => getComputedStyle(el).animationName)).toBe("sheet-in");
  });
});

test.describe("desktop layout", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("the sidebar is shown and the sheet trigger is hidden", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("complementary", { name: "Filters" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Filters/ })).toBeHidden();
  });
});
