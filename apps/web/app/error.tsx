"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-danger p-6">
      <p className="font-medium text-danger">Couldn&apos;t load this page.</p>
      <p className="mt-1 text-sm text-muted">
        Your filters are kept in the address bar. Try again in a moment.
      </p>
      <button
        type="button"
        onClick={() => reset()}
        className="mt-4 inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-medium text-on-accent md:min-h-9"
      >
        Try again
      </button>
    </div>
  );
}
