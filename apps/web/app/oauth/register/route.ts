import { preflight, registerEndpoint } from "@forkfirst/mcp";
import { oauthDeps, registrationLimiter } from "@/lib/mcp";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return preflight();
}

/** Dynamic Client Registration. Limited per client address, because each call stores a row. */
export async function POST(request: Request) {
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const hit = await registrationLimiter().hit(address);
  if (!hit.allowed) {
    return Response.json(
      { error: "too_many_requests", error_description: "Too many registrations. Try again later." },
      { status: 429, headers: { "Retry-After": String(hit.retryAfterSeconds) } },
    );
  }
  return registerEndpoint(request, oauthDeps());
}
