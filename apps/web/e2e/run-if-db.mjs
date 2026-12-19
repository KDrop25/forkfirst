// `pnpm test` for the web app. The end-to-end suite needs a disposable Postgres 16 (E2E_DATABASE_URL).
// Without one it prints why and passes, so the monorepo test run stays green on machines with no database.
import { spawnSync } from "node:child_process";

if (!process.env.E2E_DATABASE_URL) {
  console.log("web e2e skipped: set E2E_DATABASE_URL to a disposable Postgres 16 to run it.");
  process.exit(0);
}
const result = spawnSync("playwright test", { stdio: "inherit", shell: true });
process.exit(result.status ?? 1);
