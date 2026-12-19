import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Clears the fake outbox before the suite. The database itself is reset by reset-db.mjs before the server starts. */
export default async function globalSetup(): Promise<void> {
  const outbox = path.join(__dirname, "..", ".e2e", "outbox.jsonl");
  mkdirSync(path.dirname(outbox), { recursive: true });
  writeFileSync(outbox, "");
}
