CREATE TABLE "pms_accounting_postings" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"folio_id" text NOT NULL,
	"doc_type" text NOT NULL,
	"doc_id" text NOT NULL,
	"operation" text NOT NULL,
	"document" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"delivered_version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pms_folios" ADD COLUMN "group_id" text;--> statement-breakpoint
ALTER TABLE "pms_room_types" ADD COLUMN "cleaning_checklist" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_service_orders" ADD COLUMN "kitchen_outlet_id" text;--> statement-breakpoint
ALTER TABLE "pms_service_orders" ADD COLUMN "ready_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pms_services" ADD COLUMN "kitchen_outlet_id" text;--> statement-breakpoint
ALTER TABLE "pms_accounting_postings" ADD CONSTRAINT "pms_accounting_postings_folio_fk" FOREIGN KEY ("org_id","folio_id") REFERENCES "public"."pms_folios"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_accounting_postings_org_doc_key" ON "pms_accounting_postings" USING btree ("org_id","doc_type","doc_id","operation");--> statement-breakpoint
CREATE INDEX "pms_accounting_postings_org_folio_idx" ON "pms_accounting_postings" USING btree ("org_id","folio_id");--> statement-breakpoint
CREATE INDEX "pms_accounting_postings_org_pending_idx" ON "pms_accounting_postings" USING btree ("org_id","updated_at","id") WHERE "pms_accounting_postings"."delivered_version" < "pms_accounting_postings"."version";--> statement-breakpoint
ALTER TABLE "pms_service_orders" ADD CONSTRAINT "pms_service_orders_kitchen_outlet_fk" FOREIGN KEY ("org_id","kitchen_outlet_id") REFERENCES "public"."pms_outlets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_services" ADD CONSTRAINT "pms_services_kitchen_outlet_fk" FOREIGN KEY ("org_id","kitchen_outlet_id") REFERENCES "public"."pms_outlets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_folios_org_group_key" ON "pms_folios" USING btree ("org_id","property_id","group_id");--> statement-breakpoint
CREATE INDEX "pms_service_orders_org_kitchen_idx" ON "pms_service_orders" USING btree ("org_id","kitchen_outlet_id","status","created_at") WHERE "pms_service_orders"."kitchen_outlet_id" is not null;
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_accounting_postings');
