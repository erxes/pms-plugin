CREATE TABLE "pms_check_line_removals" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"check_id" text NOT NULL,
	"product_id" text NOT NULL,
	"name" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" bigint NOT NULL,
	"sent_at" timestamp with time zone,
	"removed_by" text NOT NULL,
	"removed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reason" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pms_checks" ADD COLUMN "discounted_by" text;--> statement-breakpoint
ALTER TABLE "pms_checks" ADD COLUMN "discounted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pms_check_line_removals" ADD CONSTRAINT "pms_check_line_removals_check_fk" FOREIGN KEY ("org_id","check_id") REFERENCES "public"."pms_checks"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pms_check_line_removals_org_property_idx" ON "pms_check_line_removals" USING btree ("org_id","property_id","removed_at");--> statement-breakpoint
CREATE INDEX "pms_checks_org_property_closed_idx" ON "pms_checks" USING btree ("org_id","property_id","closed_at");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_check_line_removals');
