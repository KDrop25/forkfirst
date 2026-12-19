CREATE TABLE "label_alias_proposals" (
	"id" serial PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"seen_count" integer DEFAULT 0 NOT NULL,
	"suggested_kind" text,
	"window_start" timestamp with time zone NOT NULL,
	"window_end" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "quality_score" real;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "median_first_reply_hours" real;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "first_timer_merged_share" real;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "last_release_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "quality_computed_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "label_alias_proposals_label_key" ON "label_alias_proposals" USING btree ("label");--> statement-breakpoint
CREATE INDEX "issues_fts_idx" ON "issues" USING gin (to_tsvector('english', coalesce("title", '') || ' ' || coalesce("body_excerpt", '')));