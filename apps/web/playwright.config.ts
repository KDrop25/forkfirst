import { randomBytes } from "node:crypto";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const BASE_URL = `http://localhost:${PORT}`;

// Throwaway local database only. Set E2E_DATABASE_URL to a disposable Postgres 16 (it is wiped on every run).
// Other values are test-only and point at the fake transport.
const TEST_ENV = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
  SITE_URL: BASE_URL,
  AUTH_SECRET: "e2e-only-auth-secret-not-for-production",
  ALERT_LINK_SECRET: "e2e-only-link-secret-0123456789",
  ALERT_FROM_EMAIL: "ForkFirst <alerts@example.test>",
  ALERT_TRANSPORT: "fake",
  ADMIN_EMAILS: "admin@example.test,admin-visual@example.test",
  FAKE_OUTBOX_FILE: path.join(__dirname, ".e2e", "outbox.jsonl"),
  VAPID_PUBLIC_KEY: "",
  VAPID_PRIVATE_KEY: "",
  // Fake Telegram Bot API, started by e2e/alerts-delivery.spec.ts on this port.
  TELEGRAM_BOT_TOKEN: "123456:e2e-fake-token",
  TELEGRAM_WEBHOOK_SECRET: "e2e-telegram-webhook-secret",
  TELEGRAM_API_ROOT: "http://127.0.0.1:3199",
  // Random per run, never written to a file. e2e data is reset on every run, so nothing needs it later.
  SKILL_DATA_KEY: randomBytes(32).toString("base64"),
  SKILL_LLM_ENABLED: "false",
};

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: { baseURL: BASE_URL, trace: "off", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `node e2e/reset-db.mjs && pnpm exec next dev --port ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 180_000,
    env: TEST_ENV as Record<string, string>,
  },
});
