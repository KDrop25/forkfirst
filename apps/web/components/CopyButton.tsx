"use client";

import { useState } from "react";

/** Copies text and announces "Copied" politely for screen reader users. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex items-center gap-3">
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        }}
        className="inline-flex min-h-9 items-center rounded-md border border-line-strong px-3 text-sm hover:bg-surface"
      >
        Copy {label}
      </button>
      <span aria-live="polite" className="text-sm text-success">
        {copied ? "Copied" : ""}
      </span>
    </span>
  );
}
