import type { Skill } from "./catalogue.js";

/**
 * Optional suggestion step using a local llama.cpp server (OpenAI-compatible chat endpoint).
 * Off unless SKILL_LLM_ENABLED=true. It only proposes catalogue slugs; the user confirms each one.
 * The endpoint must be on this machine. Nothing is sent to any other host.
 */
export interface LlamaConfig {
  enabled: boolean;
  baseUrl: string;
  timeoutMs: number;
}

export function llamaConfigFromEnv(env: NodeJS.ProcessEnv = process.env): LlamaConfig {
  return {
    enabled: env.SKILL_LLM_ENABLED === "true",
    baseUrl: env.SKILL_LLM_URL ?? "http://127.0.0.1:8080",
    timeoutMs: Number(env.SKILL_LLM_TIMEOUT_MS ?? 20_000),
  };
}

export function isLocalUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Asks the local model which catalogue skills the text shows. Returns slugs from the catalogue only.
 * Returns [] when the flag is off, when the URL is not local, or when the model answers badly.
 */
export async function suggestSkillsWithLlama(
  text: string,
  catalogue: readonly Skill[],
  config: LlamaConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  if (!config.enabled || !isLocalUrl(config.baseUrl)) return [];
  const allowed = new Set(catalogue.map((s) => s.slug));
  const list = catalogue.map((s) => s.slug).join(", ");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const res = await fetchImpl(`${config.baseUrl.replace(/\/+$/, "")}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        temperature: 0,
        max_tokens: 200,
        messages: [
          {
            role: "system",
            content: `You list software skills that appear in a CV. Answer only with a JSON array of slugs taken from this list: ${list}. Use no other words.`,
          },
          { role: "user", content: text.slice(0, 20_000) },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = body.choices?.[0]?.message?.content ?? "";
    const match = content.match(/\[[\s\S]*?\]/);
    if (!match) return [];
    const parsed: unknown = JSON.parse(match[0]);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((v): v is string => typeof v === "string" && allowed.has(v)))];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
