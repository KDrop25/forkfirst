import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Scopes the remote MCP server understands. Each one is listed on the connected apps page and in the README. */
export const MCP_SCOPES = {
  "issues:read": "Read open issues, issue details and search results.",
  "profile:read": "Read your skill profile.",
  "profile:write": "Suggest changes to your skill profile. Changes wait for your confirmation on the site.",
  "alerts:write": "Save filters and turn alerts on or off. Alerts go to the channels you already set up.",
} as const;
export type McpScope = keyof typeof MCP_SCOPES;

export const DEFAULT_SCOPE: McpScope = "issues:read";

/** Short-lived access tokens; the client refreshes them with a refresh token. */
export const ACCESS_TOKEN_SECONDS = 60 * 60;
export const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;
export const AUTH_CODE_SECONDS = 60;

export interface McpUrls {
  /** Origin of the site, without a trailing slash. Also the issuer of the authorization server. */
  issuer: string;
  /** The MCP endpoint, which is the RFC 8707 resource identifier. */
  resource: string;
}

export function mcpUrls(siteUrl: string): McpUrls {
  const issuer = siteUrl.replace(/\/+$/, "");
  return { issuer, resource: `${issuer}/mcp` };
}

export class OAuthFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function parseScope(raw: string | null | undefined): McpScope[] {
  if (raw === null || raw === undefined || raw.trim() === "") return [DEFAULT_SCOPE];
  const asked = [...new Set(raw.trim().split(/\s+/))];
  const out: McpScope[] = [];
  for (const s of asked) {
    if (!(s in MCP_SCOPES)) throw new OAuthFailure("invalid_scope", `Unknown scope: ${s}`);
    out.push(s as McpScope);
  }
  return out;
}

export function sha256Base64Url(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("base64url");
}

/** Random opaque secret. Only its SHA-256 hash is stored. */
export function newSecret(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

/** PKCE (RFC 7636). Only S256 is accepted, so a plain challenge is never honoured. */
export function verifyPkce(codeVerifier: string, codeChallenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) return false;
  const expected = Buffer.from(sha256Base64Url(codeVerifier));
  const actual = Buffer.from(codeChallenge);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Redirect URIs must be https, or http on a loopback address (RFC 8252 native apps such as Claude Code).
 * No fragments and no embedded credentials.
 */
export function isAllowedRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && LOOPBACK.has(url.hostname);
}

export function protectedResourceMetadata(urls: McpUrls): Record<string, unknown> {
  return {
    resource: urls.resource,
    authorization_servers: [urls.issuer],
    scopes_supported: Object.keys(MCP_SCOPES),
    bearer_methods_supported: ["header"],
    resource_name: "ForkFirst",
    resource_documentation: `${urls.issuer}/docs/mcp`,
  };
}

export function authorizationServerMetadata(urls: McpUrls): Record<string, unknown> {
  return {
    issuer: urls.issuer,
    authorization_endpoint: `${urls.issuer}/oauth/authorize`,
    token_endpoint: `${urls.issuer}/oauth/token`,
    registration_endpoint: `${urls.issuer}/oauth/register`,
    scopes_supported: Object.keys(MCP_SCOPES),
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}
