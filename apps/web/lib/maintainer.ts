import { accounts, repos } from "@forkfirst/db";
import { fetchRepoAdmin, listAdminRepos } from "@forkfirst/github-app";
import { and, eq, sql } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { appDb } from "@/lib/db";
import { githubApiUrl } from "@/lib/env";

export interface MaintainerSession {
  userId: string;
  /** The GitHub OAuth token from the user's GitHub sign-in. Used only for read calls. */
  token: string;
}

/** Null unless the user signed in with GitHub, because admin rights can only be checked with that token. */
export async function maintainerSession(): Promise<MaintainerSession | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;
  const [account] = await appDb()
    .select({ token: accounts.access_token })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.provider, "github")))
    .limit(1);
  return account?.token ? { userId, token: account.token } : null;
}

/** Full names of installed repos the token administers. */
export async function adminInstalledRepos(token: string): Promise<string[]> {
  const installed = await appDb()
    .select({ fullName: repos.fullName })
    .from(repos)
    .where(sql`${repos.appInstallationId} is not null`)
    .limit(500);
  const admin = await listAdminRepos(token, { baseUrl: githubApiUrl() });
  const adminLower = new Set([...admin].map((n) => n.toLowerCase()));
  return installed.map((r) => r.fullName).filter((n) => adminLower.has(n.toLowerCase()));
}

/**
 * Guard for every maintainer page and action. Signed out users go to GitHub sign-in. Anyone who is not an
 * admin of an installed repo gets the same 404 as a missing repo, so the repo's existence is not revealed.
 */
export async function requireMaintainerRepo(
  owner: string,
  name: string,
): Promise<{ repo: typeof repos.$inferSelect; token: string }> {
  const fullName = `${owner}/${name}`;
  const session = await maintainerSession();
  if (!session) {
    redirect(`/sign-in?callbackUrl=${encodeURIComponent(`/maintainers/${owner}/${name}`)}`);
  }
  const [repo] = await appDb()
    .select()
    .from(repos)
    .where(
      and(sql`lower(${repos.fullName}) = lower(${fullName})`, sql`${repos.appInstallationId} is not null`),
    )
    .limit(1);
  if (!repo) notFound();

  let admin = false;
  try {
    admin = (await fetchRepoAdmin(session.token, repo.fullName, { baseUrl: githubApiUrl() }))?.admin === true;
  } catch {
    admin = false;
  }
  if (!admin) notFound();
  return { repo, token: session.token };
}
