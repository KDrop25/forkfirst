import type { GitHubClient } from "./client.js";

/** Repos per GraphQL request. Each repo costs about 270 nodes at most, far under the 500,000 node limit. */
export const QUALITY_BATCH_SIZE = 10;
/** Recent issues and merged pull requests read per repo. */
export const QUALITY_ISSUES_PER_REPO = 20;
export const QUALITY_COMMENTS_PER_ISSUE = 10;
export const QUALITY_PULLS_PER_REPO = 50;

export interface QualityComment {
  createdAt: string;
  authorAssociation: string;
}

export interface QualityIssue {
  createdAt: string;
  comments: QualityComment[];
}

export interface QualityPull {
  mergedAt: string | null;
  authorAssociation: string;
}

/** What GitHub returned for one repo. Lists are the most recent pages only. */
export interface QualityRepoRaw {
  latestReleaseAt: string | null;
  issues: QualityIssue[];
  mergedPulls: QualityPull[];
}

interface QualityResponse {
  rateLimit?: { remaining: number; resetAt: string; cost: number };
  [alias: string]: unknown;
}

interface RepoNode {
  latestRelease: { publishedAt: string | null } | null;
  issues: { nodes: Array<{ createdAt: string; comments: { nodes: QualityComment[] } }> };
  pullRequests: { nodes: QualityPull[] };
}

/**
 * Builds one GraphQL query that reads several repos at once, one alias per repo (r0, r1, ...).
 * Owner and name go in as variables, so repo names never get spliced into the query text.
 */
export function buildQualityQuery(fullNames: readonly string[]): {
  query: string;
  variables: Record<string, string>;
} {
  const variables: Record<string, string> = {};
  const declarations: string[] = [];
  const selections: string[] = [];
  fullNames.forEach((fullName, i) => {
    const [owner, name] = fullName.split("/");
    variables[`o${i}`] = owner ?? "";
    variables[`n${i}`] = name ?? "";
    declarations.push(`$o${i}: String!, $n${i}: String!`);
    selections.push(`
  r${i}: repository(owner: $o${i}, name: $n${i}) {
    latestRelease { publishedAt }
    issues(first: ${QUALITY_ISSUES_PER_REPO}, orderBy: { field: CREATED_AT, direction: DESC }, states: [OPEN, CLOSED]) {
      nodes { createdAt comments(first: ${QUALITY_COMMENTS_PER_ISSUE}) { nodes { createdAt authorAssociation } } }
    }
    pullRequests(first: ${QUALITY_PULLS_PER_REPO}, states: MERGED, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes { mergedAt authorAssociation }
    }
  }`);
  });
  const header = declarations.length ? `(${declarations.join(", ")})` : "";
  const query = `query ForkFirstQuality${header} {
  rateLimit { remaining resetAt cost }${selections.join("")}
}`;
  return { query, variables };
}

/**
 * Reads quality inputs for a list of repos, in batches of QUALITY_BATCH_SIZE. A repo GitHub cannot
 * return maps to null. Partial GraphQL errors (for example one missing repo) keep the data that did arrive.
 */
export async function fetchQualitySnapshots(
  github: GitHubClient,
  fullNames: readonly string[],
): Promise<{ byName: Map<string, QualityRepoRaw | null>; remaining: number }> {
  const byName = new Map<string, QualityRepoRaw | null>();
  let remaining = Number.POSITIVE_INFINITY;

  for (let start = 0; start < fullNames.length; start += QUALITY_BATCH_SIZE) {
    const batch = fullNames.slice(start, start + QUALITY_BATCH_SIZE);
    const { query, variables } = buildQualityQuery(batch);
    let data: QualityResponse;
    try {
      data = await github.graphql<QualityResponse>(query, variables);
    } catch (err) {
      // Octokit throws GraphqlResponseError when any alias fails, but still hands back the partial data.
      const partial = (err as { data?: QualityResponse }).data;
      if (!partial) throw err;
      data = partial;
    }
    if (data.rateLimit) remaining = data.rateLimit.remaining;

    batch.forEach((fullName, i) => {
      const node = data[`r${i}`] as RepoNode | null | undefined;
      byName.set(fullName, node ? toRaw(node) : null);
    });
    if (remaining <= 1) break;
  }
  return { byName, remaining };
}

function toRaw(node: RepoNode): QualityRepoRaw {
  return {
    latestReleaseAt: node.latestRelease?.publishedAt ?? null,
    issues: node.issues.nodes.map((i) => ({ createdAt: i.createdAt, comments: i.comments.nodes })),
    mergedPulls: node.pullRequests.nodes,
  };
}
