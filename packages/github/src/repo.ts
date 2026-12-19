import type { GitHubClient } from "./client.js";

export interface RepoSnapshot {
  githubId: number;
  fullName: string;
  owner: string;
  name: string;
  primaryLanguage: string | null;
  languages: string[];
  topics: string[];
  license: string | null;
  stars: number;
  archived: boolean;
  fork: boolean;
  pushedAt: Date | null;
  hasContributing: boolean;
  frameworkHints: string[];
  eligible: boolean;
}

/** Manifest file name to ecosystem hint. */
const MANIFEST_HINTS: Record<string, string> = {
  "Cargo.toml": "rust",
  "go.mod": "go",
  Gemfile: "ruby",
  "pyproject.toml": "python",
  "requirements.txt": "python",
  "pom.xml": "java",
  "build.gradle": "java",
  "build.gradle.kts": "kotlin",
  "composer.json": "php",
  "mix.exs": "elixir",
};

/** npm dependency name to framework hint. Only these names are recorded. */
const NPM_FRAMEWORKS: Record<string, string> = {
  react: "react",
  next: "next.js",
  vue: "vue",
  nuxt: "nuxt",
  svelte: "svelte",
  "@angular/core": "angular",
  express: "express",
  fastify: "fastify",
  "@nestjs/core": "nestjs",
  vite: "vite",
};

/** Repos are eligible only when they have a licence and are neither archived nor forks. */
export function isEligible(s: Pick<RepoSnapshot, "archived" | "fork" | "license">): boolean {
  return !s.archived && !s.fork && s.license !== null;
}

/** Framework hints from a package.json body (already parsed), keyed by dependency name. */
export function frameworkHintsFromPackageJson(pkg: unknown): string[] {
  if (!pkg || typeof pkg !== "object") return [];
  const deps = {
    ...((pkg as { dependencies?: Record<string, string> }).dependencies ?? {}),
    ...((pkg as { devDependencies?: Record<string, string> }).devDependencies ?? {}),
  };
  const hints = new Set<string>();
  for (const name of Object.keys(deps)) {
    const hint = NPM_FRAMEWORKS[name];
    if (hint) hints.add(hint);
  }
  return [...hints].sort();
}

/**
 * Reads one repo: metadata, languages, whether CONTRIBUTING exists and framework hints from manifests.
 * Returns null when the repo does not exist or is not visible to the token.
 */
export async function fetchRepoSnapshot(
  github: GitHubClient,
  fullName: string,
): Promise<RepoSnapshot | null> {
  const [owner, name] = fullName.split("/");
  if (!owner || !name) return null;

  const response = await github.rest.repos.get({ owner, repo: name }).catch((err: unknown) => {
    if ((err as { status?: number }).status === 404) return null;
    throw err;
  });
  if (!response) return null;
  const meta = response.data;

  const { data: langBytes } = await github.rest.repos.listLanguages({ owner, repo: name });
  const { data: root } = await github.rest.repos.getContent({ owner, repo: name, path: "" });
  const entries = Array.isArray(root) ? root : [];
  const names = new Set(entries.map((e) => e.name));

  const hints = new Set<string>();
  for (const file of names) {
    const hint = MANIFEST_HINTS[file];
    if (hint) hints.add(hint);
  }
  if (names.has("package.json")) {
    const pkgHints = await readPackageJsonHints(github, owner, name);
    for (const h of pkgHints) hints.add(h);
  }

  const snapshot: RepoSnapshot = {
    githubId: Number(meta.id),
    fullName: meta.full_name,
    owner,
    name,
    primaryLanguage: meta.language ?? null,
    languages: Object.keys(langBytes).sort(),
    topics: [...(meta.topics ?? [])].sort(),
    license: meta.license?.spdx_id && meta.license.spdx_id !== "NOASSERTION" ? meta.license.spdx_id : null,
    stars: meta.stargazers_count,
    archived: meta.archived,
    fork: meta.fork,
    pushedAt: meta.pushed_at ? new Date(meta.pushed_at) : null,
    hasContributing: names.has("CONTRIBUTING.md") || names.has("docs"),
    frameworkHints: [...hints].sort(),
    eligible: false,
  };
  snapshot.eligible = isEligible(snapshot);
  return snapshot;
}

async function readPackageJsonHints(github: GitHubClient, owner: string, repo: string): Promise<string[]> {
  try {
    const { data } = await github.rest.repos.getContent({ owner, repo, path: "package.json" });
    if (Array.isArray(data) || data.type !== "file" || !data.content) return [];
    const json = JSON.parse(Buffer.from(data.content, "base64").toString("utf8")) as unknown;
    return frameworkHintsFromPackageJson(json);
  } catch {
    return [];
  }
}
