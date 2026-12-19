import { verifyLink } from "@forkfirst/alerts";
import { alertChannels } from "@forkfirst/db";
import { and, eq } from "drizzle-orm";
import { appDb } from "@/lib/db";
import { linkSecret } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * RFC 8058 one-click endpoint named in the List-Unsubscribe header. Mail clients POST here with no
 * session, so the signed token is the only check. A GET opens the confirmation page instead.
 */
export async function POST(req: Request): Promise<Response> {
  const token = new URL(req.url).searchParams.get("t") ?? "";
  const payload = verifyLink(token, linkSecret(), Math.floor(Date.now() / 1000));
  if (payload?.a !== "unsub") return new Response("invalid or expired link", { status: 400 });
  await appDb()
    .delete(alertChannels)
    .where(and(eq(alertChannels.id, payload.c), eq(alertChannels.userId, payload.u)));
  return new Response("unsubscribed", { status: 200 });
}

export function GET(req: Request): Response {
  const token = new URL(req.url).searchParams.get("t") ?? "";
  return Response.redirect(new URL(`/alerts/unsubscribe?t=${encodeURIComponent(token)}`, req.url), 303);
}
