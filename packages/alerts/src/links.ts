import type { AlertLinks } from "./messages.js";
import { type LinkAction, signLink } from "./tokens.js";

const LINK_LIFETIME_SECONDS = 90 * 24 * 3600;

/** Unsubscribe and pause links for one channel. Each carries a signed token, so no lookup is needed to act on it. */
export function buildLinks(opts: {
  siteUrl: string;
  secret: string;
  userId: string;
  channelId: number;
  nowSeconds: number;
}): AlertLinks {
  const base = opts.siteUrl.replace(/\/+$/, "");
  const token = (a: LinkAction) =>
    signLink(
      { a, u: opts.userId, c: opts.channelId, e: opts.nowSeconds + LINK_LIFETIME_SECONDS },
      opts.secret,
    );
  const unsub = token("unsub");
  return {
    unsubscribePage: `${base}/alerts/unsubscribe?t=${unsub}`,
    unsubscribeApi: `${base}/api/alerts/unsubscribe?t=${unsub}`,
    pausePage: `${base}/alerts/pause?t=${token("pause")}`,
  };
}
