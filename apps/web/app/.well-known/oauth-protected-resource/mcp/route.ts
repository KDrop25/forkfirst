import { protectedResourceMetadata } from "@forkfirst/mcp";
import { mcpUrlsFromEnv } from "@/lib/mcp";
import { wellKnownJson } from "@/lib/wellknown";

export const dynamic = "force-dynamic";

/** RFC 9728 metadata for the /mcp resource. The challenge on a 401 points here. */
export function GET() {
  return wellKnownJson(protectedResourceMetadata(mcpUrlsFromEnv()));
}
