import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

/** Folder holding skills.yml and quizzes/*.yml. Resolved the same way from src/ (tests) and dist/ (runtime). */
export const dataFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "data");

export const SKILL_CATEGORIES = ["language", "framework", "tool", "area"] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

export interface Skill {
  slug: string;
  name: string;
  category: SkillCategory;
  aliases: string[];
}

export interface QuizQuestion {
  id: string;
  skill: string;
  difficulty: number;
  prompt: string;
  options: string[];
  answer: number;
}

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** Lower-case, single spaces. Used to compare terms; resume matching has its own rules. */
export function normalizeTerm(term: string): string {
  return term.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Validates the skills seed file. Throws with a message that names the bad entry, so CI fails clearly. */
export function parseSkills(yamlText: string): Skill[] {
  const doc = parse(yamlText) as { skills?: unknown } | null;
  if (!doc || !Array.isArray(doc.skills)) throw new Error("skills.yml must have a top-level skills list");
  const slugs = new Set<string>();
  const terms = new Map<string, string>();
  const skills = doc.skills.map((raw, i): Skill => {
    const entry = raw as Partial<Skill> & { aliases?: unknown };
    const where = `skills[${i}] (${String(entry.slug)})`;
    if (typeof entry.slug !== "string" || !SLUG.test(entry.slug)) throw new Error(`${where}: bad slug`);
    if (typeof entry.name !== "string" || !entry.name.trim()) throw new Error(`${where}: missing name`);
    if (!SKILL_CATEGORIES.includes(entry.category as SkillCategory)) {
      throw new Error(`${where}: category must be one of ${SKILL_CATEGORIES.join(", ")}`);
    }
    const aliases = Array.isArray(entry.aliases) ? entry.aliases : [];
    if (!aliases.every((a) => typeof a === "string" && a.trim())) throw new Error(`${where}: bad alias`);
    if (slugs.has(entry.slug)) throw new Error(`${where}: duplicate slug`);
    slugs.add(entry.slug);
    for (const term of [entry.name, ...(aliases as string[])]) {
      const key = normalizeTerm(term);
      const owner = terms.get(key);
      if (owner && owner !== entry.slug) throw new Error(`${where}: term "${term}" is also used by ${owner}`);
      terms.set(key, entry.slug);
    }
    return {
      slug: entry.slug,
      name: entry.name.trim(),
      category: entry.category as SkillCategory,
      aliases: (aliases as string[]).map((a) => a.trim()),
    };
  });
  return skills;
}

/** Validates one quiz file. Every question needs four options, one answer index and a difficulty from 1 to 4. */
export function parseQuizFile(yamlText: string, knownSkills: ReadonlySet<string>): QuizQuestion[] {
  const doc = parse(yamlText) as { skill?: unknown; questions?: unknown } | null;
  if (!doc || typeof doc.skill !== "string") throw new Error("quiz file must name a skill");
  if (!knownSkills.has(doc.skill)) throw new Error(`quiz file: unknown skill ${doc.skill}`);
  if (!Array.isArray(doc.questions)) throw new Error(`quiz ${doc.skill}: questions must be a list`);
  return doc.questions.map((raw, i): QuizQuestion => {
    const q = raw as Partial<QuizQuestion>;
    const where = `quiz ${doc.skill} question ${i} (${String(q.id)})`;
    if (typeof q.id !== "string" || !q.id.trim()) throw new Error(`${where}: missing id`);
    if (!Number.isInteger(q.difficulty) || (q.difficulty as number) < 1 || (q.difficulty as number) > 4) {
      throw new Error(`${where}: difficulty must be 1 to 4`);
    }
    if (typeof q.prompt !== "string" || !q.prompt.trim()) throw new Error(`${where}: missing prompt`);
    if (
      !Array.isArray(q.options) ||
      q.options.length !== 4 ||
      !q.options.every((o) => typeof o === "string")
    ) {
      throw new Error(`${where}: needs exactly four string options`);
    }
    if (!Number.isInteger(q.answer) || (q.answer as number) < 0 || (q.answer as number) > 3) {
      throw new Error(`${where}: answer must be an index from 0 to 3`);
    }
    return {
      id: q.id,
      skill: doc.skill as string,
      difficulty: q.difficulty as number,
      prompt: q.prompt,
      options: q.options as string[],
      answer: q.answer as number,
    };
  });
}

export interface Catalogue {
  skills: Skill[];
  questions: QuizQuestion[];
}

/** Loads skills.yml and every quiz file from the data folder, validating all of it. */
export function loadCatalogue(folder: string = dataFolder): Catalogue {
  const skills = parseSkills(readFileSync(join(folder, "skills.yml"), "utf8"));
  const known = new Set(skills.map((s) => s.slug));
  const quizDir = join(folder, "quizzes");
  const questions: QuizQuestion[] = [];
  const ids = new Set<string>();
  for (const file of readdirSync(quizDir)
    .filter((f) => f.endsWith(".yml"))
    .sort()) {
    for (const q of parseQuizFile(readFileSync(join(quizDir, file), "utf8"), known)) {
      if (ids.has(q.id)) throw new Error(`duplicate quiz question id ${q.id}`);
      ids.add(q.id);
      questions.push(q);
    }
  }
  return { skills, questions };
}

/** Maps free text (a GitHub language name, a framework hint, a label) to a skill slug, or null. */
export function findSkillBySpelling(catalogue: readonly Skill[], text: string): string | null {
  const key = normalizeTerm(text);
  if (!key) return null;
  for (const skill of catalogue) {
    if (normalizeTerm(skill.name) === key) return skill.slug;
    if (skill.aliases.some((a) => normalizeTerm(a) === key)) return skill.slug;
  }
  return null;
}
