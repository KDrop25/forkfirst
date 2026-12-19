import { expect, type Page, test } from "@playwright/test";
import { waitForMessage } from "./fixtures";

const ADMIN = "admin@example.test";
const MAGIC_LINK = /(http:\/\/localhost:3100\/api\/auth\/callback\/nodemailer\?[^\s]+)/;

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const mail = await waitForMessage((m) => m.to === email && m.subject === "Your ForkFirst sign-in link");
  await page.goto(mail.text?.match(MAGIC_LINK)?.[1] as string);
}

test.describe("similar issues", () => {
  test("the issue page lists open issues that share words, and not the issue itself", async ({ page }) => {
    await page.goto("/issues/1");
    await expect(page.getByRole("heading", { name: "Similar issues" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Dark theme toggle ignores the saved cookie" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Fix broken dark mode toggle" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Add docs for the widget API" })).toHaveCount(0);
  });
});

test.describe("label alias review", () => {
  test("a visitor who is not an admin sees the not-found page and no review content", async ({ page }) => {
    await page.goto("/admin/label-aliases");
    await expect(page.getByText("could not be found", { exact: false })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Label aliases for review" })).toHaveCount(0);
    await expect(page.getByText("needs-help", { exact: true })).toHaveCount(0);
  });

  test("an admin accepts one proposal and rejects another; both leave the pending list", async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto("/admin/label-aliases");
    await expect(page.getByRole("heading", { name: "Label aliases for review" })).toBeVisible();
    await expect(page.getByText("needs-help", { exact: true })).toBeVisible();

    const needsHelp = page.locator("li").filter({ hasText: "needs-help" });
    await needsHelp.getByRole("button", { name: "Accept alias" }).click();
    await expect(page.getByText("needs-help", { exact: true })).toHaveCount(0);

    const wontfix = page.locator("li").filter({ hasText: "wontfix" });
    await wontfix.getByRole("button", { name: "Reject" }).click();
    await expect(page.getByText("wontfix", { exact: true })).toHaveCount(0);
    await expect(page.getByText("area-docs", { exact: true })).toBeVisible();
  });
});
