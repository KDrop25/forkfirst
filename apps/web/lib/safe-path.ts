/** Returns a same-site relative path, or "/" for anything else (absolute URLs, protocol-relative paths). */
export function safePath(value: FormDataEntryValue | string | null | undefined, fallback = "/"): string {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : fallback;
}
