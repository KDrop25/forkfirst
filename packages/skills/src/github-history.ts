import type { Skill } from "./catalogue.js";
import { findSkillBySpelling } from "./catalogue.js";
import type { Level } from "./levels.js";

/**
 * GitHub history mapping (opt-in). Uses the signed-in user's own OAuth token, read-only calls only.
 *
 * Inputs: the user's public, non-fork, non-archived repos they own, and their merged pull requests to
 * repos they do not own. Each repo contributes its primary language.
 *
 * Rules, per catalogue skill:
 *   own repos:      1 repo -> level 1; 2 to 4 repos -> level 2; 5 or more -> level 3
 *   merged PRs:     1 or 2 merged PRs to other projects -> level 2; 3 or more -> level 3
 *   result:         the higher of the two, capped at 3. Level 4 needs a quiz or a self-rating.
 * Every suggestion is stored unconfirmed; the user confirms it on the profile page.
 */
export const GITHUB_MAX_LEVEL = 3;
export const GITHUB_CACHE_DAYS = 7;

export interface HistoryRepo {
  fullName: string;
  language: string | null;
}

export interface HistoryPullRequest {
  repoFullName: string;
  language: string | null;
}

export interface GithubSuggestion {
  slug: string;
  level: Level;
  ownRepos: number;
  mergedPullRequests: number;
}

export function ownRepoLevel(repos: number): Level {
  if (repos >= 5) return 3;
  if (repos >= 2) return 2;
  return 1;
}

export function pullRequestLevel(merged: number): Level {
  if (merged >= 3) return 3;
  return 2;
}

/** Pure mapping. Repos and pull requests are already filtered to the rules above by the caller. */
export function mapGithubHistory(
  input: { repos: readonly HistoryRepo[]; pullRequests: readonly HistoryPullRequest[] },
  catalogue: readonly Skill[],
): GithubSuggestion[] {
  const own = new Map<string, number>();
  const merged = new Map<string, number>();
  const bump = (map: Map<string, number>, slug: string) => map.set(slug, (map.get(slug) ?? 0) + 1);
  const seenRepo = new Set<string>();
  for (const repo of input.repos) {
    if (!repo.language || seenRepo.has(repo.fullName)) continue;
    seenRepo.add(repo.fullName);
    const slug = findSkillBySpelling(catalogue, repo.language);
    if (slug) bump(own, slug);
  }
  for (const pr of input.pullRequests) {
    if (!pr.language) continue;
    const slug = findSkillBySpelling(catalogue, pr.language);
    if (slug) bump(merged, slug);
  }
  const slugs = new Set([...own.keys(), ...merged.keys()]);
  const out: GithubSuggestion[] = [];
  for (const slug of slugs) {
    const ownCount = own.get(slug) ?? 0;
    const prCount = merged.get(slug) ?? 0;
    const level = Math.min(
      GITHUB_MAX_LEVEL,
      Math.max(ownRepoLevel(ownCount), prCount > 0 ? pullRequestLevel(prCount) : 1),
    ) as Level;
    out.push({ slug, level, ownRepos: ownCount, mergedPullRequests: prCount });
  }
  return out.sort((a, b) => b.level - a.level || a.slug.localeCompare(b.slug));
}

export interface GithubReadDeps {
  /** https://api.github.com, or GITHUB_API_URL. */
  baseUrl: string;
  /** Skill catalogue used to turn language names into slugs. */
  catalogue: readonly Skill[];
  token: string;
  login: string;
  fetch?: typeof fetch;
  now?: () => Date;
  /** Pause between language lookups. Tests set 0. */
  pauseMs?: number;
  /** Max distinct repos looked up for their language. Keeps the call count predictable. */
  maxRepoLookups?: number;
}

export interface GithubHistoryResult {
  suggestions: GithubSuggestion[];
  /** True when a limit or the rate limit stopped the reads early. The user sees a note. */
  truncated: boolean;
  fetchedAt: Date;
}

const MIN_REMAINING = 10;

export function githubHeaders(token: string): HeadersInit {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    Authorization: `Bearer ${token}`,
    "User-Agent": "ForkFirst",
  };
}

/** Reads GitHub with the user's token and maps the result. Stops early when the rate limit runs low. */
export async function fetchGithubHistory(deps: GithubReadDeps): Promise<GithubHistoryResult> {
  const doFetch = deps.fetch ?? fetch;
  const base = deps.baseUrl.replace(/\/+$/, "");
  const now = deps.now ?? (() => new Date());
  const maxLookups = deps.maxRepoLookups ?? 30;
  let truncated = false;
  let remaining = Number.POSITIVE_INFINITY;

  const get = async (url: string): Promise<unknown | null> => {
    if (remaining <= MIN_REMAINING) {
      truncated = true;
      return null;
    }
    const res = await doFetch(url, { method: "GET", headers: githubHeaders(deps.token), cache: "no-store" });
    const left = res.headers.get("x-ratelimit-remaining");
    if (left !== null) remaining = Number(left);
    if (res.status === 403 || res.status === 429) {
      truncated = true;
      return null;
    }
    if (!res.ok) throw new Error(`GitHub read failed with status ${res.status}`);
    return res.json();
  };

  // 1. Public repos the user owns (max 300).
  const repos: HistoryRepo[] = [];
  for (let page = 1; page <= 3; page += 1) {
    const body = (await get(
      `${base}/user/repos?affiliation=owner&visibility=public&per_page=100&page=${page}`,
    )) as Array<{ full_name: string; language: string | null; fork: boolean; archived: boolean }> | null;
    if (!body) break;
    for (const r of body) {
      if (!r.fork && !r.archived) repos.push({ fullName: r.full_name, language: r.language });
    }
    if (body.length < 100) break;
  }

  // 2. Merged pull requests to repos the user does not own (max 100, one page).
  const search = (await get(
    `${base}/search/issues?q=${encodeURIComponent(`is:pr is:merged author:${deps.login} -user:${deps.login}`)}&per_page=100`,
  )) as { items: Array<{ repository_url: string }> } | null;
  const prRepos = (search?.items ?? []).map((item) => item.repository_url.replace(/^.*\/repos\//, ""));
  const distinct = [...new Set(prRepos)];
  const languageByRepo = new Map<string, string | null>();
  const pause = deps.pauseMs ?? 250;
  for (const fullName of distinct.slice(0, maxLookups)) {
    if (pause > 0) await new Promise((r) => setTimeout(r, pause));
    const [owner = "", name = ""] = fullName.split("/");
    const repo = (await get(`${base}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`)) as {
      language: string | null;
    } | null;
    if (!repo) break;
    languageByRepo.set(fullName, repo.language);
  }
  if (distinct.length > maxLookups) truncated = true;
  const pullRequests: HistoryPullRequest[] = prRepos
    .filter((name) => languageByRepo.has(name))
    .map((name) => ({ repoFullName: name, language: languageByRepo.get(name) ?? null }));

  return {
    suggestions: mapGithubHistory({ repos, pullRequests }, deps.catalogue),
    truncated,
    fetchedAt: now(),
  };
}

/** The signed-in user's GitHub login, from GET /user with their own token. Needed to build the PR search. */
export async function fetchGithubLogin(
  baseUrl: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/user`, {
    method: "GET",
    headers: githubHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`GitHub user lookup failed with status ${res.status}`);
  const body = (await res.json()) as { login?: unknown };
  if (typeof body.login !== "string" || !/^[A-Za-z0-9-]+$/.test(body.login)) {
    throw new Error("GitHub user lookup returned no login");
  }
  return body.login;
}
