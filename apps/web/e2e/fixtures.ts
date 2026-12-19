import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const OUTBOX = path.join(__dirname, "..", ".e2e", "outbox.jsonl");

export type FakeMessage = {
  kind: "email" | "telegram" | "push";
  to?: string;
  subject?: string;
  text?: string;
  headers?: Record<string, string>;
  chatId?: string;
  at: string;
};

export function outbox(): FakeMessage[] {
  if (!existsSync(OUTBOX)) return [];
  return readFileSync(OUTBOX, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as FakeMessage);
}

/** Polls the fake outbox until a message matches, so tests never sleep for a fixed time. */
export async function waitForMessage(
  match: (m: FakeMessage) => boolean,
  timeoutMs = 15_000,
): Promise<FakeMessage> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = outbox().filter(match).at(-1);
    if (found) return found;
    if (Date.now() > deadline) throw new Error("no matching message in the fake outbox");
    await new Promise((r) => setTimeout(r, 250));
  }
}
