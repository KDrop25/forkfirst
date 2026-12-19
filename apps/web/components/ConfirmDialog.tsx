"use client";

import { useId, useRef } from "react";
import { trapFocus } from "./focus-trap";

/**
 * Confirmation for a destructive action. It uses the native modal dialog, so focus stays inside it,
 * Escape closes it, and focus returns to the trigger. Cancel is the first button and gets focus on open.
 */
export function ConfirmDialog({
  triggerLabel,
  title,
  description,
  confirmLabel,
  action,
  hidden = {},
}: {
  triggerLabel: string;
  title: string;
  description: string;
  confirmLabel: string;
  action: (formData: FormData) => Promise<void>;
  hidden?: Record<string, string>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.showModal()}
        className="inline-flex min-h-11 items-center justify-center rounded-md border border-danger px-4 text-sm font-medium text-danger transition-colors duration-150 ease-out hover:bg-surface md:min-h-9"
      >
        {triggerLabel}
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        aria-describedby={descId}
        onKeyDown={trapFocus}
        className="w-[min(92vw,420px)] rounded-lg border border-line bg-raised p-0 text-ink shadow-lg backdrop:bg-black/40"
      >
        <form action={action} className="flex flex-col gap-4 p-6">
          <h2 id={titleId} className="text-xl">
            {title}
          </h2>
          <p id={descId} className="text-sm">
            {description}
          </p>
          {Object.entries(hidden).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => ref.current?.close()}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-line-strong px-4 text-sm font-medium hover:bg-surface md:min-h-9"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-danger bg-danger px-4 text-sm font-medium text-on-accent md:min-h-9"
            >
              {confirmLabel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
