import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadCatalogue } from "./catalogue.js";
import { analyseResume } from "./resume-flow.js";

const catalogue = loadCatalogue().skills;
const fixtures = join(__dirname, "..", "fixtures");
const off = { enabled: false, baseUrl: "http://127.0.0.1:8080", timeoutMs: 1000 };

describe("analyseResume", () => {
  it("returns candidate skills from a made-up PDF and zeroes the bytes it was given", async () => {
    const bytes = new Uint8Array(readFileSync(join(fixtures, "made-up-resume.pdf")));
    const result = await analyseResume(bytes, catalogue, off);
    expect(result.kind).toBe("pdf");
    const slugs = result.candidates.map((c) => c.slug);
    expect(slugs).toEqual(expect.arrayContaining(["typescript", "python", "docker", "postgresql"]));
    expect(result.candidates.every((c) => c.via === "text")).toBe(true);
    expect(bytes.every((b) => b === 0)).toBe(true);
  });

  it("reads a made-up DOCX the same way", async () => {
    const bytes = new Uint8Array(readFileSync(join(fixtures, "made-up-resume.docx")));
    const result = await analyseResume(bytes, catalogue, off);
    expect(result.kind).toBe("docx");
    expect(result.candidates.map((c) => c.slug)).toContain("python");
  });

  it("makes no model call with the flag off", async () => {
    let called = false;
    const bytes = new Uint8Array(readFileSync(join(fixtures, "made-up-resume.pdf")));
    const fake = (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch;
    await analyseResume(bytes, catalogue, off, fake);
    expect(called).toBe(false);
  });

  it("adds model suggestions only when the flag is on, and only for catalogue slugs", async () => {
    const bytes = new Uint8Array(readFileSync(join(fixtures, "made-up-resume.pdf")));
    const fake = (async () =>
      new Response(
        JSON.stringify({ choices: [{ message: { content: '["kotlin", "cobol"]' } }] }),
      )) as typeof fetch;
    const result = await analyseResume(bytes, catalogue, { ...off, enabled: true, timeoutMs: 2000 }, fake);
    const kotlin = result.candidates.find((c) => c.slug === "kotlin");
    expect(kotlin).toMatchObject({ via: "model", level: 1 });
    expect(result.candidates.some((c) => c.slug === "cobol")).toBe(false);
  });

  it("rejects a non-document and still zeroes the bytes", async () => {
    const bytes = new TextEncoder().encode("just some text");
    await expect(analyseResume(bytes, catalogue, off)).rejects.toMatchObject({ reason: "type" });
    expect(bytes.every((b) => b === 0)).toBe(true);
  });
});
