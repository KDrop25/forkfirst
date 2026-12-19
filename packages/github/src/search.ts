/** Builds the issue search query for one label, e.g. `is:issue is:open no:assignee archived:false label:"good first issue" updated:>=2026-12-18T10:00:00+00:00`. */
export function buildIssueSearchQuery(label: string, updatedSince: Date): string {
  const escaped = label.replace(/"/g, '\\"');
  const since = updatedSince.toISOString().replace(/\.\d{3}Z$/, "+00:00");
  return `is:issue is:open no:assignee archived:false label:"${escaped}" updated:>=${since}`;
}

/** The subset of a GitHub issue search result that ForkFirst reads. */
export interface SearchIssueItem {
  id: number;
  node_id: string;
  number: number;
  title: string;
  body?: string | null;
  html_url: string;
  repository_url: string;
  updated_at: string;
  created_at: string;
  comments: number;
  state: string;
  locked?: boolean;
  assignee?: unknown;
  assignees?: unknown[] | null;
  pull_request?: unknown;
  labels: Array<string | { name?: string | null }>;
}

/** "https://api.github.com/repos/owner/name" -> "owner/name", or null when the URL is not a repo URL. */
export function fullNameFromRepositoryUrl(url: string): string | null {
  const match = /\/repos\/([^/]+\/[^/]+)$/.exec(url);
  return match?.[1] ?? null;
}

export function labelNames(item: Pick<SearchIssueItem, "labels">): string[] {
  return item.labels
    .map((label) => (typeof label === "string" ? label : (label.name ?? "")))
    .filter((name) => name.length > 0);
}
