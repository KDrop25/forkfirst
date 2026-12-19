CREATE TABLE "alerts_sent" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"issue_id" bigint NOT NULL,
	"channel" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "issue_kinds" (
	"kind" text PRIMARY KEY NOT NULL,
	"description" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "issues" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"github_id" bigint NOT NULL,
	"node_id" text NOT NULL,
	"repo_id" bigint NOT NULL,
	"number" integer NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"body_excerpt" text DEFAULT '' NOT NULL,
	"body_length" integer DEFAULT 0 NOT NULL,
	"labels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"kinds" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"difficulty" smallint DEFAULT 2 NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"retired_reason" text,
	"has_assignee" boolean DEFAULT false NOT NULL,
	"linked_pr" boolean DEFAULT false NOT NULL,
	"comments" integer DEFAULT 0 NOT NULL,
	"labelled_at" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL,
	"last_checked_at" timestamp with time zone,
	"score" real DEFAULT 0 NOT NULL,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "label_aliases" (
	"id" serial PRIMARY KEY NOT NULL,
	"alias" text NOT NULL,
	"kind" text NOT NULL,
	"source" text DEFAULT 'seed' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "labels" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"seen_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "poll_state" (
	"label" text PRIMARY KEY NOT NULL,
	"last_seen" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	"last_status" text DEFAULT 'never' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repos" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"github_id" bigint NOT NULL,
	"full_name" text NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"primary_language" text,
	"languages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"topics" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"license" text,
	"stars" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"fork" boolean DEFAULT false NOT NULL,
	"pushed_at" timestamp with time zone,
	"has_contributing" boolean DEFAULT false NOT NULL,
	"framework_hints" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"eligible" boolean DEFAULT false NOT NULL,
	"opted_out" boolean DEFAULT false NOT NULL,
	"enriched_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alerts_sent" ADD CONSTRAINT "alerts_sent_issue_id_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issues" ADD CONSTRAINT "issues_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_aliases" ADD CONSTRAINT "label_aliases_kind_issue_kinds_kind_fk" FOREIGN KEY ("kind") REFERENCES "public"."issue_kinds"("kind") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alerts_sent_issue_idx" ON "alerts_sent" USING btree ("issue_id");--> statement-breakpoint
CREATE UNIQUE INDEX "issues_github_id_key" ON "issues" USING btree ("github_id");--> statement-breakpoint
CREATE UNIQUE INDEX "issues_repo_number_key" ON "issues" USING btree ("repo_id","number");--> statement-breakpoint
CREATE INDEX "issues_active_score_idx" ON "issues" USING btree ("active","score");--> statement-breakpoint
CREATE UNIQUE INDEX "label_aliases_alias_key" ON "label_aliases" USING btree ("alias");--> statement-breakpoint
CREATE UNIQUE INDEX "labels_name_key" ON "labels" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "repos_github_id_key" ON "repos" USING btree ("github_id");--> statement-breakpoint
CREATE UNIQUE INDEX "repos_full_name_key" ON "repos" USING btree ("full_name");