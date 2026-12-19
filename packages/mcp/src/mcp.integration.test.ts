import {
  alertChannels,
  alertsSent,
  createDb,
  type Db,
  issues,
  repos,
  runMigrations,
  savedFilters,
  seedReferenceData,
  sql,
  users,
} from "@forkfirst/db";
import { loadCatalogue, type SealKeys, saveSkills, sealKeysFrom, syncCatalogue } from "@forkfirst/skills";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkAuthorizeRequest, type OAuthDeps, registerEndpoint, tokenEndpoint } from "./endpoints.js";
import { handleMcpRequest, type McpHttpDeps } from "./http.js";
import { type McpScope, mcpUrls, newSecret, sha256Base64Url } from "./oauth.js";
import {
  exchangeAuthCode,
  issueAuthCode,
  listConnectedApps,
  registerDynamicClient,
  revokeConnectedApp,
} from "./oauth-store.js";
import { SlidingWindowLimiter } from "./ratelimit.js";

/** Needs DATABASE_URL pointing at a disposable Postgres 16. Truncates the tables it uses. */
const databaseUrl = process.env.DATABASE_URL;
const keys: SealKeys = sealKeysFrom(Buffer.alloc(32, 9).toString("base64"));
const catalogue = loadCatalogue();
const SITE = "https://forkfirst.test";
const urls = mcpUrls(SITE);
const REDIRECT = "http://127.0.0.1:53682/callback";
const ALICE_EMAIL = "alice-private@example.test";
const noFetch = async () => {
  throw new Error("network is off in tests");
};

describe.skipIf(!databaseUrl)("remote MCP server (database)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let limiter: SlidingWindowLimiter;
  const now = new Date();
  let oauth: OAuthDeps;
  let mcp: McpHttpDeps;
  let clientId: string;
  const ALICE = "u-alice";
  let issueA = 0;
  let issueB = 0;

  beforeAll(async () => {
    const conn = createDb(databaseUrl as string);
    db = conn.db;
    close = () => conn.pool.end();
    await runMigrations(db);
    await seedReferenceData(db);
    await db.execute(
      sql`TRUNCATE users, repos, skills, quiz_questions, mcp_clients RESTART IDENTITY CASCADE`,
    );
    await syncCatalogue(db, catalogue);
    limiter = new SlidingWindowLimiter({ limit: 60, windowMs: 60_000 });
    oauth = { db, urls, fetch: noFetch, now: () => now };
    mcp = { db, keys, catalogue, limiter, urls, now: () => now };

    await db.insert(users).values({ id: ALICE, email: ALICE_EMAIL, name: "Alice" });
    await saveSkills(db, keys, ALICE, [{ slug: "typescript", level: 3, source: "form", confirmed: true }]);

    const [repo] = await db
      .insert(repos)
      .values({
        githubId: 1001n,
        fullName: "acme/widgets",
        owner: "acme",
        name: "widgets",
        primaryLanguage: "TypeScript",
        languages: ["TypeScript"],
        frameworkHints: ["React"],
        stars: 800,
        eligible: true,
        alertCap: 25,
      })
      .returning({ id: repos.id });
    const [optedOut] = await db
      .insert(repos)
      .values({
        githubId: 1002n,
        fullName: "closed/shop",
        owner: "closed",
        name: "shop",
        primaryLanguage: "TypeScript",
        languages: ["TypeScript"],
        eligible: true,
        optedOut: true,
      })
      .returning({ id: repos.id });
    const base = {
      nodeId: "N",
      number: 1,
      url: "",
      bodyLength: 40,
      updatedAt: now,
      score: 70,
      difficulty: 2,
      active: true,
    };
    const [a] = await db
      .insert(issues)
      .values({
        ...base,
        githubId: 2001n,
        repoId: repo?.id ?? 0,
        number: 11,
        url: "https://github.com/acme/widgets/issues/11",
        title: "Tooltip flickers on resize",
        bodyExcerpt: "Steps: resize.\u0007 The tooltip flickers.",
        labels: ["bug", "good first issue"],
        kinds: ["bug", "beginner"],
        requiredSkills: ["typescript"],
        score: 90,
      })
      .returning({ id: issues.id });
    const [b] = await db
      .insert(issues)
      .values({
        ...base,
        githubId: 2002n,
        repoId: repo?.id ?? 0,
        number: 12,
        url: "https://github.com/acme/widgets/issues/12",
        title: "Document the config keys",
        labels: ["docs"],
        kinds: ["docs"],
        requiredSkills: [],
      })
      .returning({ id: issues.id });
    await db
      .insert(issues)
      .values({
        ...base,
        githubId: 2003n,
        repoId: repo?.id ?? 0,
        number: 13,
        url: "https://github.com/acme/widgets/issues/13",
        title: "Already at the alert cap",
        labels: ["bug"],
        kinds: ["bug"],
        requiredSkills: ["typescript"],
        sentCount: 25,
      })
      .returning({ id: issues.id });
    await db
      .insert(issues)
      .values({
        ...base,
        githubId: 2004n,
        repoId: optedOut?.id ?? 0,
        number: 5,
        url: "https://github.com/closed/shop/issues/5",
        title: "Opted-out repo issue",
        labels: [],
        kinds: ["bug"],
        requiredSkills: ["typescript"],
      })
      .returning({ id: issues.id });
    issueA = a?.id ?? 0;
    issueB = b?.id ?? 0;
  });

  afterAll(async () => {
    await close?.();
  });

  /** Runs the real authorization-code flow and returns tokens. Scopes default to all four. */
  async function connect(scope: string, verifier = newSecret(48)) {
    const client = await registerDynamicClient(
      db,
      { clientName: "Test Client", redirectUris: [REDIRECT] },
      now,
    );
    clientId = client.clientId;
    const check = await checkAuthorizeRequest(
      {
        response_type: "code",
        client_id: client.clientId,
        redirect_uri: REDIRECT,
        scope,
        state: "xyz",
        code_challenge: sha256Base64Url(verifier),
        code_challenge_method: "S256",
        resource: urls.resource,
      },
      oauth,
    );
    if (!check.ok) throw new Error(`authorize check failed: ${JSON.stringify(check)}`);
    const code = await issueAuthCode(
      db,
      {
        userId: ALICE,
        client: check.client,
        redirectUri: check.redirectUri,
        codeChallenge: check.codeChallenge,
        scopes: check.scopes,
        resource: check.resource,
      },
      now,
    );
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: client.clientId,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    });
    const res = await tokenEndpoint(
      new Request(`${SITE}/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body,
      }),
      oauth,
    );
    expect(res.status).toBe(200);
    return (await res.json()) as {
      access_token: string;
      refresh_token: string;
      scope: string;
      expires_in: number;
    };
  }

  async function rpc(token: string | null, method: string, params: Record<string, unknown> = {}) {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await handleMcpRequest(
      new Request(urls.resource, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
      mcp,
    );
    const text = await res.text();
    if (res.status !== 200)
      return { status: res.status, www: res.headers.get("www-authenticate"), body: text };
    const data = res.headers.get("content-type")?.includes("event-stream")
      ? JSON.parse(
          text
            .split("\n")
            .find((l) => l.startsWith("data: "))
            ?.slice(6) ?? "{}",
        )
      : JSON.parse(text);
    return { status: res.status, body: data };
  }

  async function callTool(token: string, name: string, args: Record<string, unknown> = {}) {
    const r = await rpc(token, "tools/call", { name, arguments: args });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}: ${r.body}`);
    const result = r.body.result as {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content: Array<{ text: string }>;
    };
    return {
      isError: result.isError === true,
      data:
        result.structuredContent ?? (JSON.parse(result.content[0]?.text ?? "{}") as Record<string, unknown>),
      raw: result.content[0]?.text ?? "",
    };
  }

  describe("OAuth flow", () => {
    it("rejects a request with no token and points at the protected resource metadata", async () => {
      const r = await rpc(null, "tools/list");
      expect(r.status).toBe(401);
      expect(r.www).toContain(`${SITE}/.well-known/oauth-protected-resource/mcp`);
    });

    it("rejects a made-up token", async () => {
      const r = await rpc("not-a-real-token", "tools/list");
      expect(r.status).toBe(401);
    });

    it("issues tokens after PKCE, and the token works on /mcp with the granted scopes", async () => {
      const t = await connect("issues:read profile:read");
      expect(t.expires_in).toBe(3600);
      expect(t.scope).toBe("issues:read profile:read");
      const list = await rpc(t.access_token, "tools/list");
      expect(list.status).toBe(200);
      const names = (list.body.result.tools as Array<{ name: string }>).map((x) => x.name).sort();
      expect(names).toEqual(
        [
          "get_issue",
          "get_my_profile",
          "search_issues",
          "suggest_issues_for_me",
          "subscribe_alerts",
          "save_filter",
          "update_skill_profile",
        ].sort(),
      );
    });

    it("refuses a wrong code_verifier and burns the code", async () => {
      const verifier = newSecret(48);
      const client = await registerDynamicClient(
        db,
        { clientName: "Bad PKCE", redirectUris: [REDIRECT] },
        now,
      );
      const check = await checkAuthorizeRequest(
        {
          response_type: "code",
          client_id: client.clientId,
          redirect_uri: REDIRECT,
          code_challenge: sha256Base64Url(verifier),
          code_challenge_method: "S256",
        },
        oauth,
      );
      if (!check.ok) throw new Error("setup");
      const code = await issueAuthCode(
        db,
        {
          userId: ALICE,
          client,
          redirectUri: REDIRECT,
          codeChallenge: sha256Base64Url(verifier),
          scopes: ["issues:read"],
          resource: urls.resource,
        },
        now,
      );
      await expect(
        exchangeAuthCode(
          db,
          { code, clientId: client.clientId, redirectUri: REDIRECT, codeVerifier: newSecret(48) },
          now,
        ),
      ).rejects.toMatchObject({ code: "invalid_grant" });
      await expect(
        exchangeAuthCode(
          db,
          { code, clientId: client.clientId, redirectUri: REDIRECT, codeVerifier: verifier },
          now,
        ),
      ).rejects.toMatchObject({ code: "invalid_grant" });
    });

    it("refuses a code used twice, an expired code, and a different redirect_uri", async () => {
      const verifier = newSecret(48);
      const client = await registerDynamicClient(db, { clientName: "Replay", redirectUris: [REDIRECT] }, now);
      const mk = () =>
        issueAuthCode(
          db,
          {
            userId: ALICE,
            client,
            redirectUri: REDIRECT,
            codeChallenge: sha256Base64Url(verifier),
            scopes: ["issues:read"],
            resource: urls.resource,
          },
          now,
        );
      const code = await mk();
      await exchangeAuthCode(
        db,
        { code, clientId: client.clientId, redirectUri: REDIRECT, codeVerifier: verifier },
        now,
      );
      await expect(
        exchangeAuthCode(
          db,
          { code, clientId: client.clientId, redirectUri: REDIRECT, codeVerifier: verifier },
          now,
        ),
      ).rejects.toMatchObject({ code: "invalid_grant" });

      const old = await mk();
      const later = new Date(now.getTime() + 61_000);
      await expect(
        exchangeAuthCode(
          db,
          { code: old, clientId: client.clientId, redirectUri: REDIRECT, codeVerifier: verifier },
          later,
        ),
      ).rejects.toMatchObject({ code: "invalid_grant" });

      const other = await mk();
      await expect(
        exchangeAuthCode(
          db,
          {
            code: other,
            clientId: client.clientId,
            redirectUri: "http://127.0.0.1:9/x",
            codeVerifier: verifier,
          },
          now,
        ),
      ).rejects.toMatchObject({ code: "invalid_grant" });
    });

    it("only registers a redirect checked at authorize time, and refuses an unregistered one", async () => {
      const client = await registerDynamicClient(db, { clientName: "Strict", redirectUris: [REDIRECT] }, now);
      const check = await checkAuthorizeRequest(
        {
          response_type: "code",
          client_id: client.clientId,
          redirect_uri: "https://attacker.example/cb",
          code_challenge: "x".repeat(43),
          code_challenge_method: "S256",
        },
        oauth,
      );
      expect(check).toMatchObject({ ok: false, kind: "page" });
    });

    it("asks for PKCE and refuses plain challenges and unknown scopes by redirecting with an error", async () => {
      const client = await registerDynamicClient(db, { clientName: "Plain", redirectUris: [REDIRECT] }, now);
      const plain = await checkAuthorizeRequest(
        {
          response_type: "code",
          client_id: client.clientId,
          redirect_uri: REDIRECT,
          code_challenge: "abc",
          code_challenge_method: "plain",
          state: "s1",
        },
        oauth,
      );
      expect(plain).toMatchObject({ ok: false, kind: "redirect", error: "invalid_request", state: "s1" });
      const scope = await checkAuthorizeRequest(
        {
          response_type: "code",
          client_id: client.clientId,
          redirect_uri: REDIRECT,
          scope: "admin",
          code_challenge: "abc",
          code_challenge_method: "S256",
        },
        oauth,
      );
      expect(scope).toMatchObject({ ok: false, kind: "redirect", error: "invalid_scope" });
    });

    it("registers a client over HTTP (DCR) and accepts a Client ID Metadata Document client", async () => {
      const reg = await registerEndpoint(
        new Request(`${SITE}/oauth/register`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            client_name: "Claude Code",
            redirect_uris: [REDIRECT],
            token_endpoint_auth_method: "none",
          }),
        }),
        oauth,
      );
      expect(reg.status).toBe(201);
      const body = (await reg.json()) as { client_id: string; token_endpoint_auth_method: string };
      expect(body.token_endpoint_auth_method).toBe("none");

      const badReg = await registerEndpoint(
        new Request(`${SITE}/oauth/register`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ redirect_uris: ["http://evil.example/cb"] }),
        }),
        oauth,
      );
      expect(badReg.status).toBe(400);

      const cimdId = "https://app.example.org/oauth/client.json";
      const cimdDeps: OAuthDeps = {
        ...oauth,
        resolve: async () => ["93.184.216.34"],
        fetch: async () =>
          new Response(
            JSON.stringify({
              client_id: cimdId,
              client_name: "Hosted App",
              redirect_uris: ["https://app.example.org/cb"],
            }),
          ),
      };
      const check = await checkAuthorizeRequest(
        {
          response_type: "code",
          client_id: cimdId,
          redirect_uri: "https://app.example.org/cb",
          code_challenge: sha256Base64Url("v".repeat(43)),
          code_challenge_method: "S256",
        },
        cimdDeps,
      );
      expect(check).toMatchObject({ ok: true, client: { clientName: "Hosted App", source: "cimd" } });
      const unreachable = await checkAuthorizeRequest(
        {
          response_type: "code",
          client_id: "https://internal.example.org/c.json",
          redirect_uri: "https://app.example.org/cb",
          code_challenge: "x".repeat(43),
          code_challenge_method: "S256",
        },
        { ...cimdDeps, resolve: async () => ["10.0.0.9"] },
      );
      expect(unreachable).toMatchObject({ ok: false, kind: "page" });
    });

    it("refreshes once per token and revokes the connection when an old refresh token is replayed", async () => {
      const t = await connect("issues:read");
      const refresh = (token: string) =>
        tokenEndpoint(
          new Request(`${SITE}/oauth/token`, {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              grant_type: "refresh_token",
              refresh_token: token,
              client_id: clientId,
            }),
          }),
          oauth,
        );
      const first = await refresh(t.refresh_token);
      expect(first.status).toBe(200);
      const next = (await first.json()) as { access_token: string; refresh_token: string };
      expect(next.refresh_token).not.toBe(t.refresh_token);

      const replay = await refresh(t.refresh_token);
      expect(replay.status).toBe(400);
      const stillBlocked = await refresh(next.refresh_token);
      expect(stillBlocked.status).toBe(400);
      const r = await rpc(next.access_token, "tools/list");
      expect(r.status).toBe(401);
    });

    it("lists connected apps and revokes one, after which its token stops working", async () => {
      const t = await connect("issues:read");
      const apps = await listConnectedApps(db, ALICE);
      expect(apps.length).toBeGreaterThan(0);
      const mine = apps.find((a) => a.clientId === clientId);
      expect(mine).toBeDefined();
      expect(await revokeConnectedApp(db, "someone-else", mine?.grantId ?? "x", now)).toBe(false);
      expect(await revokeConnectedApp(db, ALICE, mine?.grantId ?? "x", now)).toBe(true);
      const r = await rpc(t.access_token, "tools/list");
      expect(r.status).toBe(401);
    });

    it("an access token expires after an hour", async () => {
      const t = await connect("issues:read");
      const later = new Date(now.getTime() + 3601_000);
      const res = await handleMcpRequest(
        new Request(urls.resource, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${t.access_token}`,
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        }),
        { ...mcp, now: () => later },
      );
      expect(res.status).toBe(401);
    });
  });

  describe("tools", () => {
    let readToken = "";
    let fullToken = "";

    beforeAll(async () => {
      readToken = (await connect("issues:read profile:read")).access_token;
      fullToken = (await connect("issues:read profile:read profile:write alerts:write")).access_token;
    });

    it("search_issues returns URL, repo, labels, difficulty and why, without private data", async () => {
      const r = await callTool(readToken, "search_issues", { languages: ["TypeScript"], kinds: ["bug"] });
      expect(r.isError).toBe(false);
      const items = r.data.issues as Array<Record<string, unknown>>;
      const urls_ = items.map((i) => i.issueUrl);
      expect(urls_).toContain("https://github.com/acme/widgets/issues/11");
      expect(urls_).not.toContain("https://github.com/closed/shop/issues/5");
      const first = items.find((i) => i.issueUrl === "https://github.com/acme/widgets/issues/11");
      expect(first).toMatchObject({
        repo: "acme/widgets",
        difficulty: { level: 2, label: "Easy" },
        labels: ["bug", "good first issue"],
      });
      expect(first?.why).toBe("Matches typescript, bug");
      expect(r.raw).not.toContain(ALICE_EMAIL);
    });

    it("search_issues pages with a cursor and rejects a bad one", async () => {
      const page = await callTool(readToken, "search_issues", { limit: 1 });
      expect((page.data.issues as unknown[]).length).toBe(1);
      expect(typeof page.data.nextCursor).toBe("string");
      const next = await callTool(readToken, "search_issues", { limit: 1, cursor: page.data.nextCursor });
      expect((next.data.issues as Array<{ issueUrl: string }>)[0]?.issueUrl).not.toBe(
        (page.data.issues as Array<{ issueUrl: string }>)[0]?.issueUrl,
      );
      const bad = await callTool(readToken, "search_issues", { cursor: "%%%" });
      expect(bad.isError).toBe(true);
      expect(JSON.parse(bad.raw).error).toBe("invalid_cursor");
    });

    it("get_issue returns one open issue by URL, sanitised, and hides opted-out repos", async () => {
      const r = await callTool(readToken, "get_issue", {
        issueUrl: "https://github.com/acme/widgets/issues/11",
      });
      expect(r.isError).toBe(false);
      const issue = r.data.issue as Record<string, unknown>;
      expect(issue.bodyExcerpt).toBe("Steps: resize. The tooltip flickers.");
      expect(issue.requiredSkills).toEqual(["typescript"]);
      const hidden = await callTool(readToken, "get_issue", { repo: "closed/shop", number: 5 });
      expect(hidden.isError).toBe(true);
      expect(JSON.parse(hidden.raw).error).toBe("not_found");
      const bad = await callTool(readToken, "get_issue", { issueUrl: "https://example.com/x" });
      expect(JSON.parse(bad.raw).error).toBe("invalid_input");
    });

    it("suggest_issues_for_me ranks by confirmed skills, skips capped issues, and counts each suggestion once", async () => {
      const r = await callTool(readToken, "suggest_issues_for_me", { limit: 10 });
      const sugg = r.data.suggestions as Array<{ issueUrl: string; why: string; stretch: boolean }>;
      const urlsOut = sugg.map((s) => s.issueUrl);
      expect(urlsOut).toContain("https://github.com/acme/widgets/issues/11");
      expect(urlsOut).not.toContain("https://github.com/acme/widgets/issues/13");
      expect(urlsOut).not.toContain("https://github.com/closed/shop/issues/5");
      expect(sugg[0]?.why).toContain("TypeScript 3");

      const [before] = await db
        .select({ n: sql<number>`sent_count` })
        .from(issues)
        .where(sql`id = ${issueA}`);
      await callTool(readToken, "suggest_issues_for_me", { limit: 10 });
      const [after] = await db.select({ n: sql<number>`sent_count` }).from(issues).where(sql`id = ${issueA}`);
      expect(Number(after?.n)).toBe(Number(before?.n));
      const recorded = await db
        .select()
        .from(alertsSent)
        .where(sql`issue_id = ${issueA} and channel = 'mcp'`);
      expect(recorded).toHaveLength(1);
    });

    it("suggest_issues_for_me respects the 25 cap that suggestions share with alerts", async () => {
      await db.execute(sql`update issues set sent_count = 24 where id = ${issueB}`);
      await db
        .update(issues)
        .set({ requiredSkills: ["typescript"] })
        .where(sql`id = ${issueB}`);
      const r = await callTool(readToken, "suggest_issues_for_me", { limit: 25 });
      const urlsOut = (r.data.suggestions as Array<{ issueUrl: string }>).map((s) => s.issueUrl);
      expect(urlsOut).toContain("https://github.com/acme/widgets/issues/12");
      const r2 = await callTool(readToken, "suggest_issues_for_me", { limit: 25 });
      expect(r2.data.suggestions).toBeDefined();
      const [b] = await db.select({ n: sql<number>`sent_count` }).from(issues).where(sql`id = ${issueB}`);
      expect(Number(b?.n)).toBe(25);
      await db.update(issues).set({ requiredSkills: [] }).where(sql`id = ${issueB}`);
    });

    it("get_my_profile lists skills with levels and confirmation, and no contact details", async () => {
      const r = await callTool(readToken, "get_my_profile");
      const skills = r.data.skills as Array<Record<string, unknown>>;
      expect(skills).toEqual([
        expect.objectContaining({
          slug: "typescript",
          name: "TypeScript",
          level: 3,
          levelLabel: "Strong",
          confirmed: true,
        }),
      ]);
      expect(r.raw).not.toContain(ALICE_EMAIL);
    });

    it("update_skill_profile stores unconfirmed changes that do not affect matching", async () => {
      const r = await callTool(fullToken, "update_skill_profile", { skills: [{ slug: "python", level: 2 }] });
      expect(r.isError).toBe(false);
      expect(r.data.stored_unconfirmed).toEqual(["python"]);
      const profile = await callTool(readToken, "get_my_profile");
      const py = (profile.data.skills as Array<{ slug: string; confirmed: boolean; source: string }>).find(
        (s) => s.slug === "python",
      );
      expect(py).toMatchObject({ confirmed: false, source: "mcp" });
    });

    it("update_skill_profile refuses slugs that are not in the catalogue", async () => {
      const r = await callTool(fullToken, "update_skill_profile", {
        skills: [{ slug: "not-a-skill", level: 1 }],
      });
      expect(r.isError).toBe(true);
      expect(JSON.parse(r.raw).error).toBe("unknown_skill");
    });

    it("save_filter needs a confirmed channel and stores inactive filters", async () => {
      const r = await callTool(fullToken, "save_filter", {
        name: "TS bugs",
        languages: ["TypeScript"],
        kinds: ["bug"],
        channels: ["email"],
      });
      expect(JSON.parse(r.raw).error).toBe("channel_not_set_up");

      const ok = await callTool(fullToken, "save_filter", {
        name: "TS bugs",
        languages: ["TypeScript"],
        kinds: ["bug"],
      });
      expect(ok.isError).toBe(false);
      expect(ok.data).toMatchObject({ active: false, channels: [] });
      const filterId = ok.data.filterId as number;
      const [row] = await db.select().from(savedFilters).where(sql`id = ${filterId}`);
      expect(row?.active).toBe(false);
    });

    it("subscribe_alerts refuses to turn on a filter with no confirmed channel, and allows pausing", async () => {
      const made = await callTool(fullToken, "save_filter", { name: "Docs", kinds: ["docs"] });
      const filterId = made.data.filterId as number;
      const denied = await callTool(fullToken, "subscribe_alerts", { filterId, active: true });
      expect(JSON.parse(denied.raw).error).toBe("channel_not_set_up");

      await db
        .insert(alertChannels)
        .values({ userId: ALICE, kind: "email", address: ALICE_EMAIL, confirmedAt: now });
      const enabledWithoutChannel = await callTool(fullToken, "subscribe_alerts", { filterId, active: true });
      expect(JSON.parse(enabledWithoutChannel.raw).error).toBe("channel_not_set_up");

      await db.execute(sql`update saved_filters set channels = '["email"]'::jsonb where id = ${filterId}`);
      const on = await callTool(fullToken, "subscribe_alerts", { filterId, active: true });
      expect(on.data).toMatchObject({ filterId, active: true });
      const off = await callTool(fullToken, "subscribe_alerts", { filterId, active: false });
      expect(off.data).toMatchObject({ active: false });
    });

    it("subscribe_alerts cannot touch another user's filter", async () => {
      const made = await callTool(fullToken, "save_filter", { name: "Mine" });
      await db.insert(users).values({ id: "u-bob", email: "bob@example.test", name: "Bob" });
      const bobToken = await connectAs("u-bob");
      const r = await callTool(bobToken, "subscribe_alerts", {
        filterId: made.data.filterId as number,
        active: false,
      });
      expect(JSON.parse(r.raw).error).toBe("not_found");
    });

    it("a token without a scope gets insufficient_scope from tools that need it", async () => {
      const r = await callTool(readToken, "update_skill_profile", { skills: [{ slug: "python", level: 1 }] });
      expect(JSON.parse(r.raw).error).toBe("insufficient_scope");
      const s = await callTool(readToken, "save_filter", { name: "x" });
      expect(JSON.parse(s.raw).error).toBe("insufficient_scope");
    });

    it("rate-limits tool calls per user", async () => {
      const tight = new SlidingWindowLimiter({ limit: 2, windowMs: 60_000, now: () => now.getTime() });
      mcp = { ...mcp, limiter: tight };
      try {
        await callTool(readToken, "get_my_profile");
        await callTool(readToken, "get_my_profile");
        const third = await callTool(readToken, "get_my_profile");
        expect(JSON.parse(third.raw).error).toBe("rate_limited");
      } finally {
        mcp = { ...mcp, limiter };
      }
    });
  });

  async function connectAs(userId: string): Promise<string> {
    const verifier = newSecret(48);
    const client = await registerDynamicClient(db, { clientName: "Bob", redirectUris: [REDIRECT] }, now);
    const code = await issueAuthCode(
      db,
      {
        userId,
        client,
        redirectUri: REDIRECT,
        codeChallenge: sha256Base64Url(verifier),
        scopes: ["issues:read", "alerts:write", "profile:read", "profile:write"] as McpScope[],
        resource: urls.resource,
      },
      now,
    );
    const t = await exchangeAuthCode(
      db,
      { code, clientId: client.clientId, redirectUri: REDIRECT, codeVerifier: verifier },
      now,
    );
    return t.access_token;
  }
});
