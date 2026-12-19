import { protectedResourceMetadata } from "@forkfirst/mcp";
import { mcpUrlsFromEnv } from "@/lib/mcp";
import { wellKnownJson } from "@/lib/wellknown";

export const dynamic = "force-dynamic";

export function GET() {
  return wellKnownJson(protectedResourceMetadata(mcpUrlsFromEnv()));
}
