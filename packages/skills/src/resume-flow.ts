import type { Skill } from "./catalogue.js";
import { extractResumeText, type ResumeKind } from "./extract.js";
import type { Level } from "./levels.js";
import { type LlamaConfig, llamaConfigFromEnv, suggestSkillsWithLlama } from "./llm.js";
import { matchResumeText } from "./resume.js";

export interface ResumeCandidate {
  slug: string;
  name: string;
  category: Skill["category"];
  /** Level suggested from the mention count (1 to 3). The user can change it before saving. */
  level: Level;
  /** Where the suggestion came from. */
  via: "text" | "model";
}

export interface ResumeAnalysis {
  kind: ResumeKind;
  candidates: ResumeCandidate[];
}

/**
 * Reads an uploaded resume in memory and returns candidate skills. Returns skill slugs, levels and sources
 * only. No text, no snippets and no file are returned, stored or logged. The byte array is zeroed before
 * the function returns, so the caller cannot use it after this call.
 */
export async function analyseResume(
  bytes: Uint8Array,
  catalogue: readonly Skill[],
  llm: LlamaConfig = llamaConfigFromEnv(),
  fetchImpl: typeof fetch = fetch,
): Promise<ResumeAnalysis> {
  let text: string;
  let kind: ResumeKind;
  try {
    ({ text, kind } = await extractResumeText(bytes));
  } finally {
    if (bytes.byteLength > 0) bytes.fill(0);
  }
  const byText = matchResumeText(text, catalogue);
  const found = new Map<string, ResumeCandidate>();
  for (const m of byText) {
    found.set(m.slug, {
      slug: m.slug,
      name: m.name,
      category: m.category,
      level: m.suggestedLevel,
      via: "text",
    });
  }
  // The optional model only adds slugs the text rules missed. It is off unless SKILL_LLM_ENABLED=true.
  const extra = await suggestSkillsWithLlama(text, catalogue, llm, fetchImpl);
  for (const slug of extra) {
    if (found.has(slug)) continue;
    const skill = catalogue.find((s) => s.slug === slug);
    if (!skill) continue;
    found.set(slug, { slug, name: skill.name, category: skill.category, level: 1, via: "model" });
  }
  return { kind, candidates: [...found.values()] };
}
