import { describe, expect, it } from "vitest";
import {
  authorizationServerMetadata,
  isAllowedRedirectUri,
  mcpUrls,
  newSecret,
  OAuthFailure,
  parseScope,
  protectedResourceMetadata,
  verifyPkce,
} from "./oauth.js";

describe("scopes", () => {
  it("defaults to issues:read when none is asked for", () => {
    expect(parseScope(undefined)).toEqual(["issues:read"]);
    expect(parseScope("  ")).toEqual(["issues:read"]);
  });

  it("accepts the four published scopes and removes duplicates", () => {
    expect(parseScope("issues:read profile:read profile:write alerts:write issues:read")).toEqual([
      "issues:read",
      "profile:read",
      "profile:write",
      "alerts:write",
    ]);
  });

  it("rejects an unknown scope with invalid_scope", () => {
    expect(() => parseScope("issues:read admin:all")).toThrow(OAuthFailure);
    try {
      parseScope("admin:all");
    } catch (err) {
      expect((err as OAuthFailure).code).toBe("invalid_scope");
    }
  });
});

describe("PKCE", () => {
  // RFC 7636, appendix B.
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

  it("accepts the RFC 7636 example pair", () => {
    expect(verifyPkce(verifier, challenge)).toBe(true);
  });

  it("rejects a wrong verifier, a short verifier and a bad character", () => {
    expect(verifyPkce(`${verifier}x`, challenge)).toBe(false);
    expect(verifyPkce("short", challenge)).toBe(false);
    expect(verifyPkce(`${verifier.slice(0, -1)}+`, challenge)).toBe(false);
  });
});

describe("redirect URIs", () => {
  it.each([
    ["https://claude.ai/api/mcp/auth_callback", true],
    ["http://localhost:6274/oauth/callback", true],
    ["http://127.0.0.1:8080/cb", true],
    ["http://example.com/cb", false],
    ["https://example.com/cb#frag", false],
    ["https://user:pw@example.com/cb", false],
    ["javascript:alert(1)", false],
    ["not a url", false],
  ])("%s -> %s", (uri, allowed) => {
    expect(isAllowedRedirectUri(uri)).toBe(allowed);
  });
});

describe("metadata documents", () => {
  const urls = mcpUrls("https://forkfirst.example/");

  it("names the MCP endpoint as the resource and the site as the authorization server", () => {
    expect(urls).toEqual({ issuer: "https://forkfirst.example", resource: "https://forkfirst.example/mcp" });
    const prm = protectedResourceMetadata(urls);
    expect(prm.resource).toBe("https://forkfirst.example/mcp");
    expect(prm.authorization_servers).toEqual(["https://forkfirst.example"]);
    expect(prm.scopes_supported).toEqual(["issues:read", "profile:read", "profile:write", "alerts:write"]);
  });

  it("advertises PKCE S256, Client ID Metadata Documents and dynamic registration", () => {
    const as = authorizationServerMetadata(urls);
    expect(as.code_challenge_methods_supported).toEqual(["S256"]);
    expect(as.client_id_metadata_document_supported).toBe(true);
    expect(as.registration_endpoint).toBe("https://forkfirst.example/oauth/register");
    expect(as.token_endpoint_auth_methods_supported).toEqual(["none"]);
  });
});

describe("secrets", () => {
  it("are random and url-safe", () => {
    const a = newSecret();
    const b = newSecret();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
