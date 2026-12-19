import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isAllowedRedirectUri, OAuthFailure } from "./oauth.js";

/** A client's metadata document, after validation. */
export interface ClientMetadata {
  clientId: string;
  clientName: string;
  redirectUris: string[];
}

export const CIMD_MAX_BYTES = 16 * 1024;
export const CIMD_TIMEOUT_MS = 5_000;
export const CIMD_MAX_AGE_MS = 60 * 60 * 1000;

export type Fetcher = (url: string, init: { signal: AbortSignal; redirect: "manual" }) => Promise<Response>;
export type Resolver = (hostname: string) => Promise<string[]>;

/** True for addresses that must never be fetched on behalf of a client (loopback, private, link-local, metadata). */
export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (family === 6) {
    const v = ip.toLowerCase();
    return (
      v === "::" ||
      v === "::1" ||
      v.startsWith("fc") ||
      v.startsWith("fd") ||
      v.startsWith("fe8") ||
      v.startsWith("fe9") ||
      v.startsWith("fea") ||
      v.startsWith("feb") ||
      v.startsWith("::ffff:127.") ||
      v.startsWith("::ffff:10.") ||
      v.startsWith("::ffff:192.168.") ||
      v.startsWith("::ffff:169.254.")
    );
  }
  return true;
}

export const defaultResolver: Resolver = async (hostname) => {
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  return addresses.map((a) => a.address);
};

/**
 * Fetches and validates a Client ID Metadata Document. Refuses anything that is not https with a path, redirects,
 * private addresses, oversized bodies and slow responses. The document's client_id must equal the URL exactly.
 */
export async function fetchClientMetadata(
  clientIdUrl: string,
  deps: { fetch: Fetcher; resolve?: Resolver } = { fetch: (u, i) => fetch(u, i) },
): Promise<ClientMetadata> {
  const url = parseClientIdUrl(clientIdUrl);
  const resolve = deps.resolve ?? defaultResolver;
  const addresses = isIP(url.hostname) ? [url.hostname] : await resolve(url.hostname).catch(() => []);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new OAuthFailure(
      "invalid_client",
      "The client metadata host is not reachable from the public internet.",
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CIMD_TIMEOUT_MS);
  let body: string;
  try {
    const res = await deps.fetch(url.toString(), { signal: controller.signal, redirect: "manual" });
    if (res.status !== 200) {
      throw new OAuthFailure("invalid_client", `The client metadata document returned HTTP ${res.status}.`);
    }
    body = await readLimited(res, CIMD_MAX_BYTES);
  } catch (err) {
    if (err instanceof OAuthFailure) throw err;
    throw new OAuthFailure("invalid_client", "The client metadata document could not be fetched.");
  } finally {
    clearTimeout(timer);
  }
  return parseClientMetadata(clientIdUrl, body);
}

export function parseClientIdUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new OAuthFailure("invalid_client", "client_id is not a URL.");
  }
  const ok =
    url.protocol === "https:" &&
    url.pathname.length > 1 &&
    !url.hash &&
    !url.username &&
    !url.password &&
    url.port === "" &&
    value === url.toString();
  if (!ok)
    throw new OAuthFailure(
      "invalid_client",
      "A URL client_id must be https, have a path, and no port or fragment.",
    );
  return url;
}

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > maxBytes)
    throw new OAuthFailure("invalid_client", "The client metadata document is too large.");
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new OAuthFailure("invalid_client", "The client metadata document is too large.");
  }
  return text;
}

/** Validates the JSON of a metadata document against the URL it was fetched from. */
export function parseClientMetadata(clientIdUrl: string, body: string): ClientMetadata {
  let doc: unknown;
  try {
    doc = JSON.parse(body);
  } catch {
    throw new OAuthFailure("invalid_client", "The client metadata document is not JSON.");
  }
  if (typeof doc !== "object" || doc === null)
    throw new OAuthFailure("invalid_client", "Invalid metadata document.");
  const d = doc as Record<string, unknown>;
  if (d.client_id !== clientIdUrl) {
    throw new OAuthFailure("invalid_client", "client_id in the metadata document does not match its URL.");
  }
  if (typeof d.client_name !== "string" || d.client_name.trim() === "" || d.client_name.length > 120) {
    throw new OAuthFailure(
      "invalid_client",
      "The metadata document needs a client_name of up to 120 characters.",
    );
  }
  if (d.token_endpoint_auth_method !== undefined && d.token_endpoint_auth_method !== "none") {
    throw new OAuthFailure(
      "invalid_client",
      "Only public clients (token_endpoint_auth_method none) are supported.",
    );
  }
  const redirectUris = Array.isArray(d.redirect_uris) ? d.redirect_uris : [];
  if (
    redirectUris.length === 0 ||
    !redirectUris.every((u): u is string => typeof u === "string" && isAllowedRedirectUri(u))
  ) {
    throw new OAuthFailure("invalid_client", "redirect_uris must list https or loopback http URLs.");
  }
  return {
    clientId: clientIdUrl,
    clientName: d.client_name.trim(),
    redirectUris: [...new Set(redirectUris)],
  };
}
