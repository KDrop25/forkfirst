// One-off job: fills required_skills on existing issues. Run with DATABASE_URL set:
//   pnpm -F @forkfirst/worker backfill:required-skills
import { createDb, runMigrations } from "@forkfirst/db";
import { backfillRequiredSkills } from "./backfill.js";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const { db, pool } = createDb(url);
try {
  await runMigrations(db);
  const result = await backfillRequiredSkills(db);
  console.log(JSON.stringify({ job: "backfill-required-skills", ...result }));
} finally {
  await pool.end();
}
