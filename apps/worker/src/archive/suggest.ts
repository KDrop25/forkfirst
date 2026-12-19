/**
 * Keyword rules that suggest a kind for a label nobody has aliased yet. The first matching rule wins.
 * Suggestions only fill the review queue: an admin accepts or rejects each one.
 * Input is a normalised label key (lower case, dashes), see normalizeLabelKey.
 */
const SUGGESTIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/good-first|first-timers?|beginner|newcomer|starter|^easy|up-for-grabs|low-hanging/, "beginner"],
  [/help-wanted|contributions?-welcome|needs?-help|volunteer/, "help-wanted"],
  [/security|vulnerab|cve|xss|csrf|injection/, "security"],
  [/perf|speed|slow|latency|optimi[sz]/, "performance"],
  [/i18n|l10n|translat|locali[sz]/, "translation"],
  [/test|coverage|e2e/, "tests"],
  [/doc|readme|guide|tutorial|wiki/, "docs"],
  [/design|\bux\b|\bui\b|a11y|accessib|visual|css|theme/, "design"],
  [/bug|broken|regression|crash|defect|error/, "bug"],
  [/feat|enhance|improv|request|proposal/, "feature"],
];

export function suggestKind(labelKey: string): string | null {
  for (const [pattern, kind] of SUGGESTIONS) {
    if (pattern.test(labelKey)) return kind;
  }
  return null;
}
