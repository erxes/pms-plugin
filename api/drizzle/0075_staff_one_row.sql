ALTER TABLE "pms_staff" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Keeps a member's row that has a role (someone gave it) over one copied without, then the latest changed, then the highest id.
DELETE FROM "pms_staff" WHERE "id" IN (
  SELECT "id" FROM (
    SELECT "id", row_number() OVER (
      PARTITION BY "org_id", "user_id"
      ORDER BY ("role_id" IS NOT NULL) DESC, "updated_at" DESC, "id" DESC
    ) AS "place" FROM "pms_staff"
  ) AS "ranked" WHERE "place" > 1
);--> statement-breakpoint
ALTER TABLE "pms_staff" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_staff" DROP CONSTRAINT "pms_staff_org_user_property_key";--> statement-breakpoint
ALTER TABLE "pms_staff" ADD CONSTRAINT "pms_staff_org_user_key" UNIQUE("org_id","user_id");