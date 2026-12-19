import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { requireUserId } from "@/lib/session";
import { deleteAccountAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account" };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireUserId("/settings/account");
  const { status } = await searchParams;
  return (
    <div className="flex max-w-[68ch] flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl md:text-3xl">Account</h1>
      </header>

      {status === "not_confirmed" ? (
        <Notice tone="error">Your account was not deleted. Type DELETE in the box to confirm.</Notice>
      ) : null}

      <section aria-labelledby="export" className="flex flex-col gap-3">
        <h2 id="export" className="text-xl">
          Export my data
        </h2>
        <p className="text-sm text-muted">
          A JSON file with your email, sign-in methods, skills and levels, quiz attempts, saved filters and
          alert channels. It does not include resume text, because none is kept.
        </p>
        <div>
          <a
            href="/api/account/export"
            className="inline-flex min-h-11 items-center rounded-md border border-line-strong px-4 text-sm font-medium text-ink no-underline hover:bg-surface md:min-h-9"
          >
            Download JSON
          </a>
        </div>
      </section>

      <section aria-labelledby="delete" className="flex flex-col gap-3 rounded-lg border border-danger p-5">
        <h2 id="delete" className="text-xl">
          Delete account
        </h2>
        <p className="text-sm">
          This removes your account, your skills, quiz attempts, GitHub history cache, saved filters, alert
          channels and sign-in sessions. It cannot be undone.
        </p>
        <form action={deleteAccountAction} className="flex flex-col gap-3 md:max-w-[400px]">
          <label htmlFor="confirm" className="text-sm font-medium">
            Type DELETE to confirm
          </label>
          <input
            id="confirm"
            name="confirm"
            autoComplete="off"
            required
            className="min-h-11 rounded-sm border border-line-strong bg-raised px-3"
          />
          <div>
            <Button variant="danger">Delete my account</Button>
          </div>
        </form>
      </section>
    </div>
  );
}
