import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectResumeKind, extractResumeText, RESUME_MAX_BYTES, ResumeRejected } from "./extract.js";

const fixtures = join(__dirname, "..", "fixtures");
const pdf = new Uint8Array(readFileSync(join(fixtures, "made-up-resume.pdf")));
const docx = new Uint8Array(readFileSync(join(fixtures, "made-up-resume.docx")));

describe("detectResumeKind", () => {
  it("recognises PDF and DOCX by their first bytes", () => {
    expect(detectResumeKind(pdf)).toBe("pdf");
    expect(detectResumeKind(docx)).toBe("docx");
  });

  it("does not trust a name or a plain text file", () => {
    expect(detectResumeKind(new TextEncoder().encode("hello resume"))).toBeNull();
  });
});

describe("extractResumeText", () => {
  it("reads text from a made-up PDF", async () => {
    const out = await extractResumeText(pdf);
    expect(out.kind).toBe("pdf");
    expect(out.text).toContain("TypeScript");
    expect(out.text).toContain("PostgreSQL");
  });

  it("reads text from a made-up DOCX", async () => {
    const out = await extractResumeText(docx);
    expect(out.kind).toBe("docx");
    expect(out.text).toContain("Python scripts");
  });

  it("rejects a file over 2 MB before reading it", async () => {
    const big = new Uint8Array(RESUME_MAX_BYTES + 1);
    await expect(extractResumeText(big)).rejects.toMatchObject({ reason: "too_large" });
  });

  it("rejects an empty file", async () => {
    await expect(extractResumeText(new Uint8Array(0))).rejects.toMatchObject({ reason: "empty" });
  });

  it("rejects an unsupported type", async () => {
    await expect(extractResumeText(new TextEncoder().encode("plain text"))).rejects.toMatchObject({
      reason: "type",
    });
  });

  it("reports a broken DOCX without echoing any of its content", async () => {
    const broken = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55]);
    const err = await extractResumeText(broken).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ResumeRejected);
    expect((err as ResumeRejected).reason).toBe("unreadable");
    expect((err as Error).message).toBe("We could not read this file. Try exporting it again.");
  });
});
