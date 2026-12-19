import { LEVELS, loadProfile, SKILL_CATEGORIES } from "@forkfirst/skills";
import Link from "next/link";
import { Button, ButtonLink } from "@/components/Button";
import { DifficultyLadder } from "@/components/DifficultyLadder";
import { Notice } from "@/components/Notice";
import { appDb } from "@/lib/db";
import { githubEnabled } from "@/lib/env";
import { requireUserId } from "@/lib/session";
import { SKILL_LEVEL_LABELS, skillCatalogue, skillKeys, skillKeysConfigured } from "@/lib/skills";
import { confirmSkillAction, githubHistoryAction, removeSkillAction, saveSkillsAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Skill profile" };

const STATUS: Record<string, { tone: "success" | "info" | "error"; text: string }> = {
  saved: { tone: "success", text: "Your skills are saved." },
  confirmed: { tone: "success", text: "Skill confirmed." },
  removed: { tone: "success", text: "Skill removed." },
  github_ready: { tone: "success", text: "GitHub suggestions added. Confirm the ones that fit." },
  github_cached: { tone: "info", text: "Used GitHub results from the last 7 days." },
  github_partial: {
    tone: "info",
    text: "GitHub limits stopped the read early. Suggestions from what was read are added.",
  },
  github_off: { tone: "error", text: "GitHub sign-in is not set up on this server." },
  no_github: { tone: "error", text: "Sign in with GitHub to use your GitHub history." },
  error: { tone: "error", text: "That did not work. Try again." },
};

const CATEGORY_HEADINGS: Record<string, string> = {
  language: "Languages",
  framework: "Frameworks",
  tool: "Tools",
  area: "Areas of work",
};

const SOURCE_LABEL: Record<string, string> = {
  form: "Form",
  github: "GitHub",
  quiz: "Quiz",
  resume: "Resume",
  mcp: "MCP",
};

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const userId = await requireUserId("/settings/profile");
  const { status } = await searchParams;
  const notice = status ? STATUS[status] : undefined;
  const { skills, questions } = skillCatalogue();
  const names = new Map(skills.map((s) => [s.slug, s.name] as const));
  const quizSkills = new Set(questions.map((q) => q.skill));

  if (!skillKeysConfigured()) {
    return (
      <Notice tone="error">Skill profiles are not set up on this server (SKILL_DATA_KEY is missing).</Notice>
    );
  }
  const profile = await loadProfile(appDb(), skillKeys(), userId);
  const current = new Map(profile.map((p) => [p.slug, p.level] as const));
  const pending = profile.filter((p) => p.confirmedAt === null);
  const confirmed = profile.filter((p) => p.confirmedAt !== null);

  return (
    <div className="flex max-w-[72ch] flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl md:text-3xl">Skill profile</h1>
        <p className="text-muted">
          Your skills and levels decide which issues are shown to you on{" "}
          <Link href="/for-me" className="text-accent underline-offset-4 hover:underline">
            For me
          </Link>
          . Choosing skills here is enough on its own.
        </p>
      </header>

      {notice ? (
        <Notice tone={notice.tone === "error" ? "error" : notice.tone === "success" ? "success" : "info"}>
          {notice.text}
        </Notice>
      ) : null}

      <section aria-labelledby="my-skills" className="flex flex-col gap-4">
        <h2 id="my-skills" className="text-xl">
          Your skills
        </h2>
        {confirmed.length === 0 && pending.length === 0 ? (
          <p className="rounded-lg border border-line p-6 text-muted">
            Add the skills you want issues for. This alone is enough.
          </p>
        ) : null}
        {confirmed.length > 0 ? (
          <ul className="divide-y divide-line border-y border-line">
            {confirmed.map((p) => (
              <li key={p.slug} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="flex flex-col gap-1">
                  <span className="font-medium">{names.get(p.slug) ?? p.slug}</span>
                  <span className="text-xs text-muted">{SOURCE_LABEL[p.source]}</span>
                </div>
                <div className="flex items-center gap-3">
                  <DifficultyLadder level={p.level} size="sm" labels={SKILL_LEVEL_LABELS} />
                  <form action={removeSkillAction}>
                    <input type="hidden" name="slug" value={p.slug} />
                    <Button variant="secondary" className="min-h-9">
                      Remove<span className="sr-only"> {names.get(p.slug)}</span>
                    </Button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {pending.length > 0 ? (
          <div className="flex flex-col gap-3">
            <h3 className="text-base">Suggested, not confirmed</h3>
            <p className="text-sm text-muted">Suggestions do not affect matching until you confirm them.</p>
            <ul className="divide-y divide-line border-y border-line">
              {pending.map((p) => (
                <li key={p.slug} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium">{names.get(p.slug) ?? p.slug}</span>
                    <span className="text-xs text-muted">{SOURCE_LABEL[p.source]} · not confirmed</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <DifficultyLadder level={p.level} size="sm" labels={SKILL_LEVEL_LABELS} />
                    <form action={confirmSkillAction}>
                      <input type="hidden" name="slug" value={p.slug} />
                      <Button className="min-h-9">
                        Confirm<span className="sr-only"> {names.get(p.slug)}</span>
                      </Button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="choose" className="flex flex-col gap-4">
        <h2 id="choose" className="text-xl">
          Choose skills and levels
        </h2>
        <p className="text-sm text-muted">
          Set each skill from 0 (not listed) to 4. 1 is Learning, 2 is Comfortable, 3 is Strong and 4 is
          Expert. Levels 3 and 4 are yours to claim; a quiz can confirm them.
        </p>
        <form action={saveSkillsAction} className="flex flex-col gap-4">
          {SKILL_CATEGORIES.map((category) => {
            const group = skills.filter((s) => s.category === category);
            return (
              <details
                key={category}
                className="rounded-lg border border-line"
                open={category === "language"}
              >
                <summary className="cursor-pointer px-4 py-3 font-medium">
                  {CATEGORY_HEADINGS[category]}
                </summary>
                <div className="grid gap-x-6 gap-y-3 border-t border-line p-4 sm:grid-cols-2">
                  {group.map((s) => (
                    <div key={s.slug} className="flex items-center justify-between gap-3">
                      <label htmlFor={`level-${s.slug}`} className="text-sm">
                        {s.name}
                      </label>
                      <select
                        id={`level-${s.slug}`}
                        name={`level-${s.slug}`}
                        defaultValue={String(current.get(s.slug) ?? 0)}
                        className="min-h-9 rounded-sm border border-line-strong bg-raised px-2 text-sm"
                      >
                        <option value="0">Not listed</option>
                        {LEVELS.map((l) => (
                          <option key={l.level} value={l.level}>
                            {l.level} · {l.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </details>
            );
          })}
          <div>
            <Button>Save skills</Button>
          </div>
        </form>
      </section>

      <section aria-labelledby="other" className="flex flex-col gap-4">
        <h2 id="other" className="text-xl">
          Other ways to set your level
        </h2>
        <div className="flex flex-col gap-3 rounded-lg border border-line p-5">
          <h3 className="text-base">Take a quiz</h3>
          <p className="text-sm text-muted">
            Ten to fifteen multiple-choice questions per skill, once a day per skill.
          </p>
          <ul className="flex flex-wrap gap-2 text-sm">
            {skills
              .filter((s) => quizSkills.has(s.slug))
              .map((s) => (
                <li key={s.slug}>
                  <ButtonLink href={`/settings/profile/quiz/${s.slug}`}>{s.name}</ButtonLink>
                </li>
              ))}
          </ul>
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-line p-5">
          <h3 className="text-base">Use my GitHub history</h3>
          <p className="text-sm text-muted">
            Reads your public repos and merged pull requests to other projects, read-only, and suggests levels
            you confirm. Results are kept for 7 days. Levels from GitHub top out at 3.
          </p>
          {githubEnabled() ? (
            <form action={githubHistoryAction}>
              <Button variant="secondary">Read my GitHub history</Button>
            </form>
          ) : (
            <p className="text-sm text-muted">GitHub sign-in is not set up on this server.</p>
          )}
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-line p-5">
          <h3 className="text-base">Upload a resume</h3>
          <p className="text-sm text-muted">
            Optional, for people 18 or over. The file is read in memory and deleted straight after. Only the
            skills you confirm are kept.
          </p>
          <div>
            <ButtonLink href="/settings/profile/resume">Upload a resume</ButtonLink>
          </div>
        </div>
      </section>
    </div>
  );
}
