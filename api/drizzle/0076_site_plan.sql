CREATE TABLE "pms_room_places" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"room_id" text NOT NULL,
	"kind" text NOT NULL,
	"x" integer NOT NULL,
	"y" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"rotation" integer NOT NULL,
	CONSTRAINT "pms_room_places_org_room_key" UNIQUE("org_id","room_id")
);
--> statement-breakpoint
CREATE TABLE "pms_site_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"width" integer NOT NULL,
	"depth" integer NOT NULL,
	"landmarks" jsonb NOT NULL,
	"version" integer NOT NULL,
	CONSTRAINT "pms_site_plans_org_property_key" UNIQUE("org_id","property_id")
);
--> statement-breakpoint
ALTER TABLE "pms_room_places" ADD CONSTRAINT "pms_room_places_room_fk" FOREIGN KEY ("org_id","room_id") REFERENCES "public"."pms_rooms"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_site_plans" ADD CONSTRAINT "pms_site_plans_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_room_places');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_site_plans');
