CREATE TABLE "pms_website_bookings" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reservation_id" text NOT NULL,
	"code_hash" text NOT NULL,
	"email" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pms_website_bookings_org_reservation_key" ON "pms_website_bookings" USING btree ("org_id","reservation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_website_bookings_org_code_key" ON "pms_website_bookings" USING btree ("org_id","code_hash");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_website_bookings');
