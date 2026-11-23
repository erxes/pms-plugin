-- Each property's website is a core portal now, and its server calls with core customer keys:
-- core's website id becomes the portal id, and PMS's own keys go.
ALTER TABLE "pms_website_access" RENAME COLUMN "core_website_id" TO "portal_id";--> statement-breakpoint
ALTER INDEX "pms_website_access_org_core_website_key" RENAME TO "pms_website_access_org_portal_key";--> statement-breakpoint
DROP INDEX "pms_website_access_org_hash_key";--> statement-breakpoint
ALTER TABLE "pms_website_access" DROP COLUMN "key_hash";--> statement-breakpoint
ALTER TABLE "pms_website_access" DROP COLUMN "key_preview";
