import { expect, type Page, test } from "@playwright/test";
import { outbox, waitForMessage } from "./fixtures";

const TESTER = "tester@example.com";
const SECOND = "second@example.com";
const MAGIC_LINK = /(http:\/\/localhost:3100\/api\/auth\/callback\/nodemailer\?[^\s]+)/;

test.describe
  .serial("sign up, save a filter, receive a test alert", () => {
    // One browser session across the serial steps, so the sign-in from step one carries over.
    let page: Page;
    test.beforeAll(async ({ browser }) => {
      page = await (await browser.newContext()).newPage();
    });
    test.afterAll(async () => {
      await page.context().close();
    });

    test("signs up with a magic link sent through the fake transport", async () => {
      await page.goto("/sign-in");
      await page.getByLabel("Email", { exact: true }).fill(TESTER);
      await page.getByRole("button", { name: "Email me a sign-in link" }).click();
      await expect(page).toHaveURL(/\/sign-in\/check-email/);

      const mail = await waitForMessage(
        (m) => m.kind === "email" && m.to === TESTER && m.subject === "Your ForkFirst sign-in link",
      );
      const link = mail.text?.match(MAGIC_LINK)?.[1];
      expect(link, "magic link in the email").toBeTruthy();

      await page.goto(link as string);
      await expect(page.getByRole("banner").getByRole("link", { name: "Saved filters" })).toBeVisible();
    });

    test("saves a filter from the feed and sends a test alert", async () => {
      await page.goto("/?lang=typescript&kind=bug");
      await expect(page.getByRole("link", { name: "Fix broken dark mode toggle" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Add docs for the widget API" })).toHaveCount(0);

      await page.getByRole("link", { name: "Save as alert" }).click();
      await expect(page).toHaveURL(/\/settings\/filters\/new\?/);
      await page.getByLabel("Filter name").fill("TypeScript bugs");
      await page.getByRole("button", { name: "Save filter" }).click();
      await expect(page).toHaveURL(/\/settings\/filters\/\d+\?saved=1/);
      await expect(page.getByText("Filter saved.")).toBeVisible();

      await page.getByRole("button", { name: "Send test alert" }).click();
      await expect(page).toHaveURL(/test=email%3Asent/);
      await expect(page.getByRole("heading", { name: "Test alert" })).toBeVisible();
      await expect(page.locator("li").filter({ hasText: "Sent" }).first()).toBeVisible();

      const sent = await waitForMessage(
        (m) => m.kind === "email" && m.to === TESTER && (m.text ?? "").includes("TypeScript bugs"),
      );
      expect(sent.headers?.["List-Unsubscribe"]).toMatch(/\/api\/alerts\/unsubscribe\?t=/);
      expect(sent.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
      expect(sent.text).toContain("Pause alerts for 7 days:");
      expect(sent.text).toContain("Unsubscribe this channel:");
    });

    test("never sends to an address that has not confirmed", async () => {
      await page.goto("/settings/alerts");
      await page.getByLabel("Add another email address").fill(SECOND);
      await page.getByRole("button", { name: "Send confirmation" }).click();
      await expect(page.getByRole("status").filter({ hasText: "We sent a confirmation link" })).toBeVisible();
      await waitForMessage((m) => m.to === SECOND && m.subject === "Confirm your ForkFirst alert address");
      await expect(page.getByText("Waiting for confirmation")).toBeVisible();

      await page
        .getByRole("navigation", { name: "Account" })
        .getByRole("link", { name: "Saved filters" })
        .click();
      await page.getByRole("link", { name: "TypeScript bugs" }).click();
      await page.getByRole("button", { name: "Send test alert" }).click();
      await expect(page).toHaveURL(/test=email%3Asent/);

      const toSecond = outbox().filter((m) => m.to === SECOND);
      expect(toSecond.every((m) => m.subject === "Confirm your ForkFirst alert address")).toBe(true);
      expect(toSecond).toHaveLength(1);
    });
  });
