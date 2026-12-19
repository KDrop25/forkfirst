import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { waitForMessage } from "./fixtures";

const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const MAGIC_LINK = /(http:\/\/localhost:3100\/api\/auth\/callback\/nodemailer\?[^\s]+)/;
const tag = `ui${Date.now()}`;
const USER_ID = `u-${tag}`;
const EMAIL = `${tag}@example.test`;

function dbOp<T = Record<string, unknown>>(op: string, args: Record<string, unknown> = {}): T {
  const out = execFileSync(process.execPath, [path.join(__dirname, "alerts-db.mjs")], {
    input: JSON.stringify({ op, args }),
    env: {
      ...process.env,
      DATABASE_URL,
      SITE_URL: "http://localhost:3100",
      ALERT_LINK_SECRET: "e2e-only-link-secret-0123456789",
    },
    encoding: "utf8",
  });
  return JSON.parse(out) as T;
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const mail = await waitForMessage((m) => m.to === email && m.subject === "Your ForkFirst sign-in link");
  await page.goto(mail.text?.match(MAGIC_LINK)?.[1] as string);
}

test.describe("delete-confirmation dialog on saved filters", () => {
  test("Escape closes without deleting and returns focus; confirm deletes", async ({ page }) => {
    const email = `dialog-${EMAIL}`;
    const userId = `${USER_ID}-d`;
    dbOp("insertUser", { id: userId, email });
    dbOp("insertFilter", { userId, name: "Rust crates" });
    await signIn(page, email);

    await page.goto("/settings/filters");
    const trigger = page.getByRole("button", { name: "Delete Rust crates" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: 'Delete "Rust crates"?' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(dbOp<string[]>("filterNames", { userId })).toEqual(["Rust crates"]);

    await trigger.click();
    await dialog.getByRole("button", { name: "Delete filter" }).click();
    await expect(page.getByRole("button", { name: "Delete Rust crates" })).toHaveCount(0);
    expect(dbOp<string[]>("filterNames", { userId })).toEqual([]);
    dbOp("deleteUser", { id: userId });
  });
});

test.describe("check-email resend", () => {
  test("the resend button is disabled during the 60 second cooldown", async ({ page }) => {
    const email = `resend-${EMAIL}`;
    await page.goto("/sign-in");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect(page).toHaveURL(/\/sign-in\/check-email/);
    await expect(page.getByText(/Check r•••/)).toBeVisible();
    const resend = page.getByRole("button", { name: /Resend in \d+s/ });
    await expect(resend).toBeDisabled();
  });
});

test.describe("docs copy buttons", () => {
  test("copying the server address announces Copied", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: "http://localhost:3100",
    });
    await page.goto("/docs/mcp");
    await page.getByRole("button", { name: "Copy address" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Copied" })).toBeVisible();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toMatch(/^https?:\/\//);
  });
});
