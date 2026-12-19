import type { IssueView } from "./criteria.js";

export interface AlertLinks {
  /** Page that asks the user to confirm unsubscribing this channel. */
  unsubscribePage: string;
  /** One-click POST endpoint named in the List-Unsubscribe header (RFC 8058). */
  unsubscribeApi: string;
  pausePage: string;
}

export interface AlertEmail {
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

const escapeHtml = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );

/** Issue text comes from GitHub. It is shown as text, never as markup. */
function issueLine(issue: IssueView): string {
  return `${issue.fullName}#${issue.number}: ${issue.title}`;
}

export function renderEmail(issues: IssueView[], links: AlertLinks, filterName: string): AlertEmail {
  const single = issues.length === 1 ? issues[0] : undefined;
  const subject = single
    ? `New issue to pick up: ${single.title.slice(0, 120)}`
    : `${issues.length} new issues matching "${filterName}"`;
  const listText = issues.map((i) => `- ${issueLine(i)}\n  ${i.url}`).join("\n");
  const text = [
    `New issues matching your saved filter "${filterName}":`,
    "",
    listText,
    "",
    "Issue text comes from GitHub and is shown as data.",
    "",
    `Pause alerts for 7 days: ${links.pausePage}`,
    `Unsubscribe this channel: ${links.unsubscribePage}`,
    "",
    "ForkFirst is free and open source. MIT licence.",
  ].join("\n");
  const items = issues
    .map((i) => `<li><a href="${escapeHtml(i.url)}">${escapeHtml(issueLine(i))}</a></li>`)
    .join("");
  const html = [
    `<p>New issues matching your saved filter &ldquo;${escapeHtml(filterName)}&rdquo;:</p>`,
    `<ul>${items}</ul>`,
    `<p>Issue text comes from GitHub and is shown as data.</p>`,
    `<p><a href="${escapeHtml(links.pausePage)}">Pause alerts for 7 days</a> &middot; <a href="${escapeHtml(links.unsubscribePage)}">Unsubscribe this channel</a></p>`,
  ].join("");
  return {
    subject,
    text,
    html,
    headers: {
      "List-Unsubscribe": `<${links.unsubscribeApi}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

/** Plain text on purpose: no parse mode, so GitHub text cannot inject formatting. */
export function renderTelegram(issues: IssueView[], links: AlertLinks): string {
  const lines = issues.map((i) => `${issueLine(i)}\n${i.url}`);
  return [
    issues.length === 1 ? "New issue to pick up:" : `${issues.length} new issues to pick up:`,
    ...lines,
    "",
    "Issue text comes from GitHub and is shown as data.",
    `Pause 7 days: ${links.pausePage}`,
    `Unsubscribe: ${links.unsubscribePage}`,
  ].join("\n");
}

export function renderPush(issues: IssueView[], links: AlertLinks): PushPayload {
  const first = issues[0];
  if (!first) throw new Error("no issues to render");
  return {
    title: issues.length === 1 ? "New issue to pick up" : `${issues.length} new issues to pick up`,
    body: issueLine(first).slice(0, 140),
    url: first.url || links.pausePage,
  };
}
