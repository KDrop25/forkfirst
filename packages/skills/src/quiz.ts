import type { QuizQuestion } from "./catalogue.js";
import type { Level } from "./levels.js";

export const QUIZ_MIN_QUESTIONS = 10;
export const QUIZ_MAX_QUESTIONS = 15;
export const QUIZ_DEFAULT_QUESTIONS = 12;
/** A band counts as passed when at least this share of its questions is right. */
export const BAND_PASS_SHARE = 2 / 3;

/**
 * Picks the questions for one attempt. The bank is shuffled, then the first `count` are taken, so one
 * attempt never repeats a question. `random` is injectable so tests can fix the order.
 */
export function pickQuizQuestions(
  bank: readonly QuizQuestion[],
  count: number = QUIZ_DEFAULT_QUESTIONS,
  random: () => number = Math.random,
): QuizQuestion[] {
  if (!Number.isInteger(count) || count < QUIZ_MIN_QUESTIONS || count > QUIZ_MAX_QUESTIONS) {
    throw new Error(`a quiz has ${QUIZ_MIN_QUESTIONS} to ${QUIZ_MAX_QUESTIONS} questions`);
  }
  if (bank.length < QUIZ_MIN_QUESTIONS) throw new Error("this skill does not have enough questions yet");
  const shuffled = [...bank];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j] as QuizQuestion, shuffled[i] as QuizQuestion];
  }
  return shuffled.slice(0, Math.min(count, shuffled.length));
}

export interface ScoredAttempt {
  score: number;
  total: number;
  /** Correct answers per difficulty band, and questions per band. */
  byBand: Record<number, { correct: number; total: number }>;
  level: Level;
}

/**
 * Level rules, applied band by band from difficulty 1 upwards:
 *   - a band with questions must reach 2/3 correct for the user to move on; the level is the last band passed;
 *   - a band with no questions in this attempt is skipped;
 *   - if band 1 is not passed, the level is 1 (Learning).
 * A user cannot reach level 4 by getting only the easy questions right.
 * Answers that are missing count as wrong. Answers outside 0-3 count as wrong.
 */
export function scoreAttempt(
  questions: readonly QuizQuestion[],
  answers: Readonly<Record<string, number | undefined>>,
): ScoredAttempt {
  const byBand: Record<number, { correct: number; total: number }> = {};
  let score = 0;
  for (const q of questions) {
    byBand[q.difficulty] ??= { correct: 0, total: 0 };
    const band = byBand[q.difficulty] as { correct: number; total: number };
    band.total += 1;
    const given = answers[q.id];
    if (given === q.answer) {
      band.correct += 1;
      score += 1;
    }
  }
  let level: Level = 1;
  for (const d of [1, 2, 3, 4] as const) {
    const band = byBand[d];
    if (!band || band.total === 0) continue;
    if (band.correct / band.total >= BAND_PASS_SHARE) {
      level = d;
    } else {
      break;
    }
  }
  return { score, total: questions.length, byBand, level };
}

/** One attempt per skill per UTC calendar day. Returns true when a new attempt may start. */
export function canStartAttempt(lastStartedAt: Date | null, now: Date): boolean {
  if (!lastStartedAt) return true;
  return lastStartedAt.toISOString().slice(0, 10) !== now.toISOString().slice(0, 10);
}
