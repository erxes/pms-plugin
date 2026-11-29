DROP INDEX "pms_rooms_org_property_number_key";--> statement-breakpoint
ALTER TABLE "pms_rooms" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pms_reservations" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_rooms_org_property_number_key" ON "pms_rooms" USING btree ("org_id","property_id",lower("number")) WHERE "pms_rooms"."archived_at" is null;