import type { GitHubClient } from "./client.js";

export const RECHECK_BATCH_SIZE = 100;

export interface IssueLiveState {
  nodeId: string;
  state: string;
  locked: boolean;
  assigneeCount: number;
  openLinkedPrCount: number;
}

const RECHECK_QUERY = `
query ForkFirstRecheck($ids: [ID!]!) {
  rateLimit { remaining resetAt cost }
  nodes(ids: $ids) {
    __typename
    ... on Issue {
      id
      state
      locked
      assignees(first: 1) { totalCount }
      closedByPullRequestsReferences(first: 5, includeClosedPrs: false) { totalCount }
    }
  }
}`;

interface RecheckResponse {
  rateLimit: { remaining: number; resetAt: string; cost: number };
  nodes: Array<
    | null
    | {
        __typename: string;
        id?: string;
        state?: string;
        locked?: boolean;
        assignees?: { totalCount: number };
        closedByPullRequestsReferences?: { totalCount: number };
      }
  >;
}

/** Splits node ids into GraphQL-sized batches. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Fetches the live state of issues by GraphQL node id, 100 per query.
 * Returns the parsed rows and the remaining GraphQL quota so the caller can pause.
 */
export async function fetchLiveIssueStates(
  github: GitHubClient,
  nodeIds: string[],
): Promise<{ states: IssueLiveState[]; remaining: number; resetAt: string | null }> {
  const states: IssueLiveState[] = [];
  let remaining = Number.POSITIVE_INFINITY;
  let resetAt: string | null = null;

  for (const ids of chunk(nodeIds, RECHECK_BATCH_SIZE)) {
    const data = await github.graphql<RecheckResponse>(RECHECK_QUERY, { ids });
    remaining = data.rateLimit.remaining;
    resetAt = data.rateLimit.resetAt;
    for (const node of data.nodes) {
      if (!node || node.__typename !== "Issue" || !node.id) continue;
      states.push({
        nodeId: node.id,
        state: node.state ?? "CLOSED",
        locked: node.locked ?? false,
        assigneeCount: node.assignees?.totalCount ?? 0,
        openLinkedPrCount: node.closedByPullRequestsReferences?.totalCount ?? 0,
      });
    }
    if (remaining <= 1) break;
  }
  return { states, remaining, resetAt };
}

/** Retire reason for a live issue, or null when it should stay active. */
export function retireReason(s: IssueLiveState): string | null {
  if (s.state !== "OPEN") return "closed";
  if (s.assigneeCount > 0) return "assigned";
  if (s.locked) return "locked";
  if (s.openLinkedPrCount > 0) return "linked-pr";
  return null;
}
