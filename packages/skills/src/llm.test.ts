import { describe, expect, it } from "vitest";
import { loadCatalogue } from "./catalogue.js";
import { isLocalUrl, llamaConfigFromEnv, suggestSkillsWithLlama } from "./llm.js";

const catalogue = loadCatalogue().skills;
const on = { enabled: true, baseUrl: "http://127.0.0.1:8080", timeoutMs: 5000 };

function reply(content: string): typeof fetch {
  return (async () =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })) as typeof fetch;
}

describe("optional llama.cpp extractor", () => {
  it("is off by default", () => {
    expect(llamaConfigFromEnv({}).enabled).toBe(false);
  });

  it("returns nothing and makes no request when the flag is off", async () => {
    let called = false;
    const fake = (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch;
    const out = await suggestSkillsWithLlama("Uses TypeScript", catalogue, { ...on, enabled: false }, fake);
    expect(out).toEqual([]);
    expect(called).toBe(false);
  });

  it("refuses a URL that is not on this machine", async () => {
    expect(isLocalUrl("https://api.example.test")).toBe(false);
    expect(isLocalUrl("http://127.0.0.1:8080")).toBe(true);
    const out = await suggestSkillsWithLlama(
      "x",
      catalogue,
      { ...on, baseUrl: "https://api.example.test" },
      reply('["typescript"]'),
    );
    expect(out).toEqual([]);
  });

  it("keeps only slugs from the catalogue", async () => {
    const out = await suggestSkillsWithLlama(
      "Uses TypeScript and Haskell",
      catalogue,
      on,
      reply('Here you go: ["typescript", "haskell", "typescript"]'),
    );
    expect(out).toEqual(["typescript"]);
  });

  it("returns nothing for a malformed answer", async () => {
    expect(await suggestSkillsWithLlama("x", catalogue, on, reply("not json"))).toEqual([]);
  });
});
