CREATE TABLE "pms_rate_limits" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"key" text NOT NULL,
	"hits" integer NOT NULL,
	"resets_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pms_rate_limits_org_key" ON "pms_rate_limits" USING btree ("org_id","key");--> statement-breakpoint
CREATE INDEX "pms_rate_limits_org_resets_idx" ON "pms_rate_limits" USING btree ("org_id","resets_at");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_rate_limits');--> statement-breakpoint
-- Counts are worth less than the WAL each request would write; a crash only resets the windows.
ALTER TABLE "pms_rate_limits" SET UNLOGGED;
