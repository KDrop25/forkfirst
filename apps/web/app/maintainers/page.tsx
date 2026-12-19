import { repos } from "@forkfirst/db";
import { inArray } from "drizzle-orm";
import Link from "next/link";
import { signInWithGitHub } from "@/app/sign-in/actions";
import { Button } from "@/components/Button";
import { appDb } from "@/lib/db";
import { githubAppInstallUrl, githubEnabled } from "@/lib/env";
import { adminInstalledRepos, maintainerSession } from "@/lib/maintainer";

export const dynamic = "force-dynamic";

export const metadata = { title: "Maintainer dashboard" };

export default async function MaintainersPage() {
  const session = await maintainerSession();
  const installUrl = githubAppInstallUrl();

  if (!session) {
    return (
      <div className="flex max-w-[68ch] flex-col gap-6">
        <header className="flex flex-col gap-2">
          <h1 className="text-2xl md:text-3xl">Maintainer dashboard</h1>
          <p className="text-muted">
            Sign in with GitHub to see the repos you administer. Only admins of an installed repo can open its
            dashboard.
          </p>
        </header>
        {githubEnabled() ? (
          <form action={signInWithGitHub} className="flex flex-col gap-2 md:max-w-[400px]">
            <input type="hidden" name="callbackUrl" value="/maintainers" />
            <Button>Continue with GitHub</Button>
          </form>
        ) : (
          <p role="status" className="max-w-[68ch] rounded-md border border-line p-4 text-sm text-muted">
            GitHub sign-in is not set up on this server, so the maintainer dashboard is not available here.
          </p>
        )}
      </div>
    );
  }

  const names = await adminInstalledRepos(session.token);
  const rows = names.length
    ? await appDb()
        .select({
          fullName: repos.fullName,
          owner: repos.owner,
          name: repos.name,
          alertsPaused: repos.alertsPaused,
          alertCap: repos.alertCap,
        })
        .from(repos)
        .where(inArray(repos.fullName, names))
        .orderBy(repos.fullName)
    : [];

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="text-2xl md:text-3xl">Maintainer dashboard</h1>
        <p className="max-w-[68ch] text-muted">
          Pause alerts, set the most alerts one issue can send, and mark issues where a mentor is available.
          ForkFirst is read-only here: it never comments, labels or writes anything on GitHub.
        </p>
      </header>

      {rows.length === 0 ? (
        <div className="flex max-w-[68ch] flex-col gap-3 rounded-lg border border-line p-6">
          <p className="font-medium">No repos yet.</p>
          <p className="text-sm text-muted">
            Install the ForkFirst GitHub App on a repo you administer. A repo appears here after the app's
            first event from it.
          </p>
          {installUrl ? (
            <p className="text-sm">
              <a
                href={installUrl}
                rel="noopener noreferrer"
                className="text-accent underline-offset-4 hover:underline"
              >
                Install the GitHub App <span className="sr-only">(opens GitHub)</span>
              </a>
            </p>
          ) : null}
        </div>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((r) => (
            <li
              key={r.fullName}
              className="flex flex-col gap-1 py-4 md:flex-row md:items-baseline md:justify-between"
            >
              <Link
                href={`/maintainers/${r.owner}/${r.name}`}
                className="font-mono text-lg text-ink underline-offset-4 hover:underline"
              >
                {r.fullName}
              </Link>
              <p className="text-sm text-muted">
                {r.alertsPaused ? "Alerts paused" : "Alerts on"} · up to {r.alertCap} per issue
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
