import type { ReactNode } from "react";

/** Label, hint and error wired to one control with aria-describedby. */
export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Value for aria-describedby on the control, linking hint and error text. */
export function describedBy(id: string, hasHint: boolean, hasError: boolean): string | undefined {
  return (
    [hasHint ? `${id}-hint` : null, hasError ? `${id}-error` : null].filter(Boolean).join(" ") || undefined
  );
}

export const inputClass =
  "min-h-11 w-full rounded-sm border border-line-strong bg-raised px-3 text-base text-ink placeholder:text-muted md:min-h-9";
