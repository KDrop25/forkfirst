import Link from "next/link";

export default function IssueNotFound() {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl">This issue is closed or no longer listed</h1>
      <p className="text-muted">
        It may have been picked up, closed on GitHub, or removed at the maintainer&apos;s request.
      </p>
      <Link href="/" className="text-accent underline-offset-4 hover:underline">
        Back to open issues
      </Link>
    </div>
  );
}
