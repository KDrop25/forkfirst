/** Kinds every label alias must point at. Extend by adding a row here and a migration if needed. */
export const ISSUE_KINDS: ReadonlyArray<{ kind: string; description: string }> = [
  { kind: "beginner", description: "Explicitly labelled as suitable for newcomers" },
  { kind: "help-wanted", description: "Maintainers asked for outside help" },
  { kind: "bug", description: "Something is broken" },
  { kind: "docs", description: "Documentation work" },
  { kind: "feature", description: "New behaviour or an enhancement" },
  { kind: "tests", description: "Test coverage or test tooling" },
  { kind: "translation", description: "Localisation or translation" },
  { kind: "design", description: "UI, UX or visual work" },
  { kind: "security", description: "Security-related fixes" },
  { kind: "performance", description: "Speed or resource use" },
];

/**
 * Seed label spellings. Keys are normalised aliases (lower case, spaces and underscores turned into dashes),
 * see normalizeLabelKey in apps/worker.
 */
export const LABEL_ALIASES: ReadonlyArray<{ alias: string; kind: string }> = [
  { alias: "good-first-issue", kind: "beginner" },
  { alias: "first-timers-only", kind: "beginner" },
  { alias: "beginner", kind: "beginner" },
  { alias: "beginner-friendly", kind: "beginner" },
  { alias: "easy", kind: "beginner" },
  { alias: "up-for-grabs", kind: "beginner" },
  { alias: "newcomer", kind: "beginner" },
  { alias: "help-wanted", kind: "help-wanted" },
  { alias: "bug", kind: "bug" },
  { alias: "type-bug", kind: "bug" },
  { alias: "documentation", kind: "docs" },
  { alias: "docs", kind: "docs" },
  { alias: "enhancement", kind: "feature" },
  { alias: "feature", kind: "feature" },
  { alias: "feature-request", kind: "feature" },
  { alias: "tests", kind: "tests" },
  { alias: "testing", kind: "tests" },
  { alias: "test", kind: "tests" },
  { alias: "translation", kind: "translation" },
  { alias: "i18n", kind: "translation" },
  { alias: "l10n", kind: "translation" },
  { alias: "design", kind: "design" },
  { alias: "ui", kind: "design" },
  { alias: "ux", kind: "design" },
  { alias: "security", kind: "security" },
  { alias: "performance", kind: "performance" },
];
