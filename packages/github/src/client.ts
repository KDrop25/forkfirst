import { retry } from "@octokit/plugin-retry";
import { throttling } from "@octokit/plugin-throttling";
import { Octokit } from "octokit";

const ForkFirstOctokit = Octokit.plugin(throttling, retry);

export type GitHubClient = Octokit;

/**
 * Octokit with the throttling and retry plugins.
 * Rate-limit responses are never retried inside a request: the caller backs off
 * (see GitHubRateLimitError) so the whole poller pauses instead of one call hanging.
 */
export function createGitHubClient(token: string | undefined): GitHubClient {
  return new ForkFirstOctokit({
    auth: token || undefined,
    userAgent: "forkfirst-worker",
    throttle: {
      onRateLimit: () => false,
      onSecondaryRateLimit: () => false,
    },
    retry: {
      doNotRetry: [403, 429],
    },
  });
}
