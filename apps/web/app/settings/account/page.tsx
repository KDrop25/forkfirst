import { DeleteAccountDialog } from "@/components/DeleteAccountDialog";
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
          Deleting removes your account and everything tied to it. It cannot be undone. You will be asked to
          type DELETE before anything is removed.
        </p>
        <div>
          <DeleteAccountDialog action={deleteAccountAction} />
        </div>
      </section>
    </div>
  );
}
