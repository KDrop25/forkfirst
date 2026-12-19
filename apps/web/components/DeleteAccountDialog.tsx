"use client";

import { useId, useRef, useState } from "react";
import { trapFocus } from "./focus-trap";

/**
 * Account deletion behind a modal dialog. The submit button stays disabled until the word DELETE is typed.
 * The native dialog traps focus, closes on Escape and returns focus to the trigger. The server checks the word again.
 */
export function DeleteAccountDialog({ action }: { action: (formData: FormData) => Promise<void> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [typed, setTyped] = useState("");
  const titleId = useId();
  const descId = useId();
  const inputId = useId();
  const close = () => {
    ref.current?.close();
    triggerRef.current?.focus();
  };
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setTyped("");
          ref.current?.showModal();
        }}
        className="inline-flex min-h-11 items-center justify-center rounded-md border border-danger px-4 text-sm font-medium text-danger transition-colors duration-150 ease-out hover:bg-surface md:min-h-9"
      >
        Delete account
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        aria-describedby={descId}
        onKeyDown={trapFocus}
        onClose={() => {
          setTyped("");
          triggerRef.current?.focus();
        }}
        className="w-[min(92vw,460px)] rounded-lg border border-line bg-raised p-0 text-ink shadow-lg backdrop:bg-black/40"
      >
        <form action={action} className="flex flex-col gap-4 p-6">
          <h2 id={titleId} className="text-xl">
            Delete your account?
          </h2>
          <p id={descId} className="text-sm">
            This removes your account, your skills, quiz attempts, GitHub history cache, saved filters, alert
            channels and sign-in sessions. It cannot be undone.
          </p>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-sm font-medium">
              Type DELETE to confirm
            </label>
            <input
              id={inputId}
              name="confirm"
              autoComplete="off"
              required
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              aria-describedby={descId}
              className="min-h-11 rounded-sm border border-line-strong bg-canvas px-3 text-ink"
            />
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={close}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-line-strong px-4 text-sm font-medium hover:bg-surface md:min-h-9"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={typed !== "DELETE"}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-danger bg-danger px-4 text-sm font-medium text-on-accent disabled:opacity-50 md:min-h-9"
            >
              Delete my account
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
