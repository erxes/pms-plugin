CREATE TABLE "pms_pricing_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"currency" text NOT NULL,
	"settings" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pms_check_lines" ADD COLUMN "base_unit_price" bigint;--> statement-breakpoint
ALTER TABLE "pms_pricing_rules" ADD CONSTRAINT "pms_pricing_rules_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pms_pricing_rules_org_property_kind_status_idx" ON "pms_pricing_rules" USING btree ("org_id","property_id","kind","status");
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_pricing_rules');
