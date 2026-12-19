import { quizAttempts } from "@forkfirst/db";
import { activeQuestions, LEVELS, questionsByIds } from "@forkfirst/skills";
import { and, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { Button } from "@/components/Button";
import { DifficultyLadder } from "@/components/DifficultyLadder";
import { Notice } from "@/components/Notice";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { SKILL_LEVEL_LABELS, skillCatalogue, skillKeysConfigured } from "@/lib/skills";
import { finishQuizAction, startQuizAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function QuizPage({ params }: { params: Promise<{ skill: string }> }) {
  const { skill } = await params;
  const userId = await requireUserId(`/settings/profile/quiz/${skill}`);
  const meta = skillCatalogue().skills.find((s) => s.slug === skill);
  if (!meta) {
    return <Notice tone="error">We do not have a quiz for that skill.</Notice>;
  }
  if (!skillKeysConfigured()) {
    return (
      <Notice tone="error">Skill profiles are not set up on this server (SKILL_DATA_KEY is missing).</Notice>
    );
  }
  const db = appDb();
  const bank = await activeQuestions(db, skill);
  if (bank.length < 10) {
    return (
      <Notice tone="info">The {meta.name} quiz is not ready yet. It needs at least 10 questions.</Notice>
    );
  }
  const [today] = await db
    .select()
    .from(quizAttempts)
    .where(
      and(
        eq(quizAttempts.userId, userId),
        eq(quizAttempts.skill, skill),
        sql`${quizAttempts.createdAt} >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'`,
      ),
    )
    .orderBy(desc(quizAttempts.createdAt))
    .limit(1);

  const heading = (
    <header className="flex flex-col gap-2">
      <p className="text-sm text-muted">
        <Link href="/settings/profile" className="text-accent underline-offset-4 hover:underline">
          Skill profile
        </Link>
      </p>
      <h1 className="text-2xl md:text-3xl">{meta.name} quiz</h1>
    </header>
  );

  if (today?.status === "finished") {
    const level = LEVELS[(today.level ?? 1) - 1];
    return (
      <div className="flex max-w-[68ch] flex-col gap-6">
        {heading}
        <div className="flex flex-col gap-3 rounded-lg border border-line p-6">
          <p className="font-medium">
            You scored {today.score} of {today.total}.
          </p>
          {today.level ? <DifficultyLadder level={today.level} labels={SKILL_LEVEL_LABELS} /> : null}
          <p className="text-sm text-muted">
            Your level is saved as {level?.label ?? "Learning"} on your profile. You can retake this quiz
            tomorrow.
          </p>
          <div>
            <Link href="/settings/profile" className="text-accent underline-offset-4 hover:underline">
              Back to skill profile
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (today?.status === "started") {
    const questions = await questionsByIds(db, today.questionIds);
    return (
      <div className="flex max-w-[68ch] flex-col gap-6">
        {heading}
        <form action={finishQuizAction} className="flex flex-col gap-8">
          <input type="hidden" name="skill" value={skill} />
          {questions.map((q, i) => (
            <fieldset key={q.id} className="flex flex-col gap-3">
              <legend className="font-medium">
                <span className="text-sm text-muted">
                  Question {i + 1} of {questions.length}.
                </span>{" "}
                {q.prompt}
              </legend>
              <div className="flex flex-col gap-2">
                {q.options.map((option, idx) => (
                  <label
                    key={option}
                    className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-line px-3 has-[:checked]:border-accent"
                  >
                    <input
                      type="radio"
                      name={`q-${q.id}`}
                      value={idx}
                      required
                      className="size-4 accent-[var(--c-accent)]"
                    />
                    <span className="text-sm">{option}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <div>
            <Button>Finish quiz</Button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="flex max-w-[68ch] flex-col gap-6">
      {heading}
      <div className="flex flex-col gap-4 rounded-lg border border-line p-6">
        <p>
          You get {Math.min(12, bank.length)} questions for {meta.name}, picked at random from {bank.length}.
          There is no timer. You can take one quiz per skill per day.
        </p>
        <form action={startQuizAction}>
          <input type="hidden" name="skill" value={skill} />
          <Button>Start quiz</Button>
        </form>
      </div>
    </div>
  );
}
