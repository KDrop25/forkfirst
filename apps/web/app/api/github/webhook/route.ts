import { handleWebhook, MAX_WEBHOOK_BYTES } from "@forkfirst/github-app";
import { appEventQueue } from "@/lib/queue";

export const dynamic = "force-dynamic";

/**
 * GitHub App webhook. Verifies the signature, then queues the event for the worker and answers at once.
 * The app only receives events. Nothing here calls GitHub.
 */
export async function POST(req: Request): Promise<Response> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_WEBHOOK_BYTES) return new Response("payload too large", { status: 413 });

  const body = new Uint8Array(await req.arrayBuffer());
  const out = await handleWebhook(body, req.headers, {
    secret: process.env.GITHUB_APP_WEBHOOK_SECRET || undefined,
    enqueue: (jobId, event) => appEventQueue().add(event.kind, event, { jobId }),
  });
  return new Response(out.message, { status: out.status });
}
