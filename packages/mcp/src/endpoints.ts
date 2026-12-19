import type { Db } from "@forkfirst/db";
import type { Fetcher, Resolver } from "./cimd.js";
import { isAllowedRedirectUri, type McpScope, type McpUrls, OAuthFailure, parseScope } from "./oauth.js";
import {
  type ClientRecord,
  exchangeAuthCode,
  refreshTokens,
  registerDynamicClient,
  resolveClient,
} from "./oauth-store.js";

/** Headers every OAuth response carries. Tokens are never cached, and public clients may call from a browser. */
export const OAUTH_HEADERS = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version",
} as const;

export interface OAuthDeps {
  db: Db;
  urls: McpUrls;
  fetch: Fetcher;
  resolve?: Resolver;
  now?: () => Date;
}

function errorResponse(err: unknown): Response {
  if (err instanceof OAuthFailure) {
    return Response.json(
      { error: err.code, error_description: err.message },
      { status: err.status, headers: OAUTH_HEADERS },
    );
  }
  console.error("oauth endpoint failed", err instanceof Error ? err.name : "unknown");
  return Response.json({ error: "server_error" }, { status: 500, headers: OAUTH_HEADERS });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: OAUTH_HEADERS });
}

function field(form: URLSearchParams, name: string): string | undefined {
  const v = form.get(name);
  return v === null || v === "" ? undefined : v;
}

/** POST /oauth/token. Supports authorization_code (with PKCE) and refresh_token. */
export async function tokenEndpoint(request: Request, deps: OAuthDeps): Promise<Response> {
  try {
    if (request.method !== "POST") throw new OAuthFailure("invalid_request", "Use POST.", 405);
    const form = await readForm(request);
    const grant = field(form, "grant_type");
    const now = deps.now?.() ?? new Date();
    if (grant === "authorization_code") {
      const code = field(form, "code");
      const clientId = field(form, "client_id");
      const redirectUri = field(form, "redirect_uri");
      const codeVerifier = field(form, "code_verifier");
      if (!code || !clientId || !redirectUri || !codeVerifier) {
        throw new OAuthFailure(
          "invalid_request",
          "code, client_id, redirect_uri and code_verifier are required.",
        );
      }
      const body = await exchangeAuthCode(
        deps.db,
        { code, clientId, redirectUri, codeVerifier, resource: field(form, "resource") },
        now,
      );
      return Response.json(body, { headers: OAUTH_HEADERS });
    }
    if (grant === "refresh_token") {
      const refreshToken = field(form, "refresh_token");
      const clientId = field(form, "client_id");
      if (!refreshToken || !clientId)
        throw new OAuthFailure("invalid_request", "refresh_token and client_id are required.");
      const body = await refreshTokens(deps.db, { refreshToken, clientId }, now);
      return Response.json(body, { headers: OAUTH_HEADERS });
    }
    throw new OAuthFailure(
      "unsupported_grant_type",
      "grant_type must be authorization_code or refresh_token.",
    );
  } catch (err) {
    return errorResponse(err);
  }
}

async function readForm(request: Request): Promise<URLSearchParams> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/x-www-form-urlencoded")) {
    throw new OAuthFailure("invalid_request", "The token request must be form-encoded.");
  }
  const text = await request.text();
  if (text.length > 16 * 1024) throw new OAuthFailure("invalid_request", "The request is too large.");
  return new URLSearchParams(text);
}

/** POST /oauth/register (RFC 7591). Public clients only, so the response has no client secret. */
export async function registerEndpoint(request: Request, deps: OAuthDeps): Promise<Response> {
  try {
    if (request.method !== "POST") throw new OAuthFailure("invalid_request", "Use POST.", 405);
    const text = await request.text();
    if (text.length > 16 * 1024)
      throw new OAuthFailure("invalid_client_metadata", "The request is too large.");
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new OAuthFailure("invalid_client_metadata", "The body must be JSON.");
    }
    const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
    if (b.token_endpoint_auth_method !== undefined && b.token_endpoint_auth_method !== "none") {
      throw new OAuthFailure("invalid_client_metadata", "Only token_endpoint_auth_method none is supported.");
    }
    const redirectUris = Array.isArray(b.redirect_uris) ? b.redirect_uris : [];
    if (!redirectUris.every((u): u is string => typeof u === "string" && isAllowedRedirectUri(u))) {
      throw new OAuthFailure("invalid_redirect_uri", "redirect_uris must be https or loopback http URLs.");
    }
    const client: ClientRecord = await registerDynamicClient(
      deps.db,
      {
        clientName: typeof b.client_name === "string" ? b.client_name : "Unnamed client",
        redirectUris,
      },
      deps.now?.() ?? new Date(),
    );
    return Response.json(
      {
        client_id: client.clientId,
        client_id_issued_at: Math.floor(Date.now() / 1000),
        client_name: client.clientName,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
      { status: 201, headers: OAUTH_HEADERS },
    );
  } catch (err) {
    return errorResponse(err);
  }
}

export interface AuthorizeInput {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  scope?: string;
  state?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  resource?: string;
}

export type AuthorizeCheck =
  | {
      ok: true;
      client: ClientRecord;
      redirectUri: string;
      scopes: McpScope[];
      state?: string;
      codeChallenge: string;
      resource: string;
    }
  | { ok: false; kind: "page"; message: string }
  | { ok: false; kind: "redirect"; redirectUri: string; error: string; description: string; state?: string };

/**
 * Checks an authorization request. Problems with the client or its redirect URI are shown on our own page, because
 * redirecting to an unverified URI would be unsafe. Every other problem is sent back to the registered redirect URI.
 */
export async function checkAuthorizeRequest(input: AuthorizeInput, deps: OAuthDeps): Promise<AuthorizeCheck> {
  if (!input.client_id) return { ok: false, kind: "page", message: "This link does not name an app." };
  let client: ClientRecord;
  try {
    client = await resolveClient(deps.db, input.client_id, {
      fetch: deps.fetch,
      resolve: deps.resolve,
      now: deps.now?.() ?? new Date(),
    });
  } catch {
    return {
      ok: false,
      kind: "page",
      message: "This app could not be verified. Check the link or add the app again.",
    };
  }
  if (!input.redirect_uri || !client.redirectUris.includes(input.redirect_uri)) {
    return { ok: false, kind: "page", message: "The redirect address is not registered for this app." };
  }
  const redirectUri = input.redirect_uri;
  const back = (error: string, description: string) => ({
    ok: false as const,
    kind: "redirect" as const,
    redirectUri,
    error,
    description,
    state: input.state,
  });
  if (input.response_type !== "code")
    return back("unsupported_response_type", "Only response_type code is supported.");
  if (!input.code_challenge || input.code_challenge_method !== "S256") {
    return back("invalid_request", "PKCE is required: send code_challenge with code_challenge_method S256.");
  }
  let scopes: McpScope[];
  try {
    scopes = parseScope(input.scope);
  } catch (err) {
    return back("invalid_scope", err instanceof Error ? err.message : "Unknown scope.");
  }
  const resource = input.resource ?? deps.urls.resource;
  if (resource !== deps.urls.resource)
    return back("invalid_target", "The resource must be the ForkFirst MCP endpoint.");
  return {
    ok: true,
    client,
    redirectUri,
    scopes,
    state: input.state,
    codeChallenge: input.code_challenge,
    resource,
  };
}

export function redirectWithCode(
  redirectUri: string,
  params: Record<string, string | undefined>,
  issuer: string,
): string {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
  url.searchParams.set("iss", issuer);
  return url.toString();
}
