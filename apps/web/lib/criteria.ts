import { DIFFICULTY_LABELS, type FilterCriteria, ISSUE_KINDS } from "@forkfirst/db";

export { DIFFICULTY_LABELS };

export const KIND_OPTIONS = ISSUE_KINDS.map((k) => k.kind);
export const STAR_STEPS = [0, 10, 100, 1000, 10000] as const;
export const SORTS = ["newest", "score"] as const;
/** Option lists for the filter controls. Passed to client components as props, so they never import the db package. */
export interface FilterOptions {
  kinds: readonly string[];
  difficultyLabels: Record<number, string>;
  starSteps: readonly number[];
}
export const FILTER_OPTIONS: FilterOptions = {
  kinds: KIND_OPTIONS,
  difficultyLabels: DIFFICULTY_LABELS,
  starSteps: STAR_STEPS,
};
export type Sort = (typeof SORTS)[number];

export const EMPTY_CRITERIA: FilterCriteria = {
  languages: [],
  frameworks: [],
  kinds: [],
  difficulties: [],
  minStars: 0,
  minScore: 0,
};

type Raw = Record<string, string | string[] | undefined>;

function values(raw: Raw, key: string): string[] {
  const v = raw[key];
  const list = Array.isArray(v) ? v : v === undefined ? [] : [v];
  return list
    .flatMap((x) => x.split(","))
    .map((x) => x.trim())
    .filter(Boolean);
}

function names(raw: Raw, key: string): string[] {
  const seen = new Set<string>();
  for (const x of values(raw, key)) {
    const clean = x
      .toLowerCase()
      .replace(/[^a-z0-9+#._ -]/g, "")
      .slice(0, 40)
      .trim();
    if (clean) seen.add(clean);
    if (seen.size >= 10) break;
  }
  return [...seen];
}

/**
 * Reads filter criteria from URL-style parameters: lang, fw, kind, diff, stars, score, sort.
 * Unknown or out-of-range values are dropped rather than failing the page.
 */
export function criteriaFromParams(raw: Raw): { criteria: FilterCriteria; sort: Sort } {
  const kinds = values(raw, "kind").filter((k) => KIND_OPTIONS.includes(k));
  const diffs = values(raw, "diff")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 4);
  const stars = Number(Array.isArray(raw.stars) ? raw.stars[0] : (raw.stars ?? 0));
  const score = Number(Array.isArray(raw.score) ? raw.score[0] : (raw.score ?? 0));
  const sortRaw = Array.isArray(raw.sort) ? raw.sort[0] : raw.sort;
  const sort: Sort = sortRaw === "score" ? "score" : "newest";
  return {
    criteria: {
      languages: names(raw, "lang"),
      frameworks: names(raw, "fw"),
      kinds: [...new Set(kinds)],
      difficulties: [...new Set(diffs)],
      minStars: (STAR_STEPS as readonly number[]).includes(stars) ? stars : 0,
      minScore: Number.isFinite(score) ? Math.min(100, Math.max(0, Math.round(score))) : 0,
    },
    sort,
  };
}

/** Builds the URL query string for a set of criteria. Used by the feed and "Save as alert". */
export function criteriaToQuery(c: FilterCriteria, sort?: Sort): string {
  const p = new URLSearchParams();
  if (c.languages.length) p.set("lang", c.languages.join(","));
  if (c.frameworks.length) p.set("fw", c.frameworks.join(","));
  if (c.kinds.length) p.set("kind", c.kinds.join(","));
  if (c.difficulties.length) p.set("diff", c.difficulties.join(","));
  if (c.minStars) p.set("stars", String(c.minStars));
  if (c.minScore) p.set("score", String(c.minScore));
  if (sort && sort !== "newest") p.set("sort", sort);
  return p.toString();
}

/** Reads criteria from a submitted form (saved filter form). Checkbox groups repeat their name. */
export function criteriaFromForm(form: FormData): FilterCriteria {
  const all = (key: string) => form.getAll(key).map(String);
  const { criteria } = criteriaFromParams({
    lang: all("languages"),
    fw: all("frameworks"),
    kind: all("kinds"),
    diff: all("difficulties"),
    stars: String(form.get("minStars") ?? "0"),
    score: String(form.get("minScore") ?? "0"),
  });
  return criteria;
}

export function describeCriteria(c: FilterCriteria): string {
  const parts: string[] = [];
  if (c.languages.length) parts.push(c.languages.join(", "));
  if (c.frameworks.length) parts.push(c.frameworks.join(", "));
  if (c.kinds.length) parts.push(c.kinds.join(", "));
  if (c.difficulties.length) parts.push(c.difficulties.map((d) => DIFFICULTY_LABELS[d]).join(", "));
  if (c.minStars) parts.push(`${c.minStars}+ stars`);
  if (c.minScore) parts.push(`score ${c.minScore}+`);
  return parts.length ? parts.join(" · ") : "Any open issue";
}
