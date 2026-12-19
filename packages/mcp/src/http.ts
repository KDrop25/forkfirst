import type { Db } from "@forkfirst/db";
import type { Catalogue, SealKeys } from "@forkfirst/skills";
import {
  type AuthInfo,
  OAuthError,
  OAuthErrorCode,
  requireBearerAuth,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { type McpUrls, OAuthFailure } from "./oauth.js";
import { type Caller, verifyAccessToken } from "./oauth-store.js";
import type { SlidingWindowLimiter } from "./ratelimit.js";
import { buildMcpServer } from "./tools.js";

export const MCP_MAX_BODY_BYTES = 256 * 1024;

export interface McpHttpDeps {
  db: Db;
  keys: SealKeys;
  catalogue: Catalogue;
  limiter: SlidingWindowLimiter;
  urls: McpUrls;
  now?: () => Date;
}

/**
 * The MCP endpoint. Stateless: every request gets a fresh server bound to the caller in its bearer token.
 * Missing or invalid tokens get 401 with a WWW-Authenticate challenge that points at the protected resource
 * metadata. Per-tool scopes are checked inside each tool.
 */
export async function handleMcpRequest(request: Request, deps: McpHttpDeps): Promise<Response> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MCP_MAX_BODY_BYTES) {
    return Response.json({ error: "payload_too_large" }, { status: 413 });
  }

  let caller: Caller | undefined;
  const gate = requireBearerAuth({
    verifier: {
      verifyAccessToken: async (token: string): Promise<AuthInfo> => {
        try {
          caller = await verifyAccessToken(deps.db, token, deps.urls.resource, deps.now?.() ?? new Date());
        } catch (err) {
          if (err instanceof OAuthFailure) throw new OAuthError(OAuthErrorCode.InvalidToken, err.message);
          throw err;
        }
        return {
          token,
          clientId: caller.clientId,
          scopes: caller.scopes,
          expiresAt: caller.expiresAt,
          resource: new URL(deps.urls.resource),
        };
      },
    },
    resourceMetadataUrl: `${deps.urls.issuer}/.well-known/oauth-protected-resource/mcp`,
    expectedResource: new URL(deps.urls.resource),
  });

  const auth = await gate(request);
  if (auth instanceof Response) return auth;
  if (!caller) return Response.json({ error: "invalid_token" }, { status: 401 });

  const server = buildMcpServer(
    {
      db: deps.db,
      keys: deps.keys,
      catalogue: deps.catalogue,
      limiter: deps.limiter,
      siteUrl: deps.urls.issuer,
      now: deps.now,
    },
    caller,
  );
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await server.connect(transport);
  return transport.handleRequest(request, { authInfo: auth });
}
