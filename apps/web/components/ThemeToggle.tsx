"use client";

import { useEffect, useState } from "react";

type Mode = "system" | "light" | "dark";
const ORDER: Mode[] = ["system", "light", "dark"];
const LABEL: Record<Mode, string> = { system: "System", light: "Light", dark: "Dark" };

function readCookie(): Mode {
  const m = document.cookie.match(/(?:^|; )ff-theme=(light|dark|system)/);
  return (m?.[1] as Mode | undefined) ?? "system";
}

/** Three-way theme switch. The choice is kept in a cookie so the server renders the right class. */
export function ThemeToggle() {
  const [mode, setMode] = useState<Mode>("system");
  useEffect(() => setMode(readCookie()), []);

  const next = () => {
    const nextMode = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length] ?? "system";
    // biome-ignore lint/suspicious/noDocumentCookie: the theme cookie is what the server reads to avoid a flash
    document.cookie = `ff-theme=${nextMode}; path=/; max-age=31536000; samesite=lax`;
    const dark =
      nextMode === "dark" ||
      (nextMode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    setMode(nextMode);
  };

  return (
    <button
      type="button"
      onClick={next}
      aria-label={`Theme: ${LABEL[mode]}. Change theme`}
      className="inline-flex h-9 items-center rounded-md border border-line-strong px-3 text-muted hover:bg-surface"
    >
      <span aria-hidden="true">{LABEL[mode]}</span>
    </button>
  );
}
