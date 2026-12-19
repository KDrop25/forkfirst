import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";

export const RESUME_MAX_BYTES = 2 * 1024 * 1024;
export const EXTRACT_TIMEOUT_MS = 15_000;

export type ResumeKind = "pdf" | "docx";

export class ResumeRejected extends Error {
  constructor(
    public readonly reason: "too_large" | "empty" | "type" | "unreadable" | "timeout",
    message: string,
  ) {
    super(message);
    this.name = "ResumeRejected";
  }
}

/** Checks the file by its first bytes, not by its name or the browser's type. */
export function detectResumeKind(bytes: Uint8Array): ResumeKind | null {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return "pdf"; // %PDF
  }
  // DOCX is a zip archive: "PK" 0x03 0x04. mammoth rejects zips that are not Word documents.
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return "docx";
  }
  return null;
}

function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new ResumeRejected("timeout", "The file took too long to read.")),
      EXTRACT_TIMEOUT_MS,
    );
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/**
 * Reads a PDF or DOCX into text, in memory only. Nothing is written to disk. Error messages never include
 * the file's content, so a failure cannot leak resume text into logs.
 */
export async function extractResumeText(bytes: Uint8Array): Promise<{ kind: ResumeKind; text: string }> {
  if (bytes.byteLength > RESUME_MAX_BYTES) {
    throw new ResumeRejected("too_large", "The file is larger than 2 MB.");
  }
  if (bytes.byteLength === 0) throw new ResumeRejected("empty", "The file is empty.");
  const kind = detectResumeKind(bytes);
  if (!kind) throw new ResumeRejected("type", "Upload a PDF or a DOCX file.");
  try {
    if (kind === "pdf") {
      const text = await withTimeout(
        (async () => {
          // pdf.js takes ownership of the buffer it is given, so it gets a copy. The caller's bytes stay intact.
          const copy = bytes.slice();
          try {
            const pdf = await getDocumentProxy(copy);
            const out = await extractText(pdf, { mergePages: true });
            return out.text;
          } finally {
            // pdf.js transfers the buffer it is given, which detaches it (byteLength 0). Zero it only if it is still ours.
            if (copy.byteLength > 0) copy.fill(0);
          }
        })(),
      );
      return { kind, text };
    }
    const result = await withTimeout(mammoth.extractRawText({ buffer: Buffer.from(bytes) }));
    return { kind, text: result.value };
  } catch (err) {
    if (err instanceof ResumeRejected) throw err;
    throw new ResumeRejected("unreadable", "We could not read this file. Try exporting it again.");
  }
}
