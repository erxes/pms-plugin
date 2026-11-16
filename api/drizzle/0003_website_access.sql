CREATE TABLE "pms_website_access" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"key_hash" text,
	"key_preview" text,
	"access" text[] DEFAULT '{}' NOT NULL,
	"property_ids" text[] DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pms_website_access_org_key" ON "pms_website_access" USING btree ("org_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_website_access');
