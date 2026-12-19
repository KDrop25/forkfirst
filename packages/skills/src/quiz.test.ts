import { describe, expect, it } from "vitest";
import type { QuizQuestion } from "./catalogue.js";
import { canStartAttempt, pickQuizQuestions, scoreAttempt } from "./quiz.js";

function bank(perBand: Record<number, number>): QuizQuestion[] {
  const out: QuizQuestion[] = [];
  for (const [band, n] of Object.entries(perBand)) {
    for (let i = 0; i < n; i += 1) {
      out.push({
        id: `q-${band}-${i}`,
        skill: "git",
        difficulty: Number(band),
        prompt: "p",
        options: ["a", "b", "c", "d"],
        answer: 0,
      });
    }
  }
  return out;
}

const fullBank = bank({ 1: 4, 2: 4, 3: 4, 4: 4 });

describe("pickQuizQuestions", () => {
  it("returns the requested count with no repeats", () => {
    const picked = pickQuizQuestions(fullBank, 12, () => 0.42);
    expect(picked).toHaveLength(12);
    expect(new Set(picked.map((q) => q.id)).size).toBe(12);
  });

  it("refuses counts outside 10 to 15", () => {
    expect(() => pickQuizQuestions(fullBank, 9)).toThrow();
    expect(() => pickQuizQuestions(fullBank, 16)).toThrow();
  });

  it("refuses a skill whose bank has fewer than ten questions", () => {
    expect(() => pickQuizQuestions(bank({ 1: 9 }), 10)).toThrow(/not have enough/);
  });

  it("gives the same order for the same random source", () => {
    const seq = [0.1, 0.9, 0.5, 0.3, 0.7, 0.2, 0.8, 0.4, 0.6, 0.05, 0.95, 0.25, 0.75, 0.35, 0.65, 0.15];
    let i = 0;
    const r = () => {
      i += 1;
      return seq[i % seq.length] as number;
    };
    const a = pickQuizQuestions(fullBank, 10, r).map((q) => q.id);
    i = 0;
    expect(pickQuizQuestions(fullBank, 10, r).map((q) => q.id)).toEqual(a);
  });
});

describe("scoreAttempt levels", () => {
  const answerAll = (qs: QuizQuestion[], correct: (q: QuizQuestion) => boolean) =>
    Object.fromEntries(qs.map((q) => [q.id, correct(q) ? q.answer : (q.answer + 1) % 4]));

  it("scores every question correct as level 4", () => {
    const result = scoreAttempt(
      fullBank,
      answerAll(fullBank, () => true),
    );
    expect(result.score).toBe(16);
    expect(result.level).toBe(4);
  });

  it("cannot reach level 4 by getting only the easy questions right", () => {
    const result = scoreAttempt(
      fullBank,
      answerAll(fullBank, (q) => q.difficulty === 1),
    );
    expect(result.level).toBe(1);
  });

  it("reaches level 2 when bands 1 and 2 pass and band 3 fails", () => {
    const result = scoreAttempt(
      fullBank,
      answerAll(fullBank, (q) => q.difficulty <= 2),
    );
    expect(result.level).toBe(2);
  });

  it("stays at level 1 when band 2 falls below two thirds", () => {
    const qs = bank({ 1: 3, 2: 3 });
    const answers: Record<string, number> = {};
    for (const q of qs) answers[q.id] = q.answer;
    // Band 2: one of three right, so 1/3 is below the 2/3 pass mark.
    for (const q of qs.filter((x) => x.difficulty === 2).slice(1)) answers[q.id] = (q.answer + 1) % 4;
    expect(scoreAttempt(qs, answers).level).toBe(1);
    // Band 2: two of three right, exactly 2/3, which passes.
    const passing: Record<string, number> = { ...answers };
    const second = qs.filter((x) => x.difficulty === 2)[1];
    if (second) passing[second.id] = second.answer;
    expect(scoreAttempt(qs, passing).level).toBe(2);
  });

  it("counts missing and out-of-range answers as wrong", () => {
    const result = scoreAttempt(fullBank, { "q-1-0": 0, "q-1-1": 9 });
    expect(result.score).toBe(1);
  });
});

describe("canStartAttempt", () => {
  it("allows the first attempt", () => {
    expect(canStartAttempt(null, new Date("2026-12-19T10:00:00Z"))).toBe(true);
  });

  it("blocks a second attempt on the same UTC day", () => {
    expect(canStartAttempt(new Date("2026-12-19T00:05:00Z"), new Date("2026-12-19T23:59:00Z"))).toBe(false);
  });

  it("allows an attempt on the next UTC day", () => {
    expect(canStartAttempt(new Date("2026-12-19T23:59:00Z"), new Date("2026-12-20T00:01:00Z"))).toBe(true);
  });
});
