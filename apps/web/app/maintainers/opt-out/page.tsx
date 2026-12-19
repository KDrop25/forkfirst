import { Button } from "@/components/Button";
import { CopyButton } from "@/components/CopyButton";
import { Field, inputClass } from "@/components/Field";
import { Notice } from "@/components/Notice";
import { checkOptOutAction } from "./actions";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  opted_out:
    "{repo} is opted out. Its issues are removed within 10 minutes. You can remove the file now or keep it.",
  not_found: "We couldn't find the file or topic on the default branch. It can take a minute after a push.",
  missing_or_private: "We couldn't read that repo. Check the name, and that it is public.",
  invalid_name: "Enter the repo as owner/name, for example acme/widgets.",
  error: "GitHub could not be reached just now. Try again in a minute.",
};

export default async function OptOutPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const status = sp.status;
  const repo = sp.repo ?? "";
  const message = status ? (MESSAGES[status] ?? MESSAGES.error)?.replace("{repo}", repo) : null;
  return (
    <div className="mx-auto flex max-w-[680px] flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl">Opt your repo out</h1>
        <p className="text-muted">
          Maintainers can keep their issues out of ForkFirst. Prove you own the repo, and its issues are
          removed within 10 minutes.
        </p>
      </header>

      {message ? <Notice tone={status === "opted_out" ? "success" : "error"}>{message}</Notice> : null}

      <ol className="flex list-decimal flex-col gap-6 pl-5">
        <li className="flex flex-col gap-3">
          <p className="font-medium">Choose the repo</p>
          <form action={checkOptOutAction} className="flex flex-col gap-4">
            <Field id="repo" label="Repo" hint="owner/name, for example acme/widgets">
              <input
                id="repo"
                name="repo"
                required
                autoComplete="off"
                spellCheck={false}
                defaultValue={repo}
                className={`${inputClass} font-mono`}
              />
            </Field>
            <Button>Check ownership</Button>
          </form>
        </li>
        <li className="flex flex-col gap-3">
          <p className="font-medium">Add either marker to the default branch</p>
          <p className="text-sm text-muted">Either one is enough. Keep it there while you are opted out.</p>
          <div className="flex flex-col gap-3 rounded-md bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <code className="font-mono text-sm">.github/forkfirst-optout</code>
              <CopyButton text=".github/forkfirst-optout" label="file path" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <code className="font-mono text-sm">topic: forkfirst-optout</code>
              <CopyButton text="forkfirst-optout" label="topic" />
            </div>
          </div>
        </li>
        <li className="flex flex-col gap-2">
          <p className="font-medium">Check ownership</p>
          <p className="text-sm text-muted">Use the button in step 1 once the marker is in place.</p>
        </li>
      </ol>
    </div>
  );
}
