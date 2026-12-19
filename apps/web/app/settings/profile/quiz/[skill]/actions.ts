"use server";

import { quizAttempts } from "@forkfirst/db";
import {
  activeQuestions,
  pickQuizQuestions,
  QUIZ_DEFAULT_QUESTIONS,
  questionsByIds,
  saveSkills,
  scoreAttempt,
} from "@forkfirst/skills";
import { and, desc, eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { skillCatalogue, skillKeys } from "@/lib/skills";

const base = (skill: string) => `/settings/profile/quiz/${skill}`;

function validSkill(skill: string): boolean {
  return skillCatalogue().skills.some((s) => s.slug === skill);
}

/** The attempt started today (UTC) for this skill, finished or not. Null if none. */
async function todaysAttempt(userId: string, skill: string) {
  const [row] = await appDb()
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
  return row ?? null;
}

export async function startQuizAction(formData: FormData): Promise<void> {
  const skill = String(formData.get("skill") ?? "");
  const userId = await requireUserId(base(skill));
  if (!validSkill(skill)) redirect("/settings/profile");
  if (await todaysAttempt(userId, skill)) redirect(base(skill));
  const bank = await activeQuestions(appDb(), skill);
  const count = Math.min(QUIZ_DEFAULT_QUESTIONS, bank.length);
  const picked = pickQuizQuestions(bank, count);
  await appDb()
    .insert(quizAttempts)
    .values({ userId, skill, questionIds: picked.map((q) => q.id), total: picked.length, status: "started" });
  redirect(base(skill));
}

export async function finishQuizAction(formData: FormData): Promise<void> {
  const skill = String(formData.get("skill") ?? "");
  const userId = await requireUserId(base(skill));
  if (!validSkill(skill)) redirect("/settings/profile");
  const attempt = await todaysAttempt(userId, skill);
  if (attempt?.status !== "started") redirect(base(skill));

  const questions = await questionsByIds(appDb(), attempt.questionIds);
  const answers: Record<string, number | undefined> = {};
  for (const q of questions) {
    const raw = formData.get(`q-${q.id}`);
    if (typeof raw === "string" && /^[0-3]$/.test(raw)) answers[q.id] = Number(raw);
  }
  const result = scoreAttempt(questions, answers);
  const db = appDb();
  await db
    .update(quizAttempts)
    .set({
      status: "finished",
      score: result.score,
      total: result.total,
      level: result.level,
      finishedAt: new Date(),
    })
    .where(eq(quizAttempts.id, attempt.id));
  await saveSkills(db, skillKeys(), userId, [
    { slug: skill, level: result.level, source: "quiz", confirmed: true },
  ]);
  redirect(base(skill));
}
