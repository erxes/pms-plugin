DROP INDEX "pms_website_access_org_key";--> statement-breakpoint
ALTER TABLE "pms_website_access" ADD COLUMN "property_id" text;--> statement-breakpoint
ALTER TABLE "pms_website_access" ADD COLUMN "domain" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_website_access" ADD CONSTRAINT "pms_website_access_property_fkey" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_website_access_org_property_key" ON "pms_website_access" USING btree ("org_id","property_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_website_access_org_hash_key" ON "pms_website_access" USING btree ("org_id","key_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_website_access_org_core_website_key" ON "pms_website_access" USING btree ("org_id","core_website_id");--> statement-breakpoint
-- Resolve an existing key only when its public catalogue had one active property.
-- The migration runs in one transaction as the table owner.
ALTER TABLE "pms_website_access" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_properties" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
WITH single_property AS (
  SELECT w."id", min(p."id") AS "property_id"
  FROM "pms_website_access" w
  JOIN "pms_properties" p ON p."org_id" = w."org_id" AND p."status" = 'active'
  WHERE cardinality(w."property_ids") = 0 OR p."id" = ANY(w."property_ids")
  GROUP BY w."id"
  HAVING count(*) = 1
)
UPDATE "pms_website_access" w
SET "property_id" = one."property_id"
FROM single_property one
WHERE one."id" = w."id";--> statement-breakpoint
UPDATE "pms_website_access"
SET "enabled" = false, "key_hash" = NULL, "key_preview" = NULL
WHERE "property_id" IS NULL;--> statement-breakpoint
ALTER TABLE "pms_properties" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_website_access" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_website_access" ADD CONSTRAINT "pms_website_access_enabled_property_check" CHECK (NOT "pms_website_access"."enabled" OR "pms_website_access"."property_id" IS NOT NULL);
