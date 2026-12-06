CREATE TABLE "pms_member_properties" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" text NOT NULL,
	"property_id" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pms_member_properties" ADD CONSTRAINT "pms_member_properties_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_member_properties_org_user_key" ON "pms_member_properties" USING btree ("org_id","user_id");--> statement-breakpoint
CREATE INDEX "pms_member_properties_org_property_idx" ON "pms_member_properties" USING btree ("org_id","property_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_member_properties');
