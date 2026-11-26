CREATE TABLE "pms_check_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"check_id" text NOT NULL,
	"item_id" text NOT NULL,
	"product_id" text NOT NULL,
	"name" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"unit_price" bigint NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"sent_at" timestamp with time zone,
	"sent_by" text,
	"ready_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pms_checks" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" text NOT NULL,
	"property_id" text NOT NULL,
	"outlet_id" text NOT NULL,
	"table_id" text,
	"table_name" text DEFAULT '' NOT NULL,
	"covers" integer,
	"discount_kind" text,
	"discount_value" integer DEFAULT 0 NOT NULL,
	"discount_reason" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"reservation_id" text,
	"folio_id" text,
	"closed_at" timestamp with time zone,
	"closed_by" text,
	"void_reason" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_checks_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_guest_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"outlet_id" text NOT NULL,
	"table_id" text NOT NULL,
	"folio_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"lines" jsonb NOT NULL,
	"total" bigint NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"idempotency_key" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"check_id" text,
	CONSTRAINT "pms_guest_orders_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_outlet_halls" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"outlet_id" text NOT NULL,
	"name" text NOT NULL,
	"width" integer NOT NULL,
	"depth" integer NOT NULL,
	"outline" jsonb NOT NULL,
	"fixtures" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"bookable" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "pms_outlet_halls_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_outlet_items" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"outlet_id" text NOT NULL,
	"product_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"category_id" text,
	"image_id" text,
	"prep_minutes" integer,
	"dietary" text[] DEFAULT '{}' NOT NULL,
	"price" bigint NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pms_outlet_items_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_outlet_tables" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"outlet_id" text NOT NULL,
	"hall_id" text NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'square' NOT NULL,
	"seats" integer DEFAULT 4 NOT NULL,
	"x" integer NOT NULL,
	"y" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"rotation" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "pms_outlet_tables_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_outlets" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"quick_notes" text[] DEFAULT '{}' NOT NULL,
	"opens_at" text DEFAULT '10:00' NOT NULL,
	"closes_at" text DEFAULT '22:00' NOT NULL,
	"booking_minutes" integer DEFAULT 120 NOT NULL,
	CONSTRAINT "pms_outlets_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_table_bookings" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"outlet_id" text NOT NULL,
	"hall_id" text NOT NULL,
	"table_ids" text[] DEFAULT '{}' NOT NULL,
	"whole_hall" boolean DEFAULT false NOT NULL,
	"status" text NOT NULL,
	"source" text NOT NULL,
	"guest_name" text NOT NULL,
	"guest_phone" text NOT NULL,
	"guest_email" text DEFAULT '' NOT NULL,
	"party_size" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"reservation_id" text,
	"check_id" text,
	"seated_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_by" text,
	CONSTRAINT "pms_table_bookings_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "pms_table_bookings_place_check" CHECK ("pms_table_bookings"."whole_hall" <> (cardinality("pms_table_bookings"."table_ids") > 0)),
	CONSTRAINT "pms_table_bookings_time_check" CHECK ("pms_table_bookings"."ends_at" > "pms_table_bookings"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "pms_folios" ALTER COLUMN "reservation_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_settings" ADD COLUMN "check_prefix" text DEFAULT 'CH' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_settings" ADD COLUMN "next_check_number" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_check_lines" ADD CONSTRAINT "pms_check_lines_check_fk" FOREIGN KEY ("org_id","check_id") REFERENCES "public"."pms_checks"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_check_lines" ADD CONSTRAINT "pms_check_lines_item_fk" FOREIGN KEY ("org_id","item_id") REFERENCES "public"."pms_outlet_items"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_checks" ADD CONSTRAINT "pms_checks_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_checks" ADD CONSTRAINT "pms_checks_outlet_fk" FOREIGN KEY ("org_id","outlet_id") REFERENCES "public"."pms_outlets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_checks" ADD CONSTRAINT "pms_checks_table_fk" FOREIGN KEY ("org_id","table_id") REFERENCES "public"."pms_outlet_tables"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_checks" ADD CONSTRAINT "pms_checks_reservation_fk" FOREIGN KEY ("org_id","reservation_id") REFERENCES "public"."pms_reservations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_checks" ADD CONSTRAINT "pms_checks_folio_fk" FOREIGN KEY ("org_id","folio_id") REFERENCES "public"."pms_folios"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_guest_orders" ADD CONSTRAINT "pms_guest_orders_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_guest_orders" ADD CONSTRAINT "pms_guest_orders_outlet_fk" FOREIGN KEY ("org_id","outlet_id") REFERENCES "public"."pms_outlets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_guest_orders" ADD CONSTRAINT "pms_guest_orders_table_fk" FOREIGN KEY ("org_id","table_id") REFERENCES "public"."pms_outlet_tables"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_guest_orders" ADD CONSTRAINT "pms_guest_orders_folio_fk" FOREIGN KEY ("org_id","folio_id") REFERENCES "public"."pms_folios"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_guest_orders" ADD CONSTRAINT "pms_guest_orders_check_fk" FOREIGN KEY ("org_id","check_id") REFERENCES "public"."pms_checks"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_outlet_halls" ADD CONSTRAINT "pms_outlet_halls_outlet_fk" FOREIGN KEY ("org_id","outlet_id") REFERENCES "public"."pms_outlets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_outlet_items" ADD CONSTRAINT "pms_outlet_items_outlet_fk" FOREIGN KEY ("org_id","outlet_id") REFERENCES "public"."pms_outlets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_outlet_tables" ADD CONSTRAINT "pms_outlet_tables_outlet_fk" FOREIGN KEY ("org_id","outlet_id") REFERENCES "public"."pms_outlets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_outlet_tables" ADD CONSTRAINT "pms_outlet_tables_hall_fk" FOREIGN KEY ("org_id","hall_id") REFERENCES "public"."pms_outlet_halls"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_outlets" ADD CONSTRAINT "pms_outlets_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_table_bookings" ADD CONSTRAINT "pms_table_bookings_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_table_bookings" ADD CONSTRAINT "pms_table_bookings_outlet_fk" FOREIGN KEY ("org_id","outlet_id") REFERENCES "public"."pms_outlets"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_table_bookings" ADD CONSTRAINT "pms_table_bookings_hall_fk" FOREIGN KEY ("org_id","hall_id") REFERENCES "public"."pms_outlet_halls"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_table_bookings" ADD CONSTRAINT "pms_table_bookings_reservation_fk" FOREIGN KEY ("org_id","reservation_id") REFERENCES "public"."pms_reservations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_table_bookings" ADD CONSTRAINT "pms_table_bookings_check_fk" FOREIGN KEY ("org_id","check_id") REFERENCES "public"."pms_checks"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pms_check_lines_org_check_idx" ON "pms_check_lines" USING btree ("org_id","check_id","created_at");--> statement-breakpoint
CREATE INDEX "pms_check_lines_org_kitchen_idx" ON "pms_check_lines" USING btree ("org_id","status","sent_at") WHERE "pms_check_lines"."status" in ('sent', 'ready');--> statement-breakpoint
CREATE UNIQUE INDEX "pms_checks_org_number_key" ON "pms_checks" USING btree ("org_id","number");--> statement-breakpoint
CREATE INDEX "pms_checks_org_property_idx" ON "pms_checks" USING btree ("org_id","property_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_checks_org_table_idx" ON "pms_checks" USING btree ("org_id","table_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_guest_orders_org_key_key" ON "pms_guest_orders" USING btree ("org_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "pms_guest_orders_org_folio_idx" ON "pms_guest_orders" USING btree ("org_id","folio_id");--> statement-breakpoint
CREATE INDEX "pms_outlet_halls_org_outlet_idx" ON "pms_outlet_halls" USING btree ("org_id","outlet_id","sort");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_outlet_items_org_outlet_product_key" ON "pms_outlet_items" USING btree ("org_id","outlet_id","product_id");--> statement-breakpoint
CREATE INDEX "pms_outlet_items_org_product_idx" ON "pms_outlet_items" USING btree ("org_id","product_id");--> statement-breakpoint
CREATE INDEX "pms_outlet_tables_org_hall_idx" ON "pms_outlet_tables" USING btree ("org_id","hall_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_outlet_tables_org_outlet_name_key" ON "pms_outlet_tables" USING btree ("org_id","outlet_id","name") WHERE "pms_outlet_tables"."active";--> statement-breakpoint
CREATE INDEX "pms_outlets_org_property_idx" ON "pms_outlets" USING btree ("org_id","property_id");--> statement-breakpoint
CREATE INDEX "pms_table_bookings_org_outlet_idx" ON "pms_table_bookings" USING btree ("org_id","outlet_id","starts_at");--> statement-breakpoint
CREATE INDEX "pms_table_bookings_org_hall_idx" ON "pms_table_bookings" USING btree ("org_id","hall_id","starts_at");--> statement-breakpoint
CREATE INDEX "pms_table_bookings_org_check_idx" ON "pms_table_bookings" USING btree ("org_id","check_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_outlets');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_outlet_items');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_outlet_halls');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_outlet_tables');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_checks');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_check_lines');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_table_bookings');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_guest_orders');
