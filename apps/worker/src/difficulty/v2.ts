import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Plain-text rules for difficulty, read from config/difficulty-rules.json. Contributors tune weights there. */
export interface DifficultyRules {
  version: 2;
  /** Starting level before any signal. */
  base: number;
  min: number;
  max: number;
  /** Weight per issue kind (kinds come from label aliases). */
  kinds: Record<string, number>;
  keywords: Array<{ name: string; pattern: string; where: "title" | "body" | "any"; weight: number }>;
  /** Weight added once the body reaches minChars. */
  bodyLength: Array<{ minChars: number; weight: number }>;
  /** Weight added once the count of named files and components reaches minCount. */
  namedThings: Array<{ minCount: number; weight: number }>;
  /** Weight added once the repo reaches minStars (repo size proxy). */
  repoStars: Array<{ minStars: number; weight: number }>;
}

export interface DifficultyV2Input {
  kinds: readonly string[];
  title: string;
  body: string;
  bodyLength: number;
  repoStars: number;
}

export interface DifficultyV2Result {
  level: number;
  score: number;
  signals: Array<{ name: string; weight: number }>;
  namedThings: number;
}

const DEFAULT_RULES_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "config",
  "difficulty-rules.json",
);

const WHERE = new Set(["title", "body", "any"]);
const FILE_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "go",
  "rs",
  "rb",
  "java",
  "kt",
  "swift",
  "c",
  "h",
  "cc",
  "cpp",
  "hpp",
  "cs",
  "php",
  "ex",
  "exs",
  "md",
  "mdx",
  "json",
  "yml",
  "yaml",
  "toml",
  "sql",
  "sh",
  "html",
  "css",
  "scss",
  "vue",
  "svelte",
]);
const FILE_RE = /(?<![\w/.-])((?:[\w.-]+\/)*[\w-]+\.([a-z0-9]{1,5}))(?![\w/-])/gi;
/** Framework names written with a .js suffix. They are not files. */
const NOT_FILES = /^(node|vue|next|nuxt|express|three|d3|react|angular|backbone|ember|chart)\.js$/i;
const COMPONENT_RE = /`([A-Z][A-Za-z0-9]+)(?:\(\))?`/g;

function fail(msg: string): never {
  throw new Error(`difficulty rules: ${msg}`);
}

function num(v: unknown, where: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) fail(`${where} must be a finite number`);
  return v;
}

function arr(v: unknown, where: string): unknown[] {
  if (!Array.isArray(v)) fail(`${where} must be an array`);
  return v;
}

/** Checks a parsed rules file and returns it typed. Throws with the first problem found. */
export function parseDifficultyRules(json: unknown): DifficultyRules {
  if (!json || typeof json !== "object") fail("file must hold a JSON object");
  const r = json as Record<string, unknown>;
  if (r.version !== 2) fail("version must be 2");
  const min = num(r.min, "min");
  const max = num(r.max, "max");
  if (min < 1 || max > 4 || min > max) fail("min and max must sit inside 1 to 4 with min <= max");

  const kinds = r.kinds as Record<string, unknown>;
  if (!kinds || typeof kinds !== "object") fail("kinds must be an object");
  for (const [k, w] of Object.entries(kinds)) num(w, `kinds.${k}`);

  const keywords = arr(r.keywords, "keywords").map((k, i) => {
    const e = k as Record<string, unknown>;
    if (typeof e.name !== "string" || typeof e.pattern !== "string")
      fail(`keywords[${i}] needs name and pattern`);
    if (!WHERE.has(e.where as string)) fail(`keywords[${i}].where must be title, body or any`);
    try {
      new RegExp(e.pattern as string, "i");
    } catch {
      fail(`keywords[${i}].pattern is not a valid regular expression`);
    }
    return {
      name: e.name as string,
      pattern: e.pattern as string,
      where: e.where as "title" | "body" | "any",
      weight: num(e.weight, `keywords[${i}].weight`),
    };
  });

  const steps = (key: string, field: string) =>
    arr(r[key], key).map((s, i) => {
      const e = s as Record<string, unknown>;
      return {
        [field]: num(e[field], `${key}[${i}].${field}`),
        weight: num(e.weight, `${key}[${i}].weight`),
      };
    });

  return {
    version: 2,
    base: num(r.base, "base"),
    min,
    max,
    kinds: kinds as Record<string, number>,
    keywords,
    bodyLength: steps("bodyLength", "minChars") as Array<{ minChars: number; weight: number }>,
    namedThings: steps("namedThings", "minCount") as Array<{ minCount: number; weight: number }>,
    repoStars: steps("repoStars", "minStars") as Array<{ minStars: number; weight: number }>,
  };
}

export function loadDifficultyRules(path: string = DEFAULT_RULES_PATH): DifficultyRules {
  return parseDifficultyRules(JSON.parse(readFileSync(path, "utf8")) as unknown);
}

/** Distinct files named in the text (paths with a known extension) plus distinct backticked component names. */
export function countNamedThings(title: string, body: string): number {
  const text = `${title}\n${body}`;
  const files = new Set<string>();
  for (const m of text.matchAll(FILE_RE)) {
    const ext = m[2]?.toLowerCase() ?? "";
    const name = m[1] ?? "";
    if (FILE_EXTENSIONS.has(ext) && !NOT_FILES.test(name)) files.add(name.toLowerCase());
  }
  const components = new Set<string>();
  for (const m of body.matchAll(COMPONENT_RE)) components.add(m[1] ?? "");
  return files.size + components.size;
}

/**
 * Difficulty v2, rules only. Start at `base`, add the weight of every signal that fires, round to the
 * nearest whole number and clamp to the rules' min and max. The signals are returned so a rule can be checked.
 */
export function difficultyV2(input: DifficultyV2Input, rules: DifficultyRules): DifficultyV2Result {
  const signals: Array<{ name: string; weight: number }> = [];
  const add = (name: string, weight: number) => {
    if (weight !== 0) signals.push({ name, weight });
  };

  for (const kind of new Set(input.kinds)) {
    const w = rules.kinds[kind];
    if (w !== undefined) add(`kind:${kind}`, w);
  }

  for (const k of rules.keywords) {
    const re = new RegExp(k.pattern, "i");
    const hit =
      ((k.where === "title" || k.where === "any") && re.test(input.title)) ||
      ((k.where === "body" || k.where === "any") && re.test(input.body));
    if (hit) add(`keyword:${k.name}`, k.weight);
  }

  // Every threshold that is reached adds its weight, so a long body with many named files earns each step.
  for (const s of rules.bodyLength)
    if (input.bodyLength >= s.minChars) add(`body-length:${s.minChars}`, s.weight);
  const named = countNamedThings(input.title, input.body);
  for (const s of rules.namedThings) if (named >= s.minCount) add(`named:${s.minCount}`, s.weight);
  for (const s of rules.repoStars) if (input.repoStars >= s.minStars) add(`stars:${s.minStars}`, s.weight);

  const total = signals.reduce((sum, s) => sum + s.weight, rules.base);
  const score = Math.round(total * 100) / 100;
  const level = Math.min(rules.max, Math.max(rules.min, Math.round(score)));
  return { level, score, signals, namedThings: named };
}

let defaultRules: DifficultyRules | undefined;

/** The rules from config/difficulty-rules.json, read once per process. */
export function defaultDifficultyRules(): DifficultyRules {
  defaultRules ??= loadDifficultyRules();
  return defaultRules;
}
