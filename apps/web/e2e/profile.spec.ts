import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { waitForMessage } from "./fixtures";

const MAGIC_LINK = /(http:\/\/localhost:3100\/api\/auth\/callback\/nodemailer\?[^\s]+)/;
// One address per test: a magic link is single-use, and the outbox keeps earlier messages for the same address.
const EMAIL = "profile-e2e@example.test";
const FORME = "forme-e2e@example.test";
const QUIZ = "quiz-e2e@example.test";
const RESUME_USER = "resume-e2e@example.test";
const EXPORT = "export-e2e@example.test";
const RESUME = path.join(__dirname, "..", "..", "..", "packages", "skills", "fixtures", "made-up-resume.pdf");

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const mail = await waitForMessage((m) => m.to === email && m.subject === "Your ForkFirst sign-in link");
  await page.goto(mail.text?.match(MAGIC_LINK)?.[1] as string);
}

async function setTypeScript(page: Page) {
  await page.goto("/settings/profile");
  await page.getByLabel("TypeScript").selectOption("3");
  await page.getByRole("button", { name: "Save skills" }).click();
  await expect(page.getByText("Your skills are saved.")).toBeVisible();
}

test.describe("skill profile", () => {
  test("a signed-out visitor is sent to sign-in for the profile, resume, account and For me pages", async ({
    page,
  }) => {
    for (const p of ["/settings/profile", "/settings/profile/resume", "/settings/account", "/for-me"]) {
      await page.goto(p);
      await expect(page).toHaveURL(/\/sign-in/);
    }
  });

  test("the form works alone: pick TypeScript at level 3 and see it on the profile", async ({ page }) => {
    await signIn(page, EMAIL);
    await setTypeScript(page);
    await expect(page.getByRole("heading", { name: "Your skills" })).toBeVisible();
    await expect(page.locator("li").filter({ hasText: "TypeScript" }).first()).toContainText("3 · Strong");
  });

  test("the For me page ranks issues for the confirmed skill", async ({ page }) => {
    await signIn(page, FORME);
    await setTypeScript(page);
    await page.goto("/for-me");
    await expect(page.getByRole("heading", { name: "For me" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Fix broken dark mode toggle" })).toBeVisible();
  });

  test("a quiz gives a level, and a second attempt the same day is blocked", async ({ page }) => {
    await signIn(page, QUIZ);
    await page.goto("/settings/profile/quiz/git");
    await page.getByRole("button", { name: "Start quiz" }).click();
    const radios = page.locator('input[type="radio"]');
    await expect(radios.first()).toBeVisible();
    expect(await radios.count()).toBe(48); // 12 questions, four options each
    for (let q = 0; q < 12; q += 1) {
      await radios.nth(q * 4).check();
    }
    await page.getByRole("button", { name: "Finish quiz" }).click();
    await expect(page.getByText(/You scored \d+ of 12/)).toBeVisible();
    await expect(page.getByText("You can retake this quiz tomorrow.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Start quiz" })).toHaveCount(0);
  });

  test("a resume: consent first, then candidates to tick, then only ticked skills are saved", async ({
    page,
  }) => {
    await signIn(page, RESUME_USER);
    await page.goto("/settings/profile/resume");
    await expect(page.getByRole("button", { name: "Read my resume" })).toHaveCount(0);
    await page.getByLabel("I am 18 or over, and I have read the notice above.").check();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.locator('input[type="file"]').setInputFiles(RESUME);
    await page.getByRole("button", { name: "Read my resume" }).click();
    await expect(page.getByText("The file and its text have been deleted.")).toBeVisible();
    await page.getByRole("checkbox", { name: /TypeScript/ }).check();
    await page.getByRole("button", { name: "Save confirmed skills" }).click();
    await expect(page.getByText("Your skills are saved.")).toBeVisible();
    await expect(page.getByText("Resume", { exact: true }).first()).toBeVisible();
  });

  test("the export downloads JSON with the skills, and delete needs the word DELETE", async ({ page }) => {
    await signIn(page, EXPORT);
    await setTypeScript(page);
    const res = await page.request.get("/api/account/export");
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    const body = (await res.json()) as { skills: Array<{ skill: string }>; account: { email: string } };
    expect(body.account.email).toBe(EXPORT);
    expect(body.skills.map((s) => s.skill)).toContain("typescript");

    await page.goto("/settings/account");
    const trigger = page.getByRole("button", { name: "Delete account" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Delete your account?" });
    await expect(dialog).toBeVisible();
    const submit = dialog.getByRole("button", { name: "Delete my account" });
    await dialog.getByLabel("Type DELETE to confirm").fill("delete");
    await expect(submit).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    await trigger.click();
    await dialog.getByLabel("Type DELETE to confirm").fill("DELETE");
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page).toHaveURL(/status=account_deleted/);
    const after = await page.request.get("/api/account/export", { maxRedirects: 0 });
    expect(after.status()).toBe(401);
  });
});
