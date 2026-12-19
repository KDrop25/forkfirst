import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Db } from "./client.js";
import { issueKinds, labelAliases } from "./schema.js";
import { ISSUE_KINDS, LABEL_ALIASES } from "./seed.js";

/** Folder of generated SQL migrations, resolved from both src/ (tests) and dist/ (runtime). */
// Plain path maths, not new URL(..., import.meta.url): Next.js would otherwise try to bundle it as an asset.
export const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

export async function runMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder });
}

/** Inserts the kinds and label aliases. Safe to run on every start. */
export async function seedReferenceData(db: Db): Promise<void> {
  await db
    .insert(issueKinds)
    .values([...ISSUE_KINDS])
    .onConflictDoNothing();
  await db
    .insert(labelAliases)
    .values(LABEL_ALIASES.map((a) => ({ ...a, source: "seed" })))
    .onConflictDoNothing();
}
