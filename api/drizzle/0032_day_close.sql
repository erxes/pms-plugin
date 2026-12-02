CREATE TABLE "pms_day_closes" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"day" date NOT NULL,
	"rooms" integer NOT NULL,
	"sold" integer NOT NULL,
	"room_revenue" bigint NOT NULL,
	"revenue" bigint NOT NULL,
	"paid" bigint NOT NULL,
	"arrivals" integer NOT NULL,
	"departures" integer NOT NULL,
	"no_shows" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pms_settings" ADD COLUMN "day_closes_at" text DEFAULT '04:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_settings" ADD COLUMN "auto_no_show" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_day_closes" ADD CONSTRAINT "pms_day_closes_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_day_closes_org_property_day_key" ON "pms_day_closes" USING btree ("org_id","property_id","day");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_day_closes');
