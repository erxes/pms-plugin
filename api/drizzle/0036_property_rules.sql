CREATE TABLE "pms_reservation_number_sequences" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"scope" text NOT NULL,
	"counter" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "day_closes_at" text;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "auto_no_show" boolean;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "required_guest_details" text[];--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "reservation_prefix" text;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "folio_prefix" text;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "maintenance_prefix" text;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "check_prefix" text;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_reservation_number_sequences_org_scope_key" ON "pms_reservation_number_sequences" USING btree ("org_id","scope");
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_reservation_number_sequences');
