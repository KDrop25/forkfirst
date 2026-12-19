import { checkAuthorizeRequest, MCP_SCOPES, redirectWithCode } from "@forkfirst/mcp";
import { redirect } from "next/navigation";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { mcpUrlsFromEnv, oauthDeps } from "@/lib/mcp";
import { requireUserId } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connect an app", robots: { index: false, follow: false } };

const PARAM_NAMES = [
  "response_type",
  "client_id",
  "redirect_uri",
  "scope",
  "state",
  "code_challenge",
  "code_challenge_method",
  "resource",
] as const;

type Raw = Record<string, string | string[] | undefined>;

function pick(raw: Raw): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of PARAM_NAMES) {
    const v = raw[name];
    if (typeof v === "string") out[name] = v;
  }
  return out;
}

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Raw> }) {
  const params = pick(await searchParams);
  const query = new URLSearchParams(params).toString();
  await requireUserId(`/oauth/authorize?${query}`);

  const urls = mcpUrlsFromEnv();
  const check = await checkAuthorizeRequest(
    {
      response_type: params.response_type,
      client_id: params.client_id,
      redirect_uri: params.redirect_uri,
      scope: params.scope,
      state: params.state,
      code_challenge: params.code_challenge,
      code_challenge_method: params.code_challenge_method,
      resource: params.resource,
    },
    oauthDeps(),
  );

  if (!check.ok && check.kind === "redirect") {
    redirect(
      redirectWithCode(
        check.redirectUri,
        { error: check.error, error_description: check.description, state: check.state },
        urls.issuer,
      ),
    );
  }
  if (!check.ok) {
    return (
      <div className="mx-auto flex max-w-[460px] flex-col gap-6 py-6">
        <h1 className="text-2xl">This connection cannot continue</h1>
        <Notice tone="error">{check.message}</Notice>
        <p className="text-sm text-muted">
          Nothing was connected. Go back to the app and try again, or see{" "}
          <a href="/docs/mcp">how to connect</a>.
        </p>
      </div>
    );
  }

  const host = new URL(check.redirectUri).host;
  return (
    <div className="mx-auto flex max-w-[460px] flex-col gap-6 py-6">
      <header className="flex flex-col gap-2">
        <p className="text-sm text-muted">Connect an app</p>
        <h1 className="text-2xl">Allow {check.client.clientName} to use ForkFirst?</h1>
        <p className="text-sm text-muted">
          It will be sent to <span className="font-mono text-ink">{host}</span> after you allow it.
        </p>
      </header>

      <section aria-labelledby="scopes" className="flex flex-col gap-3">
        <h2 id="scopes" className="text-lg">
          It will be able to
        </h2>
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {check.scopes.map((scope) => (
            <li key={scope} className="flex flex-col gap-1 py-3">
              <span className="font-mono text-sm text-ink">{scope}</span>
              <span className="text-sm text-muted">{MCP_SCOPES[scope]}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted">
          Issue text comes from GitHub and is treated as data. You can disconnect this app at any time on the
          connected apps page.
        </p>
      </section>

      <form method="post" action="/oauth/authorize/decision" className="flex flex-col gap-3 sm:flex-row">
        {PARAM_NAMES.map((name) =>
          params[name] !== undefined ? (
            <input key={name} type="hidden" name={name} value={params[name]} />
          ) : null,
        )}
        <Button name="decision" value="approve">
          Allow
        </Button>
        <Button name="decision" value="deny" variant="secondary">
          Cancel
        </Button>
      </form>
    </div>
  );
}
