import { type Catalogue, LEVELS, loadCatalogue, type SealKeys, sealKeysFromEnv } from "@forkfirst/skills";

/** Skill level words (Learning to Expert), used for a person's own level, not for an issue's difficulty. */
export const SKILL_LEVEL_LABELS: Record<number, string> = Object.fromEntries(
  LEVELS.map((l) => [l.level, l.label]),
);

let catalogue: Catalogue | null = null;
export function skillCatalogue(): Catalogue {
  catalogue ??= loadCatalogue();
  return catalogue;
}

let keys: SealKeys | null = null;
/** Throws if SKILL_DATA_KEY is missing. Skill pages then show a notice instead of working on data. */
export function skillKeys(): SealKeys {
  keys ??= sealKeysFromEnv();
  return keys;
}

export function skillKeysConfigured(): boolean {
  return Boolean(process.env.SKILL_DATA_KEY);
}
