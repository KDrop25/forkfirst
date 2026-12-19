/** Server-side configuration read from env. Nothing here is hard-coded to a domain. */
export function siteUrl(): string {
  return (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

export function linkSecret(): string {
  const s = process.env.ALERT_LINK_SECRET ?? "";
  if (s.length < 16) throw new Error("ALERT_LINK_SECRET must be set (at least 16 characters)");
  return s;
}

export function githubEnabled(): boolean {
  return Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET);
}

export function sourceRepoUrl(): string {
  return process.env.SOURCE_REPO_URL ?? "https://github.com/vyska-technologies/forkfirst";
}

export function licenceUrl(): string {
  return process.env.LICENCE_URL ?? `${sourceRepoUrl()}/blob/main/LICENSE`;
}

/** GitHub REST base URL. Defaults to api.github.com; QA and tests point it at a local stub. */
export function githubApiUrl(): string {
  return (process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/+$/, "");
}

/** Install page for the ForkFirst GitHub App, from its slug. Null until GITHUB_APP_SLUG is set. */
export function githubAppInstallUrl(): string | null {
  const slug = process.env.GITHUB_APP_SLUG;
  return slug ? `https://github.com/apps/${slug}/installations/new` : null;
}
