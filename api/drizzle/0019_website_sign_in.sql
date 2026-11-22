ALTER TABLE "pms_website_access" ADD COLUMN "name" text DEFAULT 'Hotel website' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_website_access" ADD COLUMN "origins" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_website_access" ADD COLUMN "core_website_id" text;