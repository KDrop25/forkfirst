import { checkAuthorizeRequest, issueAuthCode, redirectWithCode } from "@forkfirst/mcp";
import { appDb } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { mcpUrlsFromEnv, oauthDeps } from "@/lib/mcp";
import { currentUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

const FIELDS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "scope",
  "state",
  "code_challenge",
  "code_challenge_method",
  "resource",
] as const;

/**
 * The Allow or Cancel button. It checks the same request again instead of trusting the hidden fields, and it
 * only accepts a POST from this site, which blocks cross-site form submissions.
 */
export async function POST(request: Request): Promise<Response> {
  if (request.headers.get("origin") !== new URL(siteUrl()).origin) {
    return new Response("Forbidden", { status: 403 });
  }
  const userId = await currentUserId();
  if (!userId) {
    return Response.redirect(new URL("/sign-in", siteUrl()), 303);
  }
  const form = await request.formData();
  const field = (name: (typeof FIELDS)[number]) => {
    const v = form.get(name);
    return typeof v === "string" && v !== "" ? v : undefined;
  };
  const input = Object.fromEntries(FIELDS.map((f) => [f, field(f)]));
  const check = await checkAuthorizeRequest(input, oauthDeps());
  const issuer = mcpUrlsFromEnv().issuer;

  if (!check.ok) {
    if (check.kind === "redirect") {
      return Response.redirect(
        redirectWithCode(
          check.redirectUri,
          { error: check.error, error_description: check.description, state: check.state },
          issuer,
        ),
        303,
      );
    }
    return new Response(check.message, { status: 400 });
  }
  if (form.get("decision") !== "approve") {
    return Response.redirect(
      redirectWithCode(
        check.redirectUri,
        { error: "access_denied", error_description: "The user cancelled.", state: check.state },
        issuer,
      ),
      303,
    );
  }
  const code = await issueAuthCode(appDb(), {
    userId,
    client: check.client,
    redirectUri: check.redirectUri,
    codeChallenge: check.codeChallenge,
    scopes: check.scopes,
    resource: check.resource,
  });
  return Response.redirect(redirectWithCode(check.redirectUri, { code, state: check.state }, issuer), 303);
}
