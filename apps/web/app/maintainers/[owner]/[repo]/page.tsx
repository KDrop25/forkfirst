import { alertsSent, issues } from "@forkfirst/db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import Link from "next/link";
import { Button } from "@/components/Button";
import { DifficultyLadder } from "@/components/DifficultyLadder";
import { Field, inputClass } from "@/components/Field";
import { Notice } from "@/components/Notice";
import { appDb } from "@/lib/db";
import { requireMaintainerRepo } from "@/lib/maintainer";
import { saveRepoSettingsAction, setMentorAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata = { title: "Maintainer dashboard" };

const RETIRED_WORDS: Record<string, string> = {
  closed: "Closed",
  assigned: "Assigned",
  locked: "Locked",
  "linked-pr": "Has a linked pull request",
  missing: "No longer listed",
  deleted: "Deleted",
  transferred: "Transferred",
};

function peopleLabel(n: number): string {
  return n === 1 ? "1 person" : `${n.toLocaleString("en-GB")} people`;
}

export default async function MaintainerRepoPage({
  params,
  searchParams,
}: {
  params: Promise<{ owner: string; repo: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { owner, repo: name } = await params;
  const sp = await searchParams;
  const { repo } = await requireMaintainerRepo(owner, name);
  const fullName = repo.fullName;

  const rows = await appDb()
    .select({
      id: issues.id,
      number: issues.number,
      title: issues.title,
      url: issues.url,
      difficulty: issues.difficulty,
      active: issues.active,
      retiredReason: issues.retiredReason,
      mentorAvailable: issues.mentorAvailable,
    })
    .from(issues)
    .where(eq(issues.repoId, repo.id))
    .orderBy(desc(issues.active), desc(issues.score))
    .limit(200);

  const ids = rows.map((r) => r.id);
  const sentRows = ids.length
    ? await appDb()
        .select({
          issueId: alertsSent.issueId,
          people: sql<number>`count(distinct ${alertsSent.userId})::int`,
        })
        .from(alertsSent)
        .where(and(inArray(alertsSent.issueId, ids), eq(alertsSent.status, "sent")))
        .groupBy(alertsSent.issueId)
    : [];
  const sentBy = new Map(sentRows.map((r) => [r.issueId, r.people]));

  const capError = sp.error === "cap";
  const capId = "cap";

  return (
    <div className="flex flex-col gap-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/maintainers" className="text-accent underline-offset-4 hover:underline">
          All repos
        </Link>
      </nav>

      <header className="flex flex-col gap-3">
        <p className="text-sm text-muted">Maintainer dashboard</p>
        <h1 className="font-mono text-2xl md:text-3xl">{fullName}</h1>
        <p className="max-w-[68ch] text-sm text-muted">
          ForkFirst reads this repo's issues and labels through the GitHub App. It is read-only: it never
          comments, labels or writes anything on GitHub.
        </p>
      </header>

      {sp.saved === "settings" ? <Notice tone="success">Settings saved.</Notice> : null}
      {sp.saved === "mentor" ? (
        <Notice tone="success">Mentor status saved for that issue.</Notice>
      ) : null}
      {repo.alertsPaused ? (
        <Notice tone="info">Alerts are paused for this repo. No new alerts are sent for its issues.</Notice>
      ) : null}

      <section aria-labelledby="alerts-heading" className="flex flex-col gap-4">
        <h2 id="alerts-heading" className="text-xl">
          Alerts
        </h2>
        <form action={saveRepoSettingsAction} className="flex max-w-[480px] flex-col gap-6">
          <input type="hidden" name="fullName" value={fullName} />
          <label className="flex min-h-11 items-start gap-3 text-base">
            <input
              type="checkbox"
              name="paused"
              defaultChecked={repo.alertsPaused}
              className="mt-1 h-5 w-5 shrink-0 accent-accent"
            />
            <span>
              Pause alerts for this repo
              <span className="block text-sm text-muted">
                Nothing new is sent for its issues until you turn this off.
              </span>
            </span>
          </label>
          <Field
            id={capId}
            label="Most alerts per issue"
            hint="1 to 25. The limit counts every person and channel for one issue, including alerts already sent."
            error={capError ? "Enter a whole number from 1 to 25." : undefined}
          >
            <input
              id={capId}
              name="cap"
              type="number"
              inputMode="numeric"
              min={1}
              max={25}
              step={1}
              defaultValue={repo.alertCap}
              aria-invalid={capError || undefined}
              aria-describedby={`${capId}-hint${capError ? ` ${capId}-error` : ""}`}
              className={`${inputClass} max-w-32`}
            />
          </Field>
          <div>
            <Button>Save settings</Button>
          </div>
        </form>
      </section>

      <section aria-labelledby="issues-heading" className="flex flex-col gap-4">
        <h2 id="issues-heading" className="text-xl">
          Issues
        </h2>
        {rows.length === 0 ? (
          <p className="text-sm text-muted">
            No issues from this repo yet. They appear after the app's first event for an issue.
          </p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {rows.map((row) => {
              const sent = sentBy.get(row.id) ?? 0;
              const titleText = `#${row.number} ${row.title}`;
              return (
                <li
                  key={row.id}
                  className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between md:gap-6"
                >
                  <div className="min-w-0 flex-1 flex flex-col gap-1">
                    <p className="text-base">
                      {row.active ? (
                        <Link
                          href={`/issues/${row.id}`}
                          className="text-ink underline-offset-4 hover:underline"
                        >
                          {row.title}
                        </Link>
                      ) : (
                        <span>{row.title}</span>
                      )}
                      <span className="num ml-2 font-mono text-sm text-muted">#{row.number}</span>
                    </p>
                    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
                      <span>
                        {row.active
                          ? "Listed"
                          : `Not listed: ${RETIRED_WORDS[row.retiredReason ?? ""] ?? "retired"}`}
                      </span>
                      <span className="num">Sent to {peopleLabel(sent)}</span>
                      <DifficultyLadder level={row.difficulty} size="sm" />
                    </p>
                  </div>
                  <form action={setMentorAction}>
                    <input type="hidden" name="fullName" value={fullName} />
                    <input type="hidden" name="issueId" value={row.id} />
                    <input type="hidden" name="next" value={row.mentorAvailable ? "off" : "on"} />
                    <button
                      type="submit"
                      role="switch"
                      aria-checked={row.mentorAvailable}
                      aria-label={`Mentor available for ${titleText}`}
                      className="inline-flex min-h-11 items-center gap-3 rounded-md border border-line-strong px-3 text-sm transition-colors duration-150 ease-out hover:bg-surface md:min-h-9"
                    >
                      <span>Mentor available</span>
                      <span className={row.mentorAvailable ? "font-medium text-success" : "text-muted"}>
                        {row.mentorAvailable ? "On" : "Off"}
                      </span>
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
