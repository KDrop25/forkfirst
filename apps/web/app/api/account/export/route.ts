import { exportAccount } from "@forkfirst/skills";
import { appDb } from "@/lib/db";
import { currentUserId } from "@/lib/session";
import { skillKeys, skillKeysConfigured } from "@/lib/skills";

export const dynamic = "force-dynamic";

/** The account export as one JSON file. Raw GitHub responses and caches are not included. */
export async function GET(): Promise<Response> {
  const userId = await currentUserId();
  if (!userId) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!skillKeysConfigured()) return Response.json({ error: "Export is not set up." }, { status: 503 });
  const data = await exportAccount(appDb(), skillKeys(), userId);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="forkfirst-export.json"',
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
