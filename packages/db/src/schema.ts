import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type StringList = string[];

export const repos = pgTable(
  "repos",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    githubId: bigint("github_id", { mode: "bigint" }).notNull(),
    fullName: text("full_name").notNull(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    primaryLanguage: text("primary_language"),
    languages: jsonb("languages").$type<StringList>().notNull().default([]),
    topics: jsonb("topics").$type<StringList>().notNull().default([]),
    license: text("license"),
    stars: integer("stars").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    fork: boolean("fork").notNull().default(false),
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
    hasContributing: boolean("has_contributing").notNull().default(false),
    frameworkHints: jsonb("framework_hints").$type<StringList>().notNull().default([]),
    /** False for archived repos, forks and repos without a licence. Their issues are not stored. */
    eligible: boolean("eligible").notNull().default(false),
    optedOut: boolean("opted_out").notNull().default(false),
    enrichedAt: timestamp("enriched_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("repos_github_id_key").on(t.githubId),
    uniqueIndex("repos_full_name_key").on(t.fullName),
  ],
);

export const issues = pgTable(
  "issues",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    githubId: bigint("github_id", { mode: "bigint" }).notNull(),
    nodeId: text("node_id").notNull(),
    repoId: bigint("repo_id", { mode: "number" })
      .notNull()
      .references(() => repos.id),
    number: integer("number").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    /** First 500 characters of the issue body. Never the full body. */
    bodyExcerpt: text("body_excerpt").notNull().default(""),
    bodyLength: integer("body_length").notNull().default(0),
    labels: jsonb("labels").$type<StringList>().notNull().default([]),
    kinds: jsonb("kinds").$type<StringList>().notNull().default([]),
    difficulty: smallint("difficulty").notNull().default(2),
    state: text("state").notNull().default("open"),
    /** False once the issue is closed, assigned, locked or has an open linked pull request. */
    active: boolean("active").notNull().default(true),
    retiredReason: text("retired_reason"),
    hasAssignee: boolean("has_assignee").notNull().default(false),
    linkedPr: boolean("linked_pr").notNull().default(false),
    comments: integer("comments").notNull().default(0),
    labelledAt: timestamp("labelled_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    score: real("score").notNull().default(0),
    sentCount: integer("sent_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("issues_github_id_key").on(t.githubId),
    uniqueIndex("issues_repo_number_key").on(t.repoId, t.number),
    index("issues_active_score_idx").on(t.active, t.score),
  ],
);

/** Every label name the poller has seen, lower-cased. */
export const labels = pgTable(
  "labels",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    seenCount: integer("seen_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("labels_name_key").on(t.name)],
);

/** Maps a normalised label spelling to one kind. Edited by contributors via seed data. */
export const labelAliases = pgTable(
  "label_aliases",
  {
    id: serial("id").primaryKey(),
    alias: text("alias").notNull(),
    kind: text("kind")
      .notNull()
      .references(() => issueKinds.kind),
    source: text("source").notNull().default("seed"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("label_aliases_alias_key").on(t.alias)],
);

export const issueKinds = pgTable("issue_kinds", {
  kind: text("kind").primaryKey(),
  description: text("description").notNull().default(""),
});

/** One row per search label. last_seen is the updated timestamp of the newest issue already stored. */
export const pollState = pgTable("poll_state", {
  label: text("label").primaryKey(),
  lastSeen: timestamp("last_seen", { withTimezone: true }),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastStatus: text("last_status").notNull().default("never"),
});

export const alertsSent = pgTable(
  "alerts_sent",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    issueId: bigint("issue_id", { mode: "number" })
      .notNull()
      .references(() => issues.id),
    channel: text("channel").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("alerts_sent_issue_idx").on(t.issueId)],
);
