"use client";

import { useEffect, useState } from "react";
import { RESEND_COOLDOWN_SECONDS } from "@/lib/pending-email";
import { resendSignInAction } from "./actions";

/**
 * Resend with a visible countdown. The server also enforces the cooldown, so a reload cannot bypass it.
 * The countdown is not announced each second. Screen readers hear once when it is available again.
 */
export function ResendButton({ initialCooldown }: { initialCooldown: number }) {
  const [remaining, setRemaining] = useState(initialCooldown);
  const [announce, setAnnounce] = useState("");

  useEffect(() => {
    if (remaining <= 0) return;
    const t = setTimeout(() => setRemaining((r) => r - 1), 1000);
    return () => clearTimeout(t);
  }, [remaining]);

  useEffect(() => {
    if (initialCooldown > 0 && remaining === 0) setAnnounce("You can resend the link now.");
  }, [remaining, initialCooldown]);

  const busy = remaining > 0;
  return (
    <form
      action={resendSignInAction}
      onSubmit={() => {
        setRemaining(RESEND_COOLDOWN_SECONDS);
        setAnnounce("");
      }}
      className="flex flex-col gap-2"
    >
      <button
        type="submit"
        disabled={busy}
        className="inline-flex min-h-11 items-center justify-center rounded-md border border-line-strong px-4 text-sm font-medium hover:bg-surface disabled:opacity-50 md:min-h-9"
      >
        {busy ? `Resend in ${remaining}s` : "Resend the link"}
      </button>
      <span role="status" className="text-sm text-muted">
        {announce}
      </span>
    </form>
  );
}
