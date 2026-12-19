import { describe, expect, it } from "vitest";
import { loadCatalogue } from "./catalogue.js";
import { fetchGithubHistory, mapGithubHistory, ownRepoLevel, pullRequestLevel } from "./github-history.js";

const catalogue = loadCatalogue().skills;

describe("mapGithubHistory rules", () => {
  it("maps own repos: 1 -> level 1, 2 to 4 -> level 2, 5 or more -> level 3", () => {
    expect([1, 2, 4, 5, 12].map(ownRepoLevel)).toEqual([1, 2, 2, 3, 3]);
  });

  it("maps merged PRs to other projects: 1 or 2 -> level 2, 3 or more -> level 3", () => {
    expect([1, 2, 3, 40].map(pullRequestLevel)).toEqual([2, 2, 3, 3]);
  });

  it("takes the higher of the two rules and never goes above level 3", () => {
    const repos = Array.from({ length: 8 }, (_, i) => ({ fullName: `me/r${i}`, language: "Rust" }));
    const prs = Array.from({ length: 30 }, (_, i) => ({ repoFullName: `other/p${i}`, language: "Rust" }));
    const [rust] = mapGithubHistory({ repos, pullRequests: prs }, catalogue);
    expect(rust).toMatchObject({ slug: "rust", level: 3, ownRepos: 8, mergedPullRequests: 30 });
  });

  it("counts each of the user's repos once", () => {
    const repos = [
      { fullName: "me/a", language: "Go" },
      { fullName: "me/a", language: "Go" },
    ];
    const [go] = mapGithubHistory({ repos, pullRequests: [] }, catalogue);
    expect(go).toMatchObject({ slug: "go", level: 1, ownRepos: 1 });
  });

  it("ignores languages the catalogue does not know", () => {
    const out = mapGithubHistory(
      { repos: [{ fullName: "me/x", language: "Jupyter Notebook" }], pullRequests: [] },
      catalogue,
    );
    expect(out).toEqual([]);
  });

  it("maps a pull request language through the catalogue aliases", () => {
    const out = mapGithubHistory(
      { repos: [], pullRequests: [{ repoFullName: "o/p", language: "TypeScript" }] },
      catalogue,
    );
    expect(out).toEqual([expect.objectContaining({ slug: "typescript", level: 2, mergedPullRequests: 1 })]);
  });
});

function jsonResponse(body: unknown, headers: Record<string, string> = {}, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("fetchGithubHistory", () => {
  it("reads own repos, merged PRs and repo languages, then maps them", async () => {
    const calls: string[] = [];
    const fakeFetch = (async (url: string | URL | Request) => {
      const u = String(url);
      calls.push(u);
      if (u.includes("/user/repos")) {
        return jsonResponse([
          { full_name: "me/app", language: "TypeScript", fork: false, archived: false },
          { full_name: "me/fork", language: "Go", fork: true, archived: false },
        ]);
      }
      if (u.includes("/search/issues")) {
        return jsonResponse({ items: [{ repository_url: "https://api.example.test/repos/other/lib" }] });
      }
      if (u.endsWith("/repos/other/lib")) return jsonResponse({ language: "Python" });
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;

    const result = await fetchGithubHistory({
      baseUrl: "https://api.example.test",
      token: "fake-token-for-test",
      login: "me",
      catalogue,
      fetch: fakeFetch,
      pauseMs: 0,
      now: () => new Date("2026-12-19T00:00:00Z"),
    });
    const bySlug = new Map(result.suggestions.map((s) => [s.slug, s.level] as const));
    expect(bySlug.get("typescript")).toBe(1);
    expect(bySlug.has("go")).toBe(false); // forks are not counted
    expect(bySlug.get("python")).toBe(2); // merged PR to someone else's project
    expect(result.truncated).toBe(false);
    expect(calls.some((c) => decodeURIComponent(c).includes("-user:me"))).toBe(true);
  });

  it("keeps what it read and reports truncation when the rate limit is nearly used up", async () => {
    const fakeFetch = (async () =>
      jsonResponse([{ full_name: "me/app", language: "Rust", fork: false, archived: false }], {
        "x-ratelimit-remaining": "3",
      })) as unknown as typeof fetch;
    const result = await fetchGithubHistory({
      baseUrl: "https://api.example.test",
      token: "fake-token-for-test",
      login: "me",
      catalogue,
      fetch: fakeFetch,
      pauseMs: 0,
    });
    // Own repos read before the limit hit are kept; the rest is reported as truncated.
    expect(result.truncated).toBe(true);
    expect(result.suggestions).toEqual([expect.objectContaining({ slug: "rust", level: 1 })]);
  });

  it("reports truncation on a 403 without throwing", async () => {
    const fakeFetch = (async () => new Response("", { status: 403 })) as unknown as typeof fetch;
    const result = await fetchGithubHistory({
      baseUrl: "https://api.example.test",
      token: "fake-token-for-test",
      login: "me",
      catalogue,
      fetch: fakeFetch,
      pauseMs: 0,
    });
    expect(result.truncated).toBe(true);
  });
});
