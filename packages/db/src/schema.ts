import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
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
    /** Set by the maintainer dashboard. True stops new alerts for every issue in this repo. */
    alertsPaused: boolean("alerts_paused").notNull().default(false),
    /** Most alerts one issue in this repo may produce across all users, 1 to 25. Set by the maintainer. */
    alertCap: smallint("alert_cap").notNull().default(25),
    /** GitHub App installation that sent events for this repo. Null when the app is not installed. */
    appInstallationId: bigint("app_installation_id", { mode: "number" }),
    enrichedAt: timestamp("enriched_at", { withTimezone: true }),
    /** 0 to 100, see the quality score in apps/worker. Null until the first computation. */
    qualityScore: real("quality_score"),
    /** Median hours from an issue opening to its first maintainer comment, over recent issues. */
    medianFirstReplyHours: real("median_first_reply_hours"),
    /** Share of merged pull requests (last 90 days) by first-time contributors. */
    firstTimerMergedShare: real("first_timer_merged_share"),
    lastReleaseAt: timestamp("last_release_at", { withTimezone: true }),
    qualityComputedAt: timestamp("quality_computed_at", { withTimezone: true }),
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
    /** Set by the repo maintainer in the dashboard. Shown as a badge on the issue page. */
    mentorAvailable: boolean("mentor_available").notNull().default(false),
    /** Skill slugs from the catalogue this issue needs, set from the repo's languages and frameworks. */
    requiredSkills: jsonb("required_skills").$type<StringList>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("issues_github_id_key").on(t.githubId),
    uniqueIndex("issues_repo_number_key").on(t.repoId, t.number),
    index("issues_active_score_idx").on(t.active, t.score),
    // Full-text search over title and excerpt for "similar issues". The query must use this exact expression.
    index("issues_fts_idx").using(
      "gin",
      sql`to_tsvector('english', coalesce(${t.title}, '') || ' ' || coalesce(${t.bodyExcerpt}, ''))`,
    ),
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

/**
 * Labels that the weekly GH Archive job saw often and that are not yet aliases. Proposals never affect
 * scoring or feeds until an admin accepts one, which copies it into label_aliases.
 */
export const labelAliasProposals = pgTable(
  "label_alias_proposals",
  {
    id: serial("id").primaryKey(),
    label: text("label").notNull(),
    /** Issues carrying the label in the archive window. */
    seenCount: integer("seen_count").notNull().default(0),
    /** Kind suggested by the keyword rules, or null when none fits. The admin chooses in the end. */
    suggestedKind: text("suggested_kind"),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    windowEnd: timestamp("window_end", { withTimezone: true }).notNull(),
    /** pending, accepted or rejected. */
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("label_alias_proposals_label_key").on(t.label)],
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
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    filterId: integer("filter_id").references(() => savedFilters.id, { onDelete: "set null" }),
    /** queued (waiting for a digest or quiet hours to end), sent, or failed. */
    status: text("status").notNull().default("sent"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("alerts_sent_issue_idx").on(t.issueId),
    uniqueIndex("alerts_sent_issue_user_channel_key").on(t.issueId, t.userId, t.channel),
  ],
);

// ---------------------------------------------------------------------------
// Phase 2: accounts (Auth.js tables, default names for @auth/drizzle-adapter)
// ---------------------------------------------------------------------------

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    email: text("email").notNull(),
    emailVerified: timestamp("email_verified", { mode: "date", withTimezone: true }),
    image: text("image"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set when the user chose to hide their account or a sign-in is blocked. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /** Set when the user confirmed they are 18 or over. Needed before a resume can be uploaded. */
    ageConfirmedAt: timestamp("age_confirmed_at", { withTimezone: true }),
    /** Set once the optional language step after the first GitHub sign-in is answered, saved or skipped. */
    languagesPromptedAt: timestamp("languages_prompted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("users_email_key").on(t.email)],
);

export const accounts = pgTable(
  "accounts",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })],
);

export const sessions = pgTable("sessions", {
  sessionToken: text("session_token").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
});

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date", withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

// ---------------------------------------------------------------------------
// Phase 2: saved filters, alert channels, Telegram link codes, match state
// ---------------------------------------------------------------------------

export interface FilterCriteria {
  languages: string[];
  frameworks: string[];
  kinds: string[];
  difficulties: number[];
  minStars: number;
  minScore: number;
}

export const savedFilters = pgTable(
  "saved_filters",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    criteria: jsonb("criteria").$type<FilterCriteria>().notNull(),
    deliveryMode: text("delivery_mode").notNull().default("instant"),
    /** Hour of day (0-23, user's time zone) for the daily digest. */
    dailyHour: smallint("daily_hour").notNull().default(9),
    quietEnabled: boolean("quiet_enabled").notNull().default(false),
    quietFrom: text("quiet_from").notNull().default("22:00"),
    quietTo: text("quiet_to").notNull().default("08:00"),
    timezone: text("timezone").notNull().default("UTC"),
    channels: jsonb("channels").$type<string[]>().notNull().default([]),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("saved_filters_user_idx").on(t.userId)],
);

export const alertChannels = pgTable(
  "alert_channels",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** email | telegram | push */
    kind: text("kind").notNull(),
    /** Email address, Telegram chat id or push endpoint. */
    address: text("address").notNull(),
    meta: jsonb("meta").$type<Record<string, string>>().notNull().default({}),
    /** Null until the user confirmed (email link or Telegram code). Only confirmed channels receive alerts. */
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    pausedUntil: timestamp("paused_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("alert_channels_user_kind_addr_key").on(t.userId, t.kind, t.address)],
);

export const telegramLinkCodes = pgTable("telegram_link_codes", {
  code: text("code").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

export const matchState = pgTable("match_state", {
  key: text("key").primaryKey(),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }).notNull(),
});

// ---------------------------------------------------------------------------
// Phase 5: skill profiles
// ---------------------------------------------------------------------------

/** Canonical skills from data/skills.yml in @forkfirst/skills. Synced on every start. */
export const skills = pgTable(
  "skills",
  {
    /** Stable lower-case id, the value used in issues.required_skills and user skills. */
    slug: text("slug").primaryKey(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    aliases: jsonb("aliases").$type<StringList>().notNull().default([]),
  },
  (t) => [index("skills_category_idx").on(t.category)],
);

/**
 * One row per user and skill. The skill name and level are sealed with AES-256-GCM (see seal.ts in
 * @forkfirst/skills). skill_hash is a keyed HMAC of the slug, so one user cannot hold a skill twice.
 */
export const userSkills = pgTable(
  "user_skills",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    skillHash: text("skill_hash").notNull(),
    /** Sealed JSON {"skill": slug, "level": 1-4}. */
    sealed: text("sealed").notNull(),
    /** form | github | quiz | resume | mcp */
    source: text("source").notNull(),
    /** Null until the user confirmed the entry. Only confirmed entries drive matching. */
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("user_skills_user_skill_key").on(t.userId, t.skillHash)],
);

/** Multiple-choice questions loaded from data/quizzes/*.yml. The answer index never leaves the server. */
export const quizQuestions = pgTable(
  "quiz_questions",
  {
    id: text("id").primaryKey(),
    skill: text("skill")
      .notNull()
      .references(() => skills.slug),
    /** 1 to 4, the level the question tests. */
    difficulty: smallint("difficulty").notNull(),
    prompt: text("prompt").notNull(),
    options: jsonb("options").$type<StringList>().notNull(),
    /** Index into options. */
    answer: smallint("answer").notNull(),
    active: boolean("active").notNull().default(true),
  },
  (t) => [index("quiz_questions_skill_idx").on(t.skill)],
);

/** One quiz run. Created when the quiz starts, finished when answers are scored. At most one per skill per day. */
export const quizAttempts = pgTable(
  "quiz_attempts",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    skill: text("skill").notNull(),
    questionIds: jsonb("question_ids").$type<StringList>().notNull(),
    /** started | finished */
    status: text("status").notNull().default("started"),
    score: smallint("score"),
    total: smallint("total").notNull(),
    level: smallint("level"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("quiz_attempts_user_skill_idx").on(t.userId, t.skill, t.createdAt)],
);

/** Sealed GitHub history mapping per user, kept 7 days. */
export const githubSkillCache = pgTable("github_skill_cache", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Sealed JSON of the suggestions, see github-history.ts. Raw API responses are never stored. */
  sealed: text("sealed").notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

// ---------------------------------------------------------------------------
// Phase 6: remote MCP server (OAuth 2.1 with PKCE)
// ---------------------------------------------------------------------------

/**
 * An OAuth client. Dynamic Client Registration rows have an opaque id. Client ID Metadata Documents have the
 * https URL of the document as the id, and their name and redirect URIs are refreshed from it.
 */
export const mcpClients = pgTable("mcp_clients", {
  clientId: text("client_id").primaryKey(),
  clientName: text("client_name").notNull(),
  redirectUris: jsonb("redirect_uris").$type<StringList>().notNull(),
  /** dcr | cimd */
  source: text("source").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  /** For cimd rows: when the metadata document was last fetched. */
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
});

/** One connection between a user and a client, with the scopes they approved. Shown on the connected apps page. */
export const mcpGrants = pgTable(
  "mcp_grants",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => mcpClients.clientId, { onDelete: "cascade" }),
    scopes: jsonb("scopes").$type<StringList>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("mcp_grants_user_idx").on(t.userId)],
);

/** Single-use authorization codes, stored as SHA-256 hashes. Lifetime is one minute. */
export const mcpAuthCodes = pgTable("mcp_auth_codes", {
  codeHash: text("code_hash").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  clientId: text("client_id")
    .notNull()
    .references(() => mcpClients.clientId, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  scopes: jsonb("scopes").$type<StringList>().notNull(),
  resource: text("resource").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

/** Access and refresh tokens, stored as SHA-256 hashes. A used refresh token is kept so reuse can be detected. */
export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    grantId: text("grant_id")
      .notNull()
      .references(() => mcpGrants.id, { onDelete: "cascade" }),
    /** access | refresh */
    kind: text("kind").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("mcp_tokens_grant_idx").on(t.grantId)],
);
