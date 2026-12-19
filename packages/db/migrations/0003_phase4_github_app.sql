ALTER TABLE "issues" ADD COLUMN "mentor_available" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "alerts_paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "alert_cap" smallint DEFAULT 25 NOT NULL;--> statement-breakpoint
ALTER TABLE "repos" ADD COLUMN "app_installation_id" bigint;