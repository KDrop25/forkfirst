import type { Skill } from "./catalogue.js";
import { findSkillBySpelling } from "./catalogue.js";
import { githubHeaders, ownRepoLevel } from "./github-history.js";
import type { Level } from "./levels.js";

/**
 * Languages for the optional first sign-in step. Reads only the signed-in user's own public, non-fork,
 * non-archived repos (one page of up to 200), and counts the primary language of each. Nothing is saved here:
 * the user ticks the languages they want, and only those are stored.
 */
export interface DetectedLanguage {
  /** Catalogue slug, or null when the language has no catalogue skill. Those are not offered. */
  slug: string;
  /** The language name as GitHub reports it. */
  name: string;
  repos: number;
  /** Suggested level from the same own-repo rule as the GitHub history mapping. */
  level: Level;
}

export interface GithubLanguageDeps {
  /** https://api.github.com, or GITHUB_API_URL. */
  baseUrl: string;
  token: string;
  catalogue: readonly Skill[];
  fetch?: typeof fetch;
}

export interface GithubLanguageResult {
  languages: DetectedLanguage[];
  /** True when GitHub refused or rate-limited the read. The page then offers no languages. */
  truncated: boolean;
}

const PAGE_SIZE = 100;
const MAX_PAGES = 2;

export async function fetchGithubLanguages(deps: GithubLanguageDeps): Promise<GithubLanguageResult> {
  const doFetch = deps.fetch ?? fetch;
  const base = deps.baseUrl.replace(/\/+$/, "");
  const counts = new Map<string, number>();
  let truncated = false;

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const res = await doFetch(
      `${base}/user/repos?affiliation=owner&visibility=public&sort=pushed&per_page=${PAGE_SIZE}&page=${page}`,
      { method: "GET", headers: githubHeaders(deps.token), cache: "no-store" },
    );
    if (res.status === 403 || res.status === 429) {
      truncated = true;
      break;
    }
    if (!res.ok) throw new Error(`GitHub read failed with status ${res.status}`);
    const body = (await res.json()) as Array<{
      full_name: string;
      language: string | null;
      fork: boolean;
      archived: boolean;
    }>;
    const seen = new Set<string>();
    for (const repo of body) {
      if (repo.fork || repo.archived || !repo.language || seen.has(repo.full_name)) continue;
      seen.add(repo.full_name);
      counts.set(repo.language, (counts.get(repo.language) ?? 0) + 1);
    }
    if (body.length < PAGE_SIZE) break;
  }

  const languages: DetectedLanguage[] = [];
  for (const [name, repos] of counts) {
    const slug = findSkillBySpelling(deps.catalogue, name);
    if (!slug) continue;
    languages.push({ slug, name, repos, level: ownRepoLevel(repos) });
  }
  languages.sort((a, b) => b.repos - a.repos || a.name.localeCompare(b.name));
  return { languages, truncated };
}
