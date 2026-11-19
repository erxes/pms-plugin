CREATE TABLE "pms_service_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"reservation_id" text NOT NULL,
	"service_id" text NOT NULL,
	"name" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"unit_price" bigint NOT NULL,
	"wanted_at" timestamp with time zone,
	"note" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"channel" text DEFAULT 'guest' NOT NULL,
	"assignee_id" text,
	"accepted_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text DEFAULT '' NOT NULL,
	"folio_item_id" text,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_service_orders_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_services" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"product_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"price" bigint NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pms_services_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
ALTER TABLE "pms_service_orders" ADD CONSTRAINT "pms_service_orders_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_service_orders" ADD CONSTRAINT "pms_service_orders_reservation_fk" FOREIGN KEY ("org_id","reservation_id") REFERENCES "public"."pms_reservations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_service_orders" ADD CONSTRAINT "pms_service_orders_service_fk" FOREIGN KEY ("org_id","service_id") REFERENCES "public"."pms_services"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_services" ADD CONSTRAINT "pms_services_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pms_service_orders_org_property_idx" ON "pms_service_orders" USING btree ("org_id","property_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_service_orders_org_reservation_idx" ON "pms_service_orders" USING btree ("org_id","reservation_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "pms_services_org_property_product_key" ON "pms_services" USING btree ("org_id","property_id","product_id");--> statement-breakpoint
CREATE INDEX "pms_services_org_product_idx" ON "pms_services" USING btree ("org_id","product_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_services');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_service_orders');