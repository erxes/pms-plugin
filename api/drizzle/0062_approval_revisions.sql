ALTER TABLE "pms_approvals" ADD COLUMN "target_revision" text;--> statement-breakpoint
ALTER TABLE "pms_checks" ADD COLUMN "approved_reduction" bigint DEFAULT 0 NOT NULL;