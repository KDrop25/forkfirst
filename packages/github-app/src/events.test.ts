import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseWebhook } from "./events.js";

const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const load = (name: string): unknown => JSON.parse(readFileSync(resolve(FIXTURES, name), "utf8"));

describe("parseWebhook", () => {
  it("parses an opened issue into the fields the worker keeps", () => {
    const event = parseWebhook("issues", load("issues-opened.json"));
    expect(event).toMatchObject({
      kind: "issue",
      action: "opened",
      repoFullName: "acme/widgets",
      repoGithubId: 1001,
      installationId: 5001,
      issue: { id: 900042, number: 42, state: "open", locked: false, comments: 1 },
    });
    expect(event?.kind === "issue" && event.issue.labels.map((l) => l.name)).toEqual([
      "good first issue",
      "documentation",
    ]);
  });

  it("counts assignees so an assigned issue can be retired", () => {
    const event = parseWebhook("issues", load("issues-assigned.json"));
    expect(event?.kind === "issue" && event.issue.assignees).toHaveLength(1);
  });

  it("reads the old and new names of a renamed label", () => {
    expect(parseWebhook("label", load("label-edited.json"))).toMatchObject({
      kind: "label",
      action: "edited",
      label: "kind-docs",
      previousName: "documentation",
    });
  });

  it("parses a deleted label with no previous name", () => {
    expect(parseWebhook("label", load("label-deleted.json"))).toMatchObject({
      kind: "label",
      action: "deleted",
      label: "help wanted",
      previousName: null,
    });
  });

  it("ignores actions it does not handle and events it did not subscribe to", () => {
    const payload = load("issues-opened.json") as Record<string, unknown>;
    expect(parseWebhook("issues", { ...payload, action: "pinned" })).toBeNull();
    expect(parseWebhook("pull_request", payload)).toBeNull();
    expect(parseWebhook("installation", payload)).toBeNull();
  });

  it("ignores issues that carry a pull_request field and malformed payloads", () => {
    const payload = load("issues-opened.json") as { issue: Record<string, unknown> };
    expect(parseWebhook("issues", { ...payload, issue: { ...payload.issue, pull_request: {} } })).toBeNull();
    expect(parseWebhook("issues", { ...payload, issue: { ...payload.issue, state: "weird" } })).toBeNull();
    expect(parseWebhook("issues", { ...payload, repository: undefined })).toBeNull();
    expect(parseWebhook("issues", "not an object")).toBeNull();
    expect(
      parseWebhook("label", {
        action: "created",
        label: { name: "" },
        repository: { id: 1, full_name: "a/b" },
      }),
    ).toBeNull();
  });
});
