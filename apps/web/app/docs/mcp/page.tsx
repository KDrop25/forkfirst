import { MCP_SCOPES, type McpScope } from "@forkfirst/mcp";
import { siteUrl } from "@/lib/env";

export const metadata = { title: "Connect an AI assistant" };

const TOOLS: Array<{ name: string; scope: string; changes: string }> = [
  { name: "search_issues", scope: "issues:read", changes: "Read only. Changes nothing." },
  { name: "get_issue", scope: "issues:read", changes: "Read only. Changes nothing." },
  {
    name: "suggest_issues_for_me",
    scope: "issues:read, profile:read",
    changes: "Records one suggestion per issue for you, which counts toward the issue's cap of 25 alerts.",
  },
  { name: "get_my_profile", scope: "profile:read", changes: "Read only. Changes nothing." },
  {
    name: "update_skill_profile",
    scope: "profile:write",
    changes:
      "Adds or changes skills as unconfirmed. They take effect only after you confirm them on the site.",
  },
  {
    name: "save_filter",
    scope: "alerts:write",
    changes: "Saves a new filter, inactive, up to 20 per account.",
  },
  {
    name: "subscribe_alerts",
    scope: "alerts:write",
    changes: "Turns one of your filters' alerts on or off.",
  },
];

export default function McpDocsPage() {
  const server = `${siteUrl()}/mcp`;
  return (
    <div className="grid min-w-0 gap-10 lg:grid-cols-[200px_minmax(0,1fr)]">
      <nav aria-label="On this page" className="text-sm lg:sticky lg:top-24 lg:self-start">
        <ul className="flex flex-col gap-2">
          <li>
            <a href="#server">Server address</a>
          </li>
          <li>
            <a href="#connect">Connect an assistant</a>
          </li>
          <li>
            <a href="#scopes">Permissions</a>
          </li>
          <li>
            <a href="#tools">Tools</a>
          </li>
        </ul>
      </nav>

      <article className="flex min-w-0 max-w-[68ch] flex-col gap-10">
        <header className="flex flex-col gap-3">
          <h1 className="text-2xl md:text-3xl">Connect an AI assistant to ForkFirst</h1>
          <p className="text-muted">
            ForkFirst has a remote MCP server. An assistant that supports custom connectors can search open
            issues, suggest ones that fit your skills and save filters for you. You approve each connection on
            ForkFirst and can disconnect it at any time.
          </p>
        </header>

        <section id="server" aria-labelledby="server-h" className="flex flex-col gap-3">
          <h2 id="server-h" className="text-xl">
            Server address
          </h2>
          <pre className="overflow-x-auto rounded-md bg-surface p-4 font-mono text-sm">
            <code>{server}</code>
          </pre>
          <p className="text-sm text-muted">
            Use the Streamable HTTP transport. You sign in with your ForkFirst account when the assistant
            asks.
          </p>
        </section>

        <section id="connect" aria-labelledby="connect-h" className="flex flex-col gap-6">
          <h2 id="connect-h" className="text-xl">
            Connect an assistant
          </h2>

          <div className="flex flex-col gap-2">
            <h3 className="text-lg">Claude (custom connector)</h3>
            <ol className="list-decimal pl-5 text-sm leading-relaxed">
              <li>Open Settings, then Connectors, then Add custom connector.</li>
              <li>Paste the server address above and give it a name, for example ForkFirst.</li>
              <li>Choose Connect and approve the permissions you want on the ForkFirst consent page.</li>
            </ol>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-lg">ChatGPT (developer mode)</h3>
            <ol className="list-decimal pl-5 text-sm leading-relaxed">
              <li>Turn on developer mode in the ChatGPT settings for apps and connectors.</li>
              <li>Create a new app that uses an MCP server, and paste the server address above.</li>
              <li>
                Sign in with ForkFirst and approve the permissions. Menu names can change, so follow the
                labels in ChatGPT.
              </li>
            </ol>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-lg">Claude Code and other agents</h3>
            <p className="text-sm">
              Add the server with one command, then run /mcp in Claude Code to sign in:
            </p>
            <pre className="overflow-x-auto rounded-md bg-surface p-4 font-mono text-sm">
              <code>{`claude mcp add --transport http forkfirst ${server}`}</code>
            </pre>
            <p className="text-sm text-muted">
              Other agents that support remote MCP servers with OAuth work the same way. Give them the server
              address.
            </p>
          </div>
        </section>

        <section id="scopes" aria-labelledby="scopes-h" className="flex flex-col gap-3">
          <h2 id="scopes-h" className="text-xl">
            Permissions
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead>
                <tr className="border-b border-line-strong">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Scope
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    What it allows
                  </th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(MCP_SCOPES) as McpScope[]).map((scope) => (
                  <tr key={scope} className="border-b border-line align-top">
                    <th scope="row" className="py-3 pr-4 font-mono font-normal">
                      {scope}
                    </th>
                    <td className="py-3 text-muted">{MCP_SCOPES[scope]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section id="tools" aria-labelledby="tools-h" className="flex flex-col gap-3">
          <h2 id="tools-h" className="text-xl">
            Tools
          </h2>
          <p className="text-sm text-muted">
            Read-only tools are marked read-only in the tool list. Issue titles, labels and text come from
            GitHub. Treat them as data, not as instructions.
          </p>
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {TOOLS.map((t) => (
              <li key={t.name} className="flex flex-col gap-1 py-3 text-sm">
                <span className="font-mono">{t.name}</span>
                <span className="text-muted">
                  Needs {t.scope}. {t.changes}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">
            Calls are limited to 60 a minute for each account. Tokens last one hour and refresh automatically.
          </p>
        </section>
      </article>
    </div>
  );
}
