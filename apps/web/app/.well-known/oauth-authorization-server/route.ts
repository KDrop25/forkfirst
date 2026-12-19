import { authorizationServerMetadata } from "@forkfirst/mcp";
import { mcpUrlsFromEnv } from "@/lib/mcp";
import { wellKnownJson } from "@/lib/wellknown";

export const dynamic = "force-dynamic";

/** RFC 8414 metadata for the authorization server (this site). */
export function GET() {
  return wellKnownJson(authorizationServerMetadata(mcpUrlsFromEnv()));
}
