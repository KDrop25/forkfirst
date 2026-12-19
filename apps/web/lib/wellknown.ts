import { OAUTH_HEADERS } from "@forkfirst/mcp";

/** Discovery documents are public and cacheable for a short time. Clients may fetch them from a browser. */
export function wellKnownJson(body: Record<string, unknown>): Response {
  return Response.json(body, {
    headers: {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": OAUTH_HEADERS["Access-Control-Allow-Origin"],
    },
  });
}
