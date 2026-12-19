/**
 * Read-only REST call made with the signed-in maintainer's own OAuth token, to check that they are an
 * admin of a repo. The ForkFirst App itself never calls the GitHub API as a writer.
 */
export interface GitHubReadDeps {
  /** https://api.github.com, or GITHUB_API_URL in tests and local QA. */
  baseUrl: string;
  fetch?: typeof fetch;
}

/** Returns { admin } for a repo the token can see, or null when GitHub answers 404 (not found or no access). */
export async function fetchRepoAdmin(
  token: string,
  fullName: string,
  deps: GitHubReadDeps,
): Promise<{ admin: boolean } | null> {
  const doFetch = deps.fetch ?? fetch;
  const [owner, name] = fullName.split("/");
  if (!owner || !name) return null;
  const url = `${deps.baseUrl.replace(/\/+$/, "")}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const res = await doFetch(url, {
    method: "GET",
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      Authorization: `Bearer ${token}`,
      "User-Agent": "ForkFirst",
    },
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub repo lookup failed with status ${res.status}`);
  const body = (await res.json()) as { permissions?: { admin?: boolean } };
  return { admin: body.permissions?.admin === true };
}

/**
 * Full names of the repos this token can see and administer, read from GET /user/repos. Each repo in that
 * list carries the caller's own permissions, so one paged read replaces a call per repo.
 */
export async function listAdminRepos(
  token: string,
  deps: GitHubReadDeps,
  maxPages = 5,
): Promise<Set<string>> {
  const doFetch = deps.fetch ?? fetch;
  const admin = new Set<string>();
  for (let page = 1; page <= maxPages; page += 1) {
    const url = `${deps.baseUrl.replace(/\/+$/, "")}/user/repos?per_page=100&page=${page}&sort=full_name`;
    const res = await doFetch(url, {
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        Authorization: `Bearer ${token}`,
        "User-Agent": "ForkFirst",
      },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`GitHub repo list failed with status ${res.status}`);
    const repos = (await res.json()) as Array<{ full_name?: string; permissions?: { admin?: boolean } }>;
    for (const repo of repos) {
      if (repo.full_name && repo.permissions?.admin === true) admin.add(repo.full_name);
    }
    if (repos.length < 100) break;
  }
  return admin;
}
