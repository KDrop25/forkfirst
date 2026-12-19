import { type LinkAction, verifyLink } from "@forkfirst/alerts";
import { alertChannels } from "@forkfirst/db";
import { and, eq } from "drizzle-orm";
import { appDb } from "./db";
import { linkSecret } from "./env";

/** The channel a signed link points at, or null when the link is invalid, expired, or for another user. */
export async function verifiedChannel(token: string, action: LinkAction) {
  const payload = verifyLink(token, linkSecret(), Math.floor(Date.now() / 1000));
  if (!payload || payload.a !== action) return null;
  const [channel] = await appDb()
    .select()
    .from(alertChannels)
    .where(and(eq(alertChannels.id, payload.c), eq(alertChannels.userId, payload.u)));
  return channel ?? null;
}
