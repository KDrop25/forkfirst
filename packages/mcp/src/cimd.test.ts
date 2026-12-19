import { describe, expect, it } from "vitest";
import {
  type Fetcher,
  fetchClientMetadata,
  isPrivateAddress,
  parseClientIdUrl,
  parseClientMetadata,
} from "./cimd.js";
import { OAuthFailure } from "./oauth.js";

const ID = "https://app.example.org/oauth/client.json";
const doc = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    client_id: ID,
    client_name: "Example App",
    redirect_uris: ["https://app.example.org/callback"],
    token_endpoint_auth_method: "none",
    ...over,
  });

const failCode = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (err) {
    return err instanceof OAuthFailure ? err.code : `other:${String(err)}`;
  }
  return "no error";
};

describe("client_id URLs", () => {
  it("needs https, a path, and no port, fragment or credentials", () => {
    expect(parseClientIdUrl(ID).hostname).toBe("app.example.org");
    expect(() => parseClientIdUrl("http://app.example.org/c.json")).toThrow(OAuthFailure);
    expect(() => parseClientIdUrl("https://app.example.org")).toThrow(OAuthFailure);
    expect(() => parseClientIdUrl("https://app.example.org:8443/c.json")).toThrow(OAuthFailure);
    expect(() => parseClientIdUrl("https://app.example.org/c.json#x")).toThrow(OAuthFailure);
  });
});

describe("private addresses", () => {
  it.each([
    ["127.0.0.1", true],
    ["10.1.2.3", true],
    ["172.20.0.5", true],
    ["192.168.1.1", true],
    ["169.254.169.254", true],
    ["100.64.0.1", true],
    ["::1", true],
    ["fd00::1", true],
    ["fe80::1", true],
    ["8.8.8.8", false],
    ["2606:4700:4700::1111", false],
  ])("%s private=%s", (ip, expected) => {
    expect(isPrivateAddress(ip)).toBe(expected);
  });
});

describe("metadata document", () => {
  it("accepts a valid document whose client_id matches the URL", () => {
    const meta = parseClientMetadata(ID, doc());
    expect(meta).toEqual({
      clientId: ID,
      clientName: "Example App",
      redirectUris: ["https://app.example.org/callback"],
    });
  });

  it("rejects a client_id that does not match its URL", () => {
    expect(() => parseClientMetadata(ID, doc({ client_id: "https://other.example/c.json" }))).toThrow(
      OAuthFailure,
    );
  });

  it("rejects a confidential client, an empty redirect list and a bad redirect", () => {
    expect(() => parseClientMetadata(ID, doc({ token_endpoint_auth_method: "client_secret_basic" }))).toThrow(
      OAuthFailure,
    );
    expect(() => parseClientMetadata(ID, doc({ redirect_uris: [] }))).toThrow(OAuthFailure);
    expect(() => parseClientMetadata(ID, doc({ redirect_uris: ["http://evil.example/cb"] }))).toThrow(
      OAuthFailure,
    );
  });

  it("rejects non-JSON and a missing name", () => {
    expect(() => parseClientMetadata(ID, "<html>")).toThrow(OAuthFailure);
    expect(() => parseClientMetadata(ID, doc({ client_name: "" }))).toThrow(OAuthFailure);
  });
});

describe("fetching", () => {
  const publicResolve = async () => ["93.184.216.34"];
  const fetcherReturning =
    (res: Response): Fetcher =>
    async () =>
      res;

  it("refuses a host that resolves to a private address without fetching it", async () => {
    let called = false;
    const fetch: Fetcher = async () => {
      called = true;
      return new Response(doc());
    };
    const code = await failCode(fetchClientMetadata(ID, { fetch, resolve: async () => ["10.0.0.5"] }));
    expect(code).toBe("invalid_client");
    expect(called).toBe(false);
  });

  it("refuses redirects and non-200 responses", async () => {
    const code = await failCode(
      fetchClientMetadata(ID, {
        fetch: fetcherReturning(new Response(null, { status: 302 })),
        resolve: publicResolve,
      }),
    );
    expect(code).toBe("invalid_client");
  });

  it("refuses an oversized document", async () => {
    const big = doc({ client_name: "x".repeat(20_000) });
    const code = await failCode(
      fetchClientMetadata(ID, { fetch: fetcherReturning(new Response(big)), resolve: publicResolve }),
    );
    expect(code).toBe("invalid_client");
  });

  it("returns the validated metadata for a good document", async () => {
    const meta = await fetchClientMetadata(ID, {
      fetch: fetcherReturning(new Response(doc())),
      resolve: publicResolve,
    });
    expect(meta.clientName).toBe("Example App");
  });
});
