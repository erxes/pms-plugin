DROP INDEX "pms_checks_org_number_key";--> statement-breakpoint
DROP INDEX "pms_folios_org_number_key";--> statement-breakpoint
DROP INDEX "pms_maintenance_orders_org_number_key";--> statement-breakpoint
DROP INDEX "pms_reservation_number_sequences_org_scope_key";--> statement-breakpoint
DROP INDEX "pms_reservations_org_number_key";--> statement-breakpoint
ALTER TABLE "pms_reservation_number_sequences" ADD COLUMN "property_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_checks_org_property_number_key" ON "pms_checks" USING btree ("org_id","property_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_folios_org_property_number_key" ON "pms_folios" USING btree ("org_id","property_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_maintenance_orders_org_property_number_key" ON "pms_maintenance_orders" USING btree ("org_id","property_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_reservation_number_sequences_org_property_scope_key" ON "pms_reservation_number_sequences" USING btree ("org_id","property_id","scope");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_reservations_org_property_number_key" ON "pms_reservations" USING btree ("org_id","property_id","number");--> statement-breakpoint
-- backfill:start
-- Every counter becomes its property's. Each property, archived ones too, gets a copy of every
-- reservation number sequence of its organisation. Each folio, check and work order counter
-- moves past the highest number its property already holds (the digits after the last '-', as
-- '{prefix}-{000000}' writes them), so no property issues a number it already has. Reservation
-- numbers also skip every number of the property that matches the format when they are drawn.
-- The migration runs in one transaction as the table owner, so it reads and writes every
-- organisation's rows.
ALTER TABLE "pms_reservation_number_sequences" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_property_settings" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_properties" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_folios" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_checks" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_maintenance_orders" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "pms_reservation_number_sequences" ("id", "org_id", "property_id", "scope", "counter")
SELECT gen_random_uuid()::text, s."org_id", p."id", s."scope", s."counter"
FROM "pms_reservation_number_sequences" s
JOIN "pms_properties" p ON p."org_id" = s."org_id"
WHERE s."property_id" IS NULL
ON CONFLICT ("org_id", "property_id", "scope")
DO UPDATE SET "counter" = greatest("pms_reservation_number_sequences"."counter", excluded."counter");--> statement-breakpoint
DELETE FROM "pms_reservation_number_sequences" WHERE "property_id" IS NULL;--> statement-breakpoint
ALTER TABLE "pms_reservation_number_sequences" ALTER COLUMN "property_id" SET NOT NULL;--> statement-breakpoint
UPDATE "pms_property_settings" ps SET
  "next_folio_number" = greatest(ps."next_folio_number", (
    SELECT max(substring(f."number" from '-([0-9]{1,9})$')::integer) + 1 FROM "pms_folios" f
    WHERE f."org_id" = ps."org_id" AND f."property_id" = ps."property_id"
  )),
  "next_check_number" = greatest(ps."next_check_number", (
    SELECT max(substring(c."number" from '-([0-9]{1,9})$')::integer) + 1 FROM "pms_checks" c
    WHERE c."org_id" = ps."org_id" AND c."property_id" = ps."property_id"
  )),
  "next_maintenance_number" = greatest(ps."next_maintenance_number", (
    SELECT max(substring(m."number" from '-([0-9]{1,9})$')::integer) + 1 FROM "pms_maintenance_orders" m
    WHERE m."org_id" = ps."org_id" AND m."property_id" = ps."property_id"
  ));--> statement-breakpoint
ALTER TABLE "pms_reservation_number_sequences" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_property_settings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_properties" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_folios" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_checks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_maintenance_orders" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- backfill:end
ALTER TABLE "pms_reservation_number_sequences" ADD CONSTRAINT "pms_reservation_number_sequences_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE cascade ON UPDATE no action;
