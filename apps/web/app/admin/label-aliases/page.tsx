import { ISSUE_KINDS, labelAliasProposals } from "@forkfirst/db";
import { desc, eq } from "drizzle-orm";
import { Button } from "@/components/Button";
import { requireAdmin } from "@/lib/admin";
import { appDb } from "@/lib/db";
import { acceptProposalAction, rejectProposalAction } from "./actions";

export const dynamic = "force-dynamic";

export const metadata = { title: "Label aliases for review" };

export default async function LabelAliasReviewPage() {
  await requireAdmin();
  const rows = await appDb()
    .select()
    .from(labelAliasProposals)
    .where(eq(labelAliasProposals.status, "pending"))
    .orderBy(desc(labelAliasProposals.seenCount))
    .limit(200);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl">Label aliases for review</h1>
        <p className="max-w-[68ch] text-sm text-muted">
          The weekly GH Archive job proposes labels that appear often and are not aliases yet. A proposal
          changes nothing until you accept it. Accepting adds the label as an alias for the kind you choose.
        </p>
      </header>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-line p-6">
          <p className="font-medium">No pending proposals.</p>
          <p className="mt-1 text-sm text-muted">The next weekly run adds new ones.</p>
        </div>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((p) => (
            <li key={p.id} className="flex flex-col gap-3 py-4">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <p className="font-mono text-base break-all">{p.label}</p>
                <p className="num text-sm text-muted">
                  {p.seenCount.toLocaleString("en-GB")} labelled issue events
                </p>
              </div>
              <p className="text-sm text-muted">
                Suggested kind: {p.suggestedKind ?? "none, choose one below"}
              </p>
              <div className="flex flex-col gap-3 md:flex-row md:items-end">
                <form action={acceptProposalAction} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="id" value={p.id} />
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="text-muted">Kind for {p.label}</span>
                    <select
                      name="kind"
                      defaultValue={p.suggestedKind ?? "bug"}
                      className="min-h-11 rounded-sm border border-line-strong bg-raised px-2 text-base md:min-h-9"
                    >
                      {ISSUE_KINDS.map((k) => (
                        <option key={k.kind} value={k.kind}>
                          {k.kind}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button>Accept alias</Button>
                </form>
                <form action={rejectProposalAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <Button variant="secondary">Reject</Button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
