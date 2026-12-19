DROP INDEX "pms_day_closes_org_property_day_key";--> statement-breakpoint
ALTER TABLE "pms_day_closes" ADD COLUMN "closed_by" text;--> statement-breakpoint
ALTER TABLE "pms_day_closes" ADD COLUMN "reopened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pms_day_closes" ADD COLUMN "reopened_by" text;--> statement-breakpoint
ALTER TABLE "pms_day_closes" ADD COLUMN "reopen_reason" text;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_day_closes_org_property_day_key" ON "pms_day_closes" USING btree ("org_id","property_id","day") WHERE "pms_day_closes"."reopened_at" is null;