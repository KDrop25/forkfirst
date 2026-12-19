"use client";

import type { FilterCriteria } from "@forkfirst/db";
import { useEffect, useId, useRef, useState } from "react";
import type { FilterOptions, Sort } from "@/lib/criteria";
import { Button } from "./Button";
import { FilterFields } from "./FilterSidebar";
import { trapFocus } from "./focus-trap";

/**
 * Mobile filter sheet. Changes are staged inside the native dialog and nothing reloads behind it.
 * The footer button shows the live count for the staged values. Closing without applying discards the
 * staged values (the form resets to the applied ones), and focus returns to the trigger.
 */
export function FilterSheet({
  criteria,
  sort,
  options,
  activeCount,
}: {
  criteria: FilterCriteria;
  sort: Sort;
  options: FilterOptions;
  activeCount: number;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const controllerRef = useRef<AbortController>(undefined);
  const [total, setTotal] = useState<number | null>(null);
  // Remounting the form on close gives every open a fresh set of inputs. form.reset() leaves React's change
  // tracking stale, so a repeated tick after a reset would not fire onChange.
  const [formKey, setFormKey] = useState(0);
  const titleId = useId();

  useEffect(
    () => () => {
      clearTimeout(timerRef.current);
      controllerRef.current?.abort();
    },
    [],
  );

  const refreshCount = (delayMs: number) => {
    const form = formRef.current;
    if (!form) return;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const params = new URLSearchParams(Array.from(new FormData(form), ([k, v]) => [k, String(v)]));
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      fetch(`/api/feed/count?${params}`, { signal: controller.signal, cache: "no-store" })
        .then((res) => {
          if (!res.ok) throw new Error(`count failed: ${res.status}`);
          return res.json() as Promise<{ total: number }>;
        })
        .then((body) => setTotal(body.total))
        .catch(() => {
          if (!controller.signal.aborted) setTotal(null);
        });
    }, delayMs);
  };

  const open = () => {
    dialogRef.current?.showModal();
    refreshCount(0);
  };

  const close = () => dialogRef.current?.close();

  const onClosed = () => {
    // Discard staged changes: the remounted form shows the values the page was rendered with.
    setFormKey((k) => k + 1);
    clearTimeout(timerRef.current);
    controllerRef.current?.abort();
    setTotal(null);
    triggerRef.current?.focus();
  };

  const label =
    total === null
      ? "Show issues"
      : `Show ${total.toLocaleString("en-GB")} ${total === 1 ? "issue" : "issues"}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        onClick={open}
        className="inline-flex min-h-11 items-center justify-center rounded-md border border-line-strong px-4 text-sm font-medium text-ink hover:bg-surface md:min-h-9"
      >
        Filters{activeCount > 0 ? ` (${activeCount})` : ""}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={onClosed}
        onKeyDown={trapFocus}
        className="ff-sheet fixed inset-x-0 top-auto bottom-0 m-0 max-h-[85vh] w-full max-w-none rounded-t-lg border border-line bg-raised p-0 text-ink shadow-overlay backdrop:bg-black/40 lg:hidden"
      >
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 id={titleId} className="text-lg">
              Filters
            </h2>
            <button
              type="button"
              onClick={close}
              className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-accent underline-offset-4 hover:underline md:min-h-9"
            >
              Close
            </button>
          </div>
          <form
            key={formKey}
            ref={formRef}
            method="get"
            action="/"
            onChange={() => refreshCount(250)}
            className="flex flex-1 flex-col gap-5 overflow-y-auto p-4"
          >
            <FilterFields criteria={criteria} sort={sort} options={options} idPrefix="m-" />
            <p role="status" aria-live="polite" className="sr-only">
              {total === null ? "" : `${total.toLocaleString("en-GB")} issues match`}
            </p>
            <div className="sticky bottom-0 -mx-4 mt-auto border-t border-line bg-raised p-4">
              <Button className="w-full">{label}</Button>
            </div>
          </form>
        </div>
      </dialog>
    </>
  );
}
