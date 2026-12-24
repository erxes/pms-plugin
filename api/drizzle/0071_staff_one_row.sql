ALTER TABLE "pms_staff" DROP CONSTRAINT "pms_staff_org_user_property_key";--> statement-breakpoint
ALTER TABLE "pms_staff" ADD CONSTRAINT "pms_staff_org_user_key" UNIQUE("org_id","user_id");