/** Thrown when GitHub says we are over a limit. The caller must wait `retryAfterMs` before calling again. */
export class GitHubRateLimitError extends Error {
  readonly status: number;
  readonly retryAfterMs: number;

  constructor(status: number, retryAfterMs: number) {
    super(`GitHub rate limit hit (HTTP ${status}); retry in ${Math.ceil(retryAfterMs / 1000)}s`);
    this.name = "GitHubRateLimitError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

type HeaderBag = Record<string, string | number | undefined> | { get(name: string): string | null };

function readHeader(headers: HeaderBag, name: string): string | undefined {
  if (typeof (headers as { get?: unknown }).get === "function") {
    return (headers as { get(n: string): string | null }).get(name) ?? undefined;
  }
  const value = (headers as Record<string, string | number | undefined>)[name];
  return value === undefined ? undefined : String(value);
}

/**
 * Works out how long to wait from GitHub response headers.
 * Uses retry-after when present, otherwise x-ratelimit-reset, otherwise a 60 second default.
 */
export function retryAfterFromHeaders(headers: HeaderBag, now: number = Date.now()): number {
  const retryAfter = readHeader(headers, "retry-after");
  if (retryAfter !== undefined && Number.isFinite(Number(retryAfter))) {
    return Math.max(0, Number(retryAfter)) * 1000;
  }
  const reset = readHeader(headers, "x-ratelimit-reset");
  if (reset !== undefined && Number.isFinite(Number(reset))) {
    return Math.max(0, Number(reset) * 1000 - now);
  }
  return 60_000;
}

/** True when the remaining quota is nearly gone and the caller should stop before the next call. */
export function isNearlyExhausted(headers: HeaderBag, floor = 5): boolean {
  const remaining = readHeader(headers, "x-ratelimit-remaining");
  return remaining !== undefined && Number(remaining) <= floor;
}

/** Turns an Octokit RequestError for 403/429 into a GitHubRateLimitError. Other errors return null. */
export function rateLimitFromError(err: unknown, now: number = Date.now()): GitHubRateLimitError | null {
  const e = err as { status?: number; response?: { headers?: Record<string, string | undefined> } };
  if (e.status !== 403 && e.status !== 429) return null;
  const headers = e.response?.headers ?? {};
  const limited =
    e.status === 429 || headers["retry-after"] !== undefined || headers["x-ratelimit-remaining"] === "0";
  return limited ? new GitHubRateLimitError(e.status, retryAfterFromHeaders(headers, now)) : null;
}
