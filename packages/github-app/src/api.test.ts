import { describe, expect, it, vi } from "vitest";
import { fetchRepoAdmin, listAdminRepos } from "./api.js";

function fakeFetch(status: number, body: unknown = {}) {
  return vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}

describe("fetchRepoAdmin", () => {
  it("reports admin when the repo permissions say so", async () => {
    const f = fakeFetch(200, { permissions: { admin: true, push: true } });
    const out = await fetchRepoAdmin("token-1", "acme/widgets", {
      baseUrl: "https://api.example.test/",
      fetch: f,
    });
    expect(out).toEqual({ admin: true });
    expect(f.mock.calls[0]?.[0]).toBe("https://api.example.test/repos/acme/widgets");
    const init = f.mock.calls[0]?.[1] ?? {};
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token-1");
  });

  it("reports not admin for write-only access", async () => {
    const out = await fetchRepoAdmin("t", "acme/widgets", {
      baseUrl: "https://api.example.test",
      fetch: fakeFetch(200, { permissions: { admin: false, push: true } }),
    });
    expect(out).toEqual({ admin: false });
  });

  it("returns null for a 404 and throws for other failures", async () => {
    expect(
      await fetchRepoAdmin("t", "acme/missing", { baseUrl: "https://x.test", fetch: fakeFetch(404, {}) }),
    ).toBeNull();
    await expect(
      fetchRepoAdmin("t", "acme/widgets", { baseUrl: "https://x.test", fetch: fakeFetch(500, {}) }),
    ).rejects.toThrow("status 500");
  });

  it("only ever sends GET requests", async () => {
    const f = fakeFetch(200, { permissions: { admin: true } });
    await fetchRepoAdmin("t", "acme/widgets", { baseUrl: "https://x.test", fetch: f });
    for (const call of f.mock.calls) expect(call[1]?.method).toBe("GET");
  });
});

describe("listAdminRepos", () => {
  it("collects only the repos where the token has admin, across pages", async () => {
    const first = Array.from({ length: 100 }, (_, i) => ({
      full_name: `acme/repo-${i}`,
      permissions: { admin: i % 10 === 0 },
    }));
    const second = [
      { full_name: "acme/last", permissions: { admin: true } },
      { full_name: "acme/other", permissions: { admin: false } },
    ];
    const f = vi.fn(
      async (url: string | URL | Request) =>
        new Response(JSON.stringify(new URL(String(url)).searchParams.get("page") === "1" ? first : second), {
          status: 200,
        }),
    );
    const admin = await listAdminRepos("t", { baseUrl: "https://x.test", fetch: f });
    expect(f).toHaveBeenCalledTimes(2);
    expect(admin.has("acme/repo-0")).toBe(true);
    expect(admin.has("acme/repo-1")).toBe(false);
    expect(admin.has("acme/last")).toBe(true);
    expect(admin.has("acme/other")).toBe(false);
    expect(admin.size).toBe(11);
  });

  it("throws when GitHub refuses the token", async () => {
    await expect(
      listAdminRepos("bad", { baseUrl: "https://x.test", fetch: fakeFetch(401, {}) }),
    ).rejects.toThrow("status 401");
  });
});
