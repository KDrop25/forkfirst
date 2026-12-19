import { handleMcpRequest } from "@forkfirst/mcp";
import { mcpAvailable, mcpHttpDeps } from "@/lib/mcp";

export const dynamic = "force-dynamic";

/** The remote MCP endpoint (Streamable HTTP). Every request needs a bearer token from /oauth/token. */
async function handle(request: Request): Promise<Response> {
  if (!mcpAvailable()) {
    return Response.json(
      { error: "unavailable", message: "The MCP server is not set up on this site." },
      { status: 503 },
    );
  }
  return handleMcpRequest(request, mcpHttpDeps());
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
