CREATE TABLE "pms_groups" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"group_id" text NOT NULL,
	"deposit_required" bigint,
	"updated_by" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pms_groups" ADD CONSTRAINT "pms_groups_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_groups_org_group_key" ON "pms_groups" USING btree ("org_id","property_id","group_id");
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_groups');
