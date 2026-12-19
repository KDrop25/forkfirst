import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Db } from "./client.js";
import { issueKinds, labelAliases } from "./schema.js";
import { ISSUE_KINDS, LABEL_ALIASES } from "./seed.js";

/** Folder of generated SQL migrations, resolved from both src/ (tests) and dist/ (runtime). */
export const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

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
