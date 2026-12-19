/**
 * Turns a GitHub webhook payload into the small, validated event the app acts on. Only the fields
 * listed here are kept. Issue bodies are never stored in full (the worker keeps a 500 character excerpt).
 */

export const ISSUE_ACTIONS = [
  "opened",
  "edited",
  "reopened",
  "labeled",
  "unlabeled",
  "assigned",
  "unassigned",
  "closed",
  "locked",
  "unlocked",
  "deleted",
  "transferred",
] as const;
export type IssueAction = (typeof ISSUE_ACTIONS)[number];

export const LABEL_ACTIONS = ["created", "edited", "deleted"] as const;
export type LabelAction = (typeof LABEL_ACTIONS)[number];

export interface IssueSnapshot {
  id: number;
  node_id: string;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  repository_url: string;
  state: "open" | "closed";
  state_reason: string | null;
  locked: boolean;
  comments: number;
  created_at: string;
  updated_at: string;
  labels: Array<{ name: string }>;
  assignees: unknown[];
}

interface EventBase {
  repoFullName: string;
  repoGithubId: number;
  /** Set when the event comes from a GitHub App installation. */
  installationId: number | null;
}

export type ParsedEvent =
  | (EventBase & { kind: "issue"; action: IssueAction; issue: IssueSnapshot })
  | (EventBase & { kind: "label"; action: LabelAction; label: string; previousName: string | null });

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIssueAction(value: unknown): value is IssueAction {
  return typeof value === "string" && (ISSUE_ACTIONS as readonly string[]).includes(value);
}

function isLabelAction(value: unknown): value is LabelAction {
  return typeof value === "string" && (LABEL_ACTIONS as readonly string[]).includes(value);
}

function parseIssue(raw: unknown): IssueSnapshot | null {
  if (!isRecord(raw)) return null;
  if (raw.pull_request !== undefined) return null;
  const { id, node_id, number, title, html_url, repository_url, created_at, updated_at, state } = raw;
  if (
    typeof id !== "number" ||
    typeof node_id !== "string" ||
    typeof number !== "number" ||
    typeof title !== "string" ||
    typeof html_url !== "string" ||
    typeof repository_url !== "string" ||
    typeof created_at !== "string" ||
    typeof updated_at !== "string" ||
    (state !== "open" && state !== "closed")
  ) {
    return null;
  }
  if (Number.isNaN(Date.parse(updated_at)) || Number.isNaN(Date.parse(created_at))) return null;
  const rawLabels = Array.isArray(raw.labels) ? raw.labels : [];
  const labels: Array<{ name: string }> = [];
  for (const label of rawLabels) {
    const name = typeof label === "string" ? label : isRecord(label) ? label.name : null;
    if (typeof name === "string" && name.length > 0) labels.push({ name });
  }
  return {
    id,
    node_id,
    number,
    title,
    body: typeof raw.body === "string" ? raw.body : null,
    html_url,
    repository_url,
    state,
    state_reason: typeof raw.state_reason === "string" ? raw.state_reason : null,
    locked: raw.locked === true,
    comments: typeof raw.comments === "number" ? raw.comments : 0,
    created_at,
    updated_at,
    labels,
    assignees: Array.isArray(raw.assignees) ? raw.assignees : [],
  };
}

/** Returns null for anything the app does not act on: unknown events, actions, or malformed payloads. */
export function parseWebhook(event: string, payload: unknown): ParsedEvent | null {
  if (!isRecord(payload)) return null;
  const repo = isRecord(payload.repository) ? payload.repository : null;
  if (!repo || typeof repo.full_name !== "string" || typeof repo.id !== "number") return null;
  const installationId =
    isRecord(payload.installation) && typeof payload.installation.id === "number"
      ? payload.installation.id
      : null;
  const base = { repoFullName: repo.full_name, repoGithubId: repo.id, installationId };

  if (event === "issues") {
    if (!isIssueAction(payload.action)) return null;
    const issue = parseIssue(payload.issue);
    if (!issue) return null;
    return { kind: "issue", action: payload.action, issue, ...base };
  }

  if (event === "label") {
    if (!isLabelAction(payload.action) || !isRecord(payload.label)) return null;
    const name = payload.label.name;
    if (typeof name !== "string" || name.length === 0) return null;
    const changes = isRecord(payload.changes) ? payload.changes : {};
    const nameChange = isRecord(changes.name) ? changes.name : null;
    const previous = nameChange && typeof nameChange.from === "string" ? nameChange.from : null;
    return { kind: "label", action: payload.action, label: name, previousName: previous, ...base };
  }

  return null;
}
