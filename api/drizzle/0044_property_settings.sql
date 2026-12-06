CREATE TABLE "pms_property_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"reservation_prefix" text DEFAULT 'RS' NOT NULL,
	"folio_prefix" text DEFAULT 'FO' NOT NULL,
	"maintenance_prefix" text DEFAULT 'MO' NOT NULL,
	"check_prefix" text DEFAULT 'CH' NOT NULL,
	"reservation_number_format" text DEFAULT '{prefix}-{year}{month}{day}-{number}' NOT NULL,
	"reservation_number_digits" integer DEFAULT 4 NOT NULL,
	"next_reservation_number" integer DEFAULT 1 NOT NULL,
	"next_folio_number" integer DEFAULT 1 NOT NULL,
	"next_maintenance_number" integer DEFAULT 1 NOT NULL,
	"next_check_number" integer DEFAULT 1 NOT NULL,
	"hold_minutes" integer DEFAULT 30 NOT NULL,
	"check_in_time" text DEFAULT '14:00' NOT NULL,
	"check_out_time" text DEFAULT '12:00' NOT NULL,
	"tax_percent" numeric(5, 2) DEFAULT 0 NOT NULL,
	"tax_included" boolean DEFAULT true NOT NULL,
	"require_inspection" boolean DEFAULT false NOT NULL,
	"settle_at_check_out" boolean DEFAULT true NOT NULL,
	"no_show_charge" text DEFAULT 'first_night' NOT NULL,
	"occupancy_base" text DEFAULT 'sellable' NOT NULL,
	"day_closes_at" text DEFAULT '04:00' NOT NULL,
	"auto_no_show" boolean DEFAULT false NOT NULL,
	"cancellation_policy" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"payment_methods" text[] DEFAULT '{"invoice","cash","card","bank_transfer","other"}' NOT NULL,
	"required_guest_details" text[] DEFAULT '{}' NOT NULL,
	"notifications" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"guest_messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "pms_property_settings_payment_methods_check" CHECK (cardinality("pms_property_settings"."payment_methods") > 0)
);
--> statement-breakpoint
ALTER TABLE "pms_property_settings" ADD CONSTRAINT "pms_property_settings_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_property_settings_org_property_key" ON "pms_property_settings" USING btree ("org_id","property_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_property_settings');--> statement-breakpoint
-- backfill:start
-- Give every property, archived ones too, its own settings: its own value where it set one, else
-- the workspace's, else the default. A property with its own reservation prefix keeps it in its
-- number format. Counters start at the workspace's. The migration runs in one transaction as the
-- table owner, so it reads and writes every organisation's rows.
ALTER TABLE "pms_property_settings" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_properties" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_settings" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "pms_property_settings" (
  "id", "org_id", "property_id",
  "reservation_prefix", "folio_prefix", "maintenance_prefix", "check_prefix",
  "reservation_number_format", "reservation_number_digits",
  "next_reservation_number", "next_folio_number", "next_maintenance_number", "next_check_number",
  "hold_minutes", "check_in_time", "check_out_time", "tax_percent", "tax_included",
  "require_inspection", "settle_at_check_out", "no_show_charge", "occupancy_base",
  "day_closes_at", "auto_no_show", "cancellation_policy", "payment_methods",
  "required_guest_details", "notifications", "guest_messages"
)
SELECT
  gen_random_uuid()::text, p."org_id", p."id",
  coalesce(p."reservation_prefix", s."reservation_prefix", 'RS'),
  coalesce(p."folio_prefix", s."folio_prefix", 'FO'),
  coalesce(p."maintenance_prefix", s."maintenance_prefix", 'MO'),
  coalesce(p."check_prefix", s."check_prefix", 'CH'),
  CASE
    WHEN p."reservation_prefix" IS NOT NULL AND position('{prefix}' in s."reservation_number_format") = 0
    THEN '{prefix}-' || s."reservation_number_format"
    ELSE coalesce(s."reservation_number_format", '{prefix}-{year}{month}{day}-{number}')
  END,
  coalesce(s."reservation_number_digits", 4),
  coalesce(s."next_reservation_number", 1),
  coalesce(s."next_folio_number", 1),
  coalesce(s."next_maintenance_number", 1),
  coalesce(s."next_check_number", 1),
  coalesce(p."hold_minutes", s."hold_minutes", 30),
  coalesce(p."check_in_time", s."check_in_time", '14:00'),
  coalesce(p."check_out_time", s."check_out_time", '12:00'),
  coalesce(p."tax_percent", s."tax_percent", 0),
  coalesce(p."tax_included", s."tax_included", true),
  coalesce(p."require_inspection", s."require_inspection", false),
  coalesce(s."settle_at_check_out", true),
  coalesce(s."no_show_charge", 'first_night'),
  coalesce(s."occupancy_base", 'sellable'),
  coalesce(p."day_closes_at", s."day_closes_at", '04:00'),
  coalesce(p."auto_no_show", s."auto_no_show", false),
  coalesce(s."cancellation_policy", '[]'::jsonb),
  coalesce(s."payment_methods", '{"invoice","cash","card","bank_transfer","other"}'),
  coalesce(p."required_guest_details", s."required_guest_details", '{}'),
  coalesce(s."notifications", '[]'::jsonb),
  coalesce(s."guest_messages", '[]'::jsonb)
FROM "pms_properties" p
LEFT JOIN "pms_settings" s ON s."org_id" = p."org_id"
ON CONFLICT DO NOTHING;--> statement-breakpoint
ALTER TABLE "pms_property_settings" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_properties" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_settings" FORCE ROW LEVEL SECURITY;
-- backfill:end
