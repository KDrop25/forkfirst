import { describe, expect, it } from "vitest";
import { loadCatalogue } from "./catalogue.js";
import { fetchGithubLanguages } from "./github-languages.js";

const catalogue = loadCatalogue().skills;

type FakeRepo = { full_name: string; language: string | null; fork?: boolean; archived?: boolean };

/** A fetch double that serves the given pages of repos and records each request URL. */
function mockFetch(pages: Array<FakeRepo[] | number>) {
  const urls: string[] = [];
  const fetchFn = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    const next = pages[urls.length - 1];
    if (next === undefined) return new Response("[]", { status: 200 });
    if (typeof next === "number") return new Response("limit", { status: next });
    return new Response(JSON.stringify(next), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { fetchFn, urls };
}

const deps = (fetchFn: typeof fetch) => ({
  baseUrl: "https://api.example.test/",
  token: "test-token",
  catalogue,
  fetch: fetchFn,
});

describe("fetchGithubLanguages with a mocked fetch", () => {
  it("counts each language across the user's own repos and maps it to a catalogue skill", async () => {
    const repos: FakeRepo[] = [
      { full_name: "me/a", language: "TypeScript" },
      { full_name: "me/b", language: "TypeScript" },
      { full_name: "me/c", language: "Go" },
      { full_name: "me/d", language: null },
    ];
    const { fetchFn, urls } = mockFetch([repos]);
    const result = await fetchGithubLanguages(deps(fetchFn));

    expect(result.truncated).toBe(false);
    expect(result.languages.map((l) => [l.slug, l.name, l.repos, l.level])).toEqual([
      ["typescript", "TypeScript", 2, 2],
      ["go", "Go", 1, 1],
    ]);
    // Only the user's own public repos, sent to the configured base URL with the token.
    expect(urls[0]).toContain("https://api.example.test/user/repos?affiliation=owner&visibility=public");
  });

  it("ignores forks, archived repos and languages with no catalogue skill", async () => {
    const { fetchFn } = mockFetch([
      [
        { full_name: "me/fork", language: "Go", fork: true },
        { full_name: "me/old", language: "Go", archived: true },
        { full_name: "me/odd", language: "Brainfuck" },
        { full_name: "me/rust", language: "Rust" },
      ],
    ]);
    const result = await fetchGithubLanguages(deps(fetchFn));
    expect(result.languages.map((l) => l.slug)).toEqual(["rust"]);
  });

  it("reads a second page only when the first one is full", async () => {
    const full: FakeRepo[] = Array.from({ length: 100 }, (_, i) => ({
      full_name: `me/r${i}`,
      language: "Python",
    }));
    const { fetchFn, urls } = mockFetch([full, [{ full_name: "me/x", language: "Python" }]]);
    const result = await fetchGithubLanguages(deps(fetchFn));
    expect(urls).toHaveLength(2);
    expect(result.languages[0]).toMatchObject({ slug: "python", repos: 101, level: 3 });
  });

  it("returns no languages and marks the result truncated when GitHub rate-limits the read", async () => {
    const { fetchFn } = mockFetch([429]);
    expect(await fetchGithubLanguages(deps(fetchFn))).toEqual({ languages: [], truncated: true });
  });

  it("throws on other failures so the caller can show an error", async () => {
    const { fetchFn } = mockFetch([500]);
    await expect(fetchGithubLanguages(deps(fetchFn))).rejects.toThrow("status 500");
  });
});
