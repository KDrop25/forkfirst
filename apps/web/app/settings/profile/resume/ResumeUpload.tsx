"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { saveResumeSkillsAction } from "./actions";

interface Candidate {
  slug: string;
  name: string;
  category: string;
  level: number;
  via: "text" | "model";
}

/**
 * Holds only the candidate skill list in component state. The file is sent once, the server reads it in
 * memory, and the response carries no text. Nothing from the file is kept in the browser.
 */
export function ResumeUpload() {
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError("Choose a PDF or DOCX file first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("resume", file);
      const res = await fetch("/api/profile/resume", { method: "POST", body, cache: "no-store" });
      const data = (await res.json()) as { candidates?: Candidate[]; error?: string };
      if (!res.ok || !data.candidates) {
        setError(data.error ?? "We could not read this file.");
        return;
      }
      setCandidates(data.candidates);
      setLevels(Object.fromEntries(data.candidates.map((c) => [c.slug, c.level])));
      setTicked(new Set());
    } catch {
      setError("The upload failed. Check your connection and try again.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
      setBusy(false);
    }
  }

  function toggle(slug: string) {
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  }

  if (candidates) {
    return (
      <div className="flex flex-col gap-6">
        <p className="text-sm text-muted">
          The file and its text have been deleted. Tick the skills that are yours and set each level. Nothing
          is saved until you choose Save confirmed skills.
        </p>
        {candidates.length === 0 ? (
          <Notice tone="info">
            We did not find any listed skills in this resume. You can add them on the profile page.
          </Notice>
        ) : (
          <form action={saveResumeSkillsAction} className="flex flex-col gap-4">
            <ul className="divide-y divide-line border-y border-line">
              {candidates.map((c) => (
                <li key={c.slug} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <label className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      name="skill"
                      value={c.slug}
                      checked={ticked.has(c.slug)}
                      onChange={() => toggle(c.slug)}
                      className="size-4 accent-[var(--c-accent)]"
                    />
                    <span className="font-medium">{c.name}</span>
                    <span className="text-xs text-muted">
                      {c.via === "model" ? "Suggested" : "Found in text"}
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <span className="sr-only">Level for {c.name}</span>
                    <select
                      name={`level-${c.slug}`}
                      value={levels[c.slug] ?? c.level}
                      onChange={(e) => setLevels((prev) => ({ ...prev, [c.slug]: Number(e.target.value) }))}
                      className="min-h-9 rounded-sm border border-line-strong bg-raised px-2"
                    >
                      {[1, 2, 3, 4].map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-3">
              <Button>Save confirmed skills</Button>
              <button
                type="button"
                onClick={() => setCandidates(null)}
                className="min-h-11 rounded-md px-4 text-sm font-medium text-ink underline-offset-4 hover:underline md:min-h-9"
              >
                Start again
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId} className="text-sm font-medium">
          Resume file (PDF or DOCX, up to 2 MB)
        </label>
        <input
          ref={fileRef}
          id={inputId}
          type="file"
          name="resume"
          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-line-strong file:bg-raised file:px-4 file:text-ink"
          aria-describedby={error ? `${inputId}-error` : undefined}
        />
      </div>
      {error ? (
        <p id={`${inputId}-error`} role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div>
        <Button disabled={busy} aria-busy={busy}>
          {busy ? "Reading the file" : "Read my resume"}
        </Button>
      </div>
    </form>
  );
}
