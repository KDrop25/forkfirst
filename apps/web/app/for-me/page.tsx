import { loadProfile, suggestIssuesForUser } from "@forkfirst/skills";
import Link from "next/link";
import { ButtonLink } from "@/components/Button";
import { DifficultyLadder } from "@/components/DifficultyLadder";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { skillCatalogue, skillKeys, skillKeysConfigured } from "@/lib/skills";

export const dynamic = "force-dynamic";
export const metadata = { title: "For me" };

export default async function ForMePage() {
  const userId = await requireUserId("/for-me");
  if (!skillKeysConfigured()) {
    return <p className="text-muted">Skill profiles are not set up on this server.</p>;
  }
  const db = appDb();
  const confirmed = (await loadProfile(db, skillKeys(), userId)).filter((p) => p.confirmedAt !== null);

  if (confirmed.length === 0) {
    return (
      <div className="flex max-w-[68ch] flex-col gap-4">
        <h1 className="text-2xl md:text-3xl">For me</h1>
        <p className="rounded-lg border border-line p-6 text-muted">
          You have no confirmed skills yet. Add a few on your skill profile and issues that fit will show up
          here.
        </p>
        <div>
          <ButtonLink href="/settings/profile">Set up my skills</ButtonLink>
        </div>
      </div>
    );
  }

  const matches = await suggestIssuesForUser(db, skillKeys(), userId, { catalogue: skillCatalogue().skills });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl md:text-3xl">For me</h1>
        <p className="max-w-[68ch] text-muted">
          Open issues that match your confirmed skills, best fit first. A stretch is one level above your best
          match.
        </p>
      </header>

      {matches.length === 0 ? (
        <p className="rounded-lg border border-line p-6 text-muted">
          No open issues match your skills right now. Try adding a skill on your{" "}
          <Link href="/settings/profile" className="text-accent underline-offset-4 hover:underline">
            profile
          </Link>
          .
        </p>
      ) : (
        <ol className="divide-y divide-line border-y border-line">
          {matches.map((m) => (
            <li
              key={m.issueId}
              className="flex flex-col gap-2 py-4 md:flex-row md:items-start md:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <p className="font-mono text-sm text-muted">{m.issue.repo}</p>
                <Link
                  href={`/issues/${m.issueId}`}
                  className="font-medium text-ink underline-offset-4 hover:underline"
                >
                  {m.issue.title}
                </Link>
                <p className="text-sm text-muted">{m.why}</p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {m.stretch ? <span className="text-sm text-muted">Stretch</span> : null}
                <DifficultyLadder level={m.issue.difficulty} size="sm" />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
