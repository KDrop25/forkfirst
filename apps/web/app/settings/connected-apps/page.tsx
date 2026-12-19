import { listConnectedApps, MCP_SCOPES, type McpScope } from "@forkfirst/mcp";
import Link from "next/link";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { appDb } from "@/lib/db";
import { requireUserId } from "@/lib/session";
import { revokeAppAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connected apps" };

const dateFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

export default async function ConnectedAppsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const userId = await requireUserId("/settings/connected-apps");
  const { status } = await searchParams;
  const apps = await listConnectedApps(appDb(), userId);

  return (
    <div className="flex max-w-[68ch] flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl md:text-3xl">Connected apps</h1>
        <p className="text-sm text-muted">
          AI assistants and other apps you allowed to use ForkFirst. Disconnecting an app ends its access
          straight away. You can connect it again later.
        </p>
      </header>

      {status === "revoked" ? <Notice tone="success">The app is disconnected.</Notice> : null}
      {status === "not_found" ? <Notice tone="error">That connection was already removed.</Notice> : null}

      {apps.length === 0 ? (
        <div className="flex flex-col gap-2 border-y border-line py-6">
          <p>No apps connected.</p>
          <p className="text-sm text-muted">
            See <Link href="/docs/mcp">how to connect an AI assistant</Link>.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {apps.map((app) => (
            <li key={app.grantId} className="flex flex-col gap-4 py-5">
              <div className="flex flex-col gap-1">
                <h2 className="text-lg">{app.clientName}</h2>
                <p className="break-all font-mono text-xs text-muted">{app.clientId}</p>
              </div>
              <ul className="flex flex-wrap gap-2" aria-label="Permissions">
                {app.scopes.map((scope) => (
                  <li
                    key={scope}
                    title={MCP_SCOPES[scope as McpScope]}
                    className="rounded-sm border border-line-strong px-2 py-0.5 font-mono text-xs"
                  >
                    {scope}
                    <span className="sr-only">: {MCP_SCOPES[scope as McpScope]}</span>
                  </li>
                ))}
              </ul>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm text-muted">
                <dt>Connected</dt>
                <dd>
                  <time dateTime={app.connectedAt.toISOString()} title={dateFmt.format(app.connectedAt)}>
                    {dateFmt.format(app.connectedAt)}
                  </time>
                </dd>
                <dt>Last used</dt>
                <dd>
                  {app.lastUsedAt ? (
                    <time dateTime={app.lastUsedAt.toISOString()}>{dateFmt.format(app.lastUsedAt)}</time>
                  ) : (
                    "Not used yet"
                  )}
                </dd>
              </dl>
              <details className="group">
                <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-danger md:min-h-9">
                  Disconnect {app.clientName}
                </summary>
                <form
                  action={revokeAppAction}
                  className="mt-3 flex flex-col gap-3 border-l-2 border-danger pl-4 sm:max-w-[420px]"
                >
                  <input type="hidden" name="grantId" value={app.grantId} />
                  <p className="text-sm">
                    {app.clientName} will lose access at once. Its tokens stop working, and it cannot refresh
                    them.
                  </p>
                  <div>
                    <Button variant="danger">Disconnect {app.clientName}</Button>
                  </div>
                </form>
              </details>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
