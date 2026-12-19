export const OPTOUT_FILE = ".github/forkfirst-optout";
export const OPTOUT_TOPIC = "forkfirst-optout";

export type OptOutResult =
  | { status: "opted_out"; githubId: number; owner: string; name: string; fullName: string }
  | { status: "not_found" }
  | { status: "missing_or_private" }
  | { status: "invalid_name" }
  | { status: "error"; reason: string };

const NAME = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Checks whether a repo's owner opted it out: a file `.github/forkfirst-optout` on the default branch,
 * or the topic `forkfirst-optout`. Read-only GitHub API calls. ForkFirst never writes to GitHub.
 */
export async function checkOptOut(
  fullNameInput: string,
  opts: { fetch?: FetchLike; token?: string; apiBase?: string } = {},
): Promise<OptOutResult> {
  const fullName = fullNameInput.trim();
  if (!NAME.test(fullName)) return { status: "invalid_name" };
  const doFetch: FetchLike = opts.fetch ?? fetch;
  const base = opts.apiBase ?? "https://api.github.com";
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "forkfirst-optout-check",
  };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;

  try {
    const repoRes = await doFetch(`${base}/repos/${fullName}`, { headers });
    if (repoRes.status === 404) return { status: "missing_or_private" };
    if (!repoRes.ok) return { status: "error", reason: `github_${repoRes.status}` };
    const repo = (await repoRes.json()) as {
      id: number;
      private: boolean;
      full_name: string;
      owner: { login: string };
      name: string;
    };
    if (repo.private) return { status: "missing_or_private" };

    const meta = { githubId: repo.id, owner: repo.owner.login, name: repo.name, fullName: repo.full_name };
    const file = await doFetch(`${base}/repos/${fullName}/contents/${OPTOUT_FILE}`, { headers });
    if (file.status === 200) return { status: "opted_out", ...meta };

    const topicsRes = await doFetch(`${base}/repos/${fullName}/topics`, { headers });
    if (topicsRes.ok) {
      const body = (await topicsRes.json()) as { names?: string[] };
      if (body.names?.includes(OPTOUT_TOPIC)) return { status: "opted_out", ...meta };
    }
    return { status: "not_found" };
  } catch {
    return { status: "error", reason: "network" };
  }
}
