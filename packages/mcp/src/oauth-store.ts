import {
  and,
  type Db,
  desc,
  eq,
  gt,
  isNull,
  mcpAuthCodes,
  mcpClients,
  mcpGrants,
  mcpTokens,
  users,
} from "@forkfirst/db";
import {
  CIMD_MAX_AGE_MS,
  type ClientMetadata,
  type Fetcher,
  fetchClientMetadata,
  type Resolver,
} from "./cimd.js";
import {
  ACCESS_TOKEN_SECONDS,
  AUTH_CODE_SECONDS,
  hashSecret,
  isAllowedRedirectUri,
  type McpScope,
  newSecret,
  OAuthFailure,
  REFRESH_TOKEN_SECONDS,
  verifyPkce,
} from "./oauth.js";

export interface ClientRecord {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  source: "dcr" | "cimd";
}

export interface TokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

/** What the MCP tools know about the caller. Never includes the token itself. */
export interface Caller {
  userId: string;
  grantId: string;
  clientId: string;
  scopes: string[];
  /** Unix seconds. */
  expiresAt: number;
  resource: string;
}

export interface ConnectedApp {
  grantId: string;
  clientId: string;
  clientName: string;
  scopes: string[];
  connectedAt: Date;
  lastUsedAt: Date | null;
}

const toRecord = (row: typeof mcpClients.$inferSelect): ClientRecord => ({
  clientId: row.clientId,
  clientName: row.clientName,
  redirectUris: row.redirectUris,
  source: row.source as "dcr" | "cimd",
});

/** Dynamic Client Registration (RFC 7591). Public clients only; the redirect URIs are checked when registered. */
export async function registerDynamicClient(
  db: Db,
  input: { clientName: string; redirectUris: string[] },
  now = new Date(),
): Promise<ClientRecord> {
  if (input.redirectUris.length === 0 || !input.redirectUris.every(isAllowedRedirectUri)) {
    throw new OAuthFailure("invalid_redirect_uri", "redirect_uris must be https or loopback http URLs.");
  }
  const clientId = `dcr_${newSecret(18)}`;
  const row = {
    clientId,
    clientName: input.clientName.trim().slice(0, 120) || "Unnamed client",
    redirectUris: [...new Set(input.redirectUris)],
    source: "dcr",
    createdAt: now,
  };
  await db.insert(mcpClients).values(row);
  return toRecord({ ...row, fetchedAt: null });
}

/**
 * Finds a client by id. A URL client_id is a Client ID Metadata Document: it is fetched, checked and cached for
 * one hour. Any other id must be one this server registered.
 */
export async function resolveClient(
  db: Db,
  clientId: string,
  deps: { fetch: Fetcher; resolve?: Resolver; now?: Date },
): Promise<ClientRecord> {
  const now = deps.now ?? new Date();
  if (clientId.startsWith("https://")) {
    const [cached] = await db.select().from(mcpClients).where(eq(mcpClients.clientId, clientId));
    if (
      cached?.source === "cimd" &&
      cached.fetchedAt &&
      now.getTime() - cached.fetchedAt.getTime() < CIMD_MAX_AGE_MS
    ) {
      return toRecord(cached);
    }
    const meta: ClientMetadata = await fetchClientMetadata(clientId, deps);
    const values = {
      clientId,
      clientName: meta.clientName,
      redirectUris: meta.redirectUris,
      source: "cimd",
      fetchedAt: now,
    };
    await db
      .insert(mcpClients)
      .values({ ...values, createdAt: now })
      .onConflictDoUpdate({
        target: mcpClients.clientId,
        set: { clientName: values.clientName, redirectUris: values.redirectUris, fetchedAt: now },
      });
    return { clientId, clientName: meta.clientName, redirectUris: meta.redirectUris, source: "cimd" };
  }
  const [row] = await db.select().from(mcpClients).where(eq(mcpClients.clientId, clientId));
  if (row?.source !== "dcr") throw new OAuthFailure("invalid_client", "Unknown client_id.", 401);
  return toRecord(row);
}

/** Creates a single-use code for an approved request. Returns the raw code, which is shown to nobody else. */
export async function issueAuthCode(
  db: Db,
  input: {
    userId: string;
    client: ClientRecord;
    redirectUri: string;
    codeChallenge: string;
    scopes: McpScope[];
    resource: string;
  },
  now = new Date(),
): Promise<string> {
  const code = newSecret();
  await db.insert(mcpAuthCodes).values({
    codeHash: hashSecret(code),
    userId: input.userId,
    clientId: input.client.clientId,
    redirectUri: input.redirectUri,
    codeChallenge: input.codeChallenge,
    scopes: input.scopes,
    resource: input.resource,
    expiresAt: new Date(now.getTime() + AUTH_CODE_SECONDS * 1000),
  });
  return code;
}

async function mintTokens(
  tx: Pick<Db, "insert">,
  grantId: string,
  now: Date,
): Promise<{ access: string; refresh: string }> {
  const access = newSecret();
  const refresh = newSecret();
  await tx.insert(mcpTokens).values([
    {
      tokenHash: hashSecret(access),
      grantId,
      kind: "access",
      expiresAt: new Date(now.getTime() + ACCESS_TOKEN_SECONDS * 1000),
      createdAt: now,
    },
    {
      tokenHash: hashSecret(refresh),
      grantId,
      kind: "refresh",
      expiresAt: new Date(now.getTime() + REFRESH_TOKEN_SECONDS * 1000),
      createdAt: now,
    },
  ]);
  return { access, refresh };
}

const tokenResponse = (access: string, refresh: string, scopes: string[]): TokenResponse => ({
  access_token: access,
  token_type: "Bearer",
  expires_in: ACCESS_TOKEN_SECONDS,
  refresh_token: refresh,
  scope: scopes.join(" "),
});

/**
 * Exchanges a code for tokens. The code is consumed in one statement before anything else is checked, so a code
 * is burned even when the PKCE check fails. A new approval replaces any earlier connection from the same user to
 * the same client.
 */
export async function exchangeAuthCode(
  db: Db,
  input: { code: string; clientId: string; redirectUri: string; codeVerifier: string; resource?: string },
  now = new Date(),
): Promise<TokenResponse> {
  const invalid = () => new OAuthFailure("invalid_grant", "The code is invalid, used or expired.");
  const [consumed] = await db
    .update(mcpAuthCodes)
    .set({ usedAt: now })
    .where(
      and(
        eq(mcpAuthCodes.codeHash, hashSecret(input.code)),
        isNull(mcpAuthCodes.usedAt),
        gt(mcpAuthCodes.expiresAt, now),
      ),
    )
    .returning();
  if (!consumed) throw invalid();
  if (consumed.clientId !== input.clientId || consumed.redirectUri !== input.redirectUri) throw invalid();
  if (!verifyPkce(input.codeVerifier, consumed.codeChallenge)) throw invalid();
  if (input.resource !== undefined && input.resource !== consumed.resource) {
    throw new OAuthFailure("invalid_target", "The resource does not match this server.");
  }

  return db.transaction(async (tx) => {
    await tx
      .update(mcpGrants)
      .set({ revokedAt: now })
      .where(
        and(
          eq(mcpGrants.userId, consumed.userId),
          eq(mcpGrants.clientId, consumed.clientId),
          isNull(mcpGrants.revokedAt),
        ),
      );
    const grantId = newSecret(16);
    await tx.insert(mcpGrants).values({
      id: grantId,
      userId: consumed.userId,
      clientId: consumed.clientId,
      scopes: consumed.scopes,
      createdAt: now,
    });
    const tokens = await mintTokens(tx, grantId, now);
    return tokenResponse(tokens.access, tokens.refresh, consumed.scopes);
  });
}

/**
 * Rotates a refresh token. Each refresh token works once. Presenting one that was already used means it leaked,
 * so the whole connection is revoked and the client has to ask the user again. The revocation is committed
 * before the error is raised, so it is not rolled back with the failed request.
 */
export async function refreshTokens(
  db: Db,
  input: { refreshToken: string; clientId: string },
  now = new Date(),
): Promise<TokenResponse> {
  const invalid = () => new OAuthFailure("invalid_grant", "The refresh token is invalid or expired.");
  type Outcome =
    { kind: "ok"; body: TokenResponse } | { kind: "reuse"; grantId: string } | { kind: "invalid" };
  const outcome: Outcome = await db.transaction(async (tx): Promise<Outcome> => {
    const [row] = await tx
      .select({ token: mcpTokens, grant: mcpGrants })
      .from(mcpTokens)
      .innerJoin(mcpGrants, eq(mcpGrants.id, mcpTokens.grantId))
      .where(and(eq(mcpTokens.tokenHash, hashSecret(input.refreshToken)), eq(mcpTokens.kind, "refresh")));
    if (!row || row.grant.clientId !== input.clientId || row.grant.revokedAt) return { kind: "invalid" };
    if (row.token.revokedAt || row.token.expiresAt <= now) return { kind: "invalid" };
    if (row.token.usedAt) return { kind: "reuse", grantId: row.grant.id };

    const [marked] = await tx
      .update(mcpTokens)
      .set({ usedAt: now })
      .where(and(eq(mcpTokens.tokenHash, row.token.tokenHash), isNull(mcpTokens.usedAt)))
      .returning({ hash: mcpTokens.tokenHash });
    if (!marked) return { kind: "reuse", grantId: row.grant.id };
    await tx.update(mcpGrants).set({ lastUsedAt: now }).where(eq(mcpGrants.id, row.grant.id));
    const tokens = await mintTokens(tx, row.grant.id, now);
    return { kind: "ok", body: tokenResponse(tokens.access, tokens.refresh, row.grant.scopes) };
  });
  if (outcome.kind === "ok") return outcome.body;
  if (outcome.kind === "reuse") await revokeGrantRows(db, outcome.grantId, now);
  throw invalid();
}

async function revokeGrantRows(tx: Pick<Db, "update">, grantId: string, now: Date): Promise<void> {
  await tx.update(mcpGrants).set({ revokedAt: now }).where(eq(mcpGrants.id, grantId));
  await tx.update(mcpTokens).set({ revokedAt: now }).where(eq(mcpTokens.grantId, grantId));
}

/**
 * Checks a bearer token. Throws invalid_token for anything unknown, expired, revoked, or belonging to a deleted
 * account. The raw token is hashed before the lookup and never stored.
 */
export async function verifyAccessToken(
  db: Db,
  token: string,
  resource: string,
  now = new Date(),
): Promise<Caller> {
  const invalid = () => new OAuthFailure("invalid_token", "The access token is invalid or expired.", 401);
  const [row] = await db
    .select({ token: mcpTokens, grant: mcpGrants, deletedAt: users.deletedAt })
    .from(mcpTokens)
    .innerJoin(mcpGrants, eq(mcpGrants.id, mcpTokens.grantId))
    .innerJoin(users, eq(users.id, mcpGrants.userId))
    .where(and(eq(mcpTokens.tokenHash, hashSecret(token)), eq(mcpTokens.kind, "access")));
  if (!row) throw invalid();
  if (row.token.revokedAt || row.grant.revokedAt || row.deletedAt) throw invalid();
  if (row.token.expiresAt <= now) throw invalid();
  if (!row.grant.lastUsedAt || now.getTime() - row.grant.lastUsedAt.getTime() > 5 * 60 * 1000) {
    await db.update(mcpGrants).set({ lastUsedAt: now }).where(eq(mcpGrants.id, row.grant.id));
  }
  return {
    userId: row.grant.userId,
    grantId: row.grant.id,
    clientId: row.grant.clientId,
    scopes: row.grant.scopes,
    expiresAt: Math.floor(row.token.expiresAt.getTime() / 1000),
    resource,
  };
}

/** Connected apps for the settings page. Only active grants are listed. */
export async function listConnectedApps(db: Db, userId: string): Promise<ConnectedApp[]> {
  const rows = await db
    .select({ grant: mcpGrants, client: mcpClients })
    .from(mcpGrants)
    .innerJoin(mcpClients, eq(mcpClients.clientId, mcpGrants.clientId))
    .where(and(eq(mcpGrants.userId, userId), isNull(mcpGrants.revokedAt)))
    .orderBy(desc(mcpGrants.createdAt));
  return rows.map((r) => ({
    grantId: r.grant.id,
    clientId: r.grant.clientId,
    clientName: r.client.clientName,
    scopes: r.grant.scopes,
    connectedAt: r.grant.createdAt,
    lastUsedAt: r.grant.lastUsedAt,
  }));
}

/** Revokes one connection. Only the owner can revoke it; anything else is a silent no-op. */
export async function revokeConnectedApp(
  db: Db,
  userId: string,
  grantId: string,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [grant] = await tx
      .select({ id: mcpGrants.id })
      .from(mcpGrants)
      .where(and(eq(mcpGrants.id, grantId), eq(mcpGrants.userId, userId), isNull(mcpGrants.revokedAt)));
    if (!grant) return false;
    await revokeGrantRows(tx, grant.id, now);
    return true;
  });
}
