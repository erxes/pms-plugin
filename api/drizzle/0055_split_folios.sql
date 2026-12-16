DROP INDEX "pms_folios_org_reservation_key";--> statement-breakpoint
ALTER TABLE "pms_folios" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "pms_folios" ADD COLUMN "payer_id" text;--> statement-breakpoint
ALTER TABLE "pms_folios" ADD COLUMN "routes" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE INDEX "pms_folios_org_reservation_idx" ON "pms_folios" USING btree ("org_id","reservation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_folios_org_reservation_key" ON "pms_folios" USING btree ("org_id","reservation_id") WHERE "pms_folios"."name" is null;