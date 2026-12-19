import { preflight, tokenEndpoint } from "@forkfirst/mcp";
import { oauthDeps } from "@/lib/mcp";

export const dynamic = "force-dynamic";

export function OPTIONS() {
  return preflight();
}

export function POST(request: Request) {
  return tokenEndpoint(request, oauthDeps());
}
