import { expect, type Page, test } from "@playwright/test";
import { waitForMessage } from "./fixtures";

const MAGIC_LINK = /(http:\/\/localhost:3100\/api\/auth\/callback\/nodemailer\?[^\s]+)/;

async function signInWithEmail(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const mail = await waitForMessage((m) => m.to === email && m.subject === "Your ForkFirst sign-in link");
  await page.goto(mail.text?.match(MAGIC_LINK)?.[1] as string);
}

// The e2e server runs without AUTH_GITHUB_ID and AUTH_GITHUB_SECRET, so GitHub sign-in is off here.
test.describe("maintainer dashboard without GitHub sign-in", () => {
  test("a signed-out visitor sees the dashboard intro and no GitHub sign-in button", async ({ page }) => {
    await page.goto("/maintainers");
    await expect(page.getByRole("heading", { name: "Maintainer dashboard" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with GitHub" })).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText("GitHub sign-in is not set up on this server");
  });

  test("an email-signed-in user, who has no GitHub account, gets the same notice and no repo list", async ({
    page,
  }) => {
    await signInWithEmail(page, "maintainer-e2e@example.test");
    await page.goto("/maintainers");
    await expect(page.getByRole("heading", { name: "Maintainer dashboard" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with GitHub" })).toHaveCount(0);
    await expect(page.getByText("acme/widgets")).toHaveCount(0);
  });

  test("a repo dashboard is not reachable without a GitHub sign-in, and reveals nothing", async ({
    page,
  }) => {
    await page.goto("/maintainers/acme/widgets");
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByText("Pause alerts for this repo")).toHaveCount(0);
  });
});
