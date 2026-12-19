import type { ReactNode } from "react";

/** Status or error text. Errors use role=alert; status uses role=status. Never colour alone: an icon and words. */
export function Notice({ tone, children }: { tone: "success" | "error" | "info"; children: ReactNode }) {
  const style =
    tone === "error"
      ? "border-danger text-danger"
      : tone === "success"
        ? "border-success text-success"
        : "border-line-strong text-ink";
  const mark = tone === "error" ? "Problem: " : tone === "success" ? "Done: " : "";
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-md border bg-raised p-4 text-sm ${style}`}
    >
      <p>
        {mark ? <strong className="font-medium">{mark}</strong> : null}
        {children}
      </p>
    </div>
  );
}
