export const dynamic = "force-dynamic";

/**
 * Liveness probe for the container healthcheck and the load balancer. Says nothing about the database or any
 * secret: it only proves the Next.js server answers.
 */
export function GET() {
  return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
