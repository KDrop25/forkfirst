import { criteriaFromParams } from "@/lib/criteria";
import { appDb } from "@/lib/db";
import { queryFeed } from "@/lib/feed";

export const dynamic = "force-dynamic";

/**
 * Live result count for staged filter changes (mobile sheet). Takes the same query string as the feed.
 * Returns only a number, so nothing about other users or the rows leaves the server.
 */
export async function GET(request: Request) {
  // Repeated keys (kind, diff) become arrays, single keys become strings: the same shape the feed page receives.
  const raw = new Map<string, string[]>();
  for (const [key, value] of new URL(request.url).searchParams) {
    raw.set(key, [...(raw.get(key) ?? []), value]);
  }
  const params = Object.fromEntries([...raw].map(([k, v]) => [k, v.length === 1 ? (v[0] as string) : v]));
  const { criteria, sort } = criteriaFromParams(params);
  const page = await queryFeed(appDb(), criteria, sort);
  return Response.json({ total: page.total }, { headers: { "Cache-Control": "no-store" } });
}
