CREATE TABLE "pms_folio_items" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"folio_id" text NOT NULL,
	"kind" text DEFAULT 'service' NOT NULL,
	"description" text NOT NULL,
	"service_date" date NOT NULL,
	"quantity" numeric(14, 3) DEFAULT 1 NOT NULL,
	"unit_price" bigint NOT NULL,
	"tax_amount" bigint DEFAULT 0 NOT NULL,
	"amount" bigint NOT NULL,
	"product_id" text,
	"source_type" text,
	"source_id" text,
	"voided_at" timestamp with time zone,
	"voided_by" text,
	"void_reason" text,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pms_folio_payments" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"folio_id" text NOT NULL,
	"method" text DEFAULT 'invoice' NOT NULL,
	"invoice_id" text,
	"reference" text DEFAULT '' NOT NULL,
	"amount" bigint NOT NULL,
	"paid_amount" bigint DEFAULT 0 NOT NULL,
	"refunded_amount" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pms_folios" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" text NOT NULL,
	"property_id" text NOT NULL,
	"reservation_id" text NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" text,
	CONSTRAINT "pms_folios_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_housekeeping_tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"room_id" text NOT NULL,
	"stay_id" text,
	"type" text DEFAULT 'checkout' NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"assignee_id" text,
	"due_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"inspected_at" timestamp with time zone,
	"inspected_by" text,
	"checklist" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"reopened_count" integer DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_housekeeping_tasks_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_maintenance_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" text NOT NULL,
	"property_id" text NOT NULL,
	"room_id" text,
	"asset" text DEFAULT '' NOT NULL,
	"category" text DEFAULT 'other' NOT NULL,
	"description" text NOT NULL,
	"priority" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"assignee_id" text,
	"planned_start" date,
	"planned_end" date,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"out_of_order" boolean DEFAULT false NOT NULL,
	"resolution" text DEFAULT '' NOT NULL,
	"cost_amount" bigint,
	"cost_reference" text DEFAULT '' NOT NULL,
	"housekeeping_task_id" text,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_maintenance_orders_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_history" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"type" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" text
);
--> statement-breakpoint
CREATE TABLE "pms_properties" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"type" text DEFAULT 'hotel' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"country" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"timezone" text NOT NULL,
	"currency" text NOT NULL,
	"amenities" text[] DEFAULT '{}' NOT NULL,
	"policies" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"archived_at" timestamp with time zone,
	"hold_minutes" integer,
	"check_in_time" text,
	"check_out_time" text,
	"tax_percent" numeric(5, 2),
	"tax_included" boolean,
	"require_inspection" boolean,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_properties_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_room_blocks" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"room_id" text NOT NULL,
	"kind" text DEFAULT 'out_of_order' NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date,
	"reason" text DEFAULT '' NOT NULL,
	"maintenance_order_id" text,
	"released_at" timestamp with time zone,
	"released_by" text,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pms_room_types" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"base_occupancy" integer DEFAULT 2 NOT NULL,
	"max_adults" integer DEFAULT 2 NOT NULL,
	"max_children" integer DEFAULT 0 NOT NULL,
	"max_occupancy" integer DEFAULT 2 NOT NULL,
	"bed_configuration" text DEFAULT '' NOT NULL,
	"amenities" text[] DEFAULT '{}' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	CONSTRAINT "pms_room_types_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_rooms" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"room_type_id" text NOT NULL,
	"number" text NOT NULL,
	"building" text DEFAULT '' NOT NULL,
	"floor" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'vacant_clean' NOT NULL,
	"sellable" boolean DEFAULT true NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	CONSTRAINT "pms_rooms_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reservation_prefix" text DEFAULT 'RS' NOT NULL,
	"folio_prefix" text DEFAULT 'FO' NOT NULL,
	"maintenance_prefix" text DEFAULT 'MO' NOT NULL,
	"next_reservation_number" integer DEFAULT 1 NOT NULL,
	"next_folio_number" integer DEFAULT 1 NOT NULL,
	"next_maintenance_number" integer DEFAULT 1 NOT NULL,
	"hold_minutes" integer DEFAULT 30 NOT NULL,
	"check_in_time" text DEFAULT '14:00' NOT NULL,
	"check_out_time" text DEFAULT '12:00' NOT NULL,
	"tax_percent" numeric(5, 2) DEFAULT 0 NOT NULL,
	"tax_included" boolean DEFAULT true NOT NULL,
	"require_inspection" boolean DEFAULT false NOT NULL,
	"settle_at_check_out" boolean DEFAULT true NOT NULL,
	"no_show_charge" text DEFAULT 'first_night' NOT NULL,
	"occupancy_base" text DEFAULT 'sellable' NOT NULL,
	"cancellation_policy" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pms_rate_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"meal_plan" text DEFAULT 'room_only' NOT NULL,
	"min_stay" integer DEFAULT 1 NOT NULL,
	"max_stay" integer,
	"deposit_percent" integer DEFAULT 0 NOT NULL,
	"cancellation_policy" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"parent_id" text,
	"adjust_percent" numeric(5, 2) DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_rate_plans_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_rates" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rate_plan_id" text NOT NULL,
	"room_type_id" text NOT NULL,
	"amount" bigint NOT NULL,
	"extra_adult" bigint DEFAULT 0 NOT NULL,
	"extra_child" bigint DEFAULT 0 NOT NULL,
	"date_from" date,
	"date_to" date,
	"days_of_week" integer[]
);
--> statement-breakpoint
CREATE TABLE "pms_guests" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"customer_id" text,
	"first_name" text NOT NULL,
	"last_name" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"nationality" text DEFAULT '' NOT NULL,
	"document_type" text DEFAULT '' NOT NULL,
	"document_number" text DEFAULT '' NOT NULL,
	"birth_date" date,
	"preferences" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_guests_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_holds" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"room_type_id" text NOT NULL,
	"check_in" date NOT NULL,
	"check_out" date NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"reservation_id" text,
	"external_reference" text,
	"idempotency_key" text,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_holds_dates_check" CHECK ("pms_holds"."check_out" > "pms_holds"."check_in")
);
--> statement-breakpoint
CREATE TABLE "pms_reservation_guests" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reservation_id" text NOT NULL,
	"guest_id" text NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pms_reservations" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" text NOT NULL,
	"property_id" text NOT NULL,
	"room_type_id" text NOT NULL,
	"room_id" text,
	"rate_plan_id" text NOT NULL,
	"group_id" text,
	"group_name" text DEFAULT '' NOT NULL,
	"channel" text DEFAULT 'direct' NOT NULL,
	"customer_id" text,
	"contact_name" text DEFAULT '' NOT NULL,
	"contact_email" text DEFAULT '' NOT NULL,
	"contact_phone" text DEFAULT '' NOT NULL,
	"check_in" date NOT NULL,
	"check_out" date NOT NULL,
	"adults" integer DEFAULT 1 NOT NULL,
	"children" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"held_until" timestamp with time zone,
	"currency" text NOT NULL,
	"price" jsonb NOT NULL,
	"total_amount" bigint NOT NULL,
	"deposit_amount" bigint DEFAULT 0 NOT NULL,
	"cancellation_policy" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"special_requests" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"external_reference" text,
	"idempotency_key" text,
	"confirmed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_reservations_org_id_key" UNIQUE("org_id","id"),
	CONSTRAINT "pms_reservations_dates_check" CHECK ("pms_reservations"."check_out" > "pms_reservations"."check_in")
);
--> statement-breakpoint
CREATE TABLE "pms_stay_rooms" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stay_id" text NOT NULL,
	"room_id" text NOT NULL,
	"from_at" timestamp with time zone DEFAULT now() NOT NULL,
	"to_at" timestamp with time zone,
	"reason" text DEFAULT '' NOT NULL,
	"moved_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pms_stays" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reservation_id" text NOT NULL,
	"property_id" text NOT NULL,
	"room_id" text NOT NULL,
	"status" text DEFAULT 'in_house' NOT NULL,
	"checked_in_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_out_at" timestamp with time zone,
	"checked_in_by" text NOT NULL,
	"checked_out_by" text,
	"id_verified" boolean DEFAULT false NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	CONSTRAINT "pms_stays_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
ALTER TABLE "pms_folio_items" ADD CONSTRAINT "pms_folio_items_folio_fk" FOREIGN KEY ("org_id","folio_id") REFERENCES "public"."pms_folios"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_folio_payments" ADD CONSTRAINT "pms_folio_payments_folio_fk" FOREIGN KEY ("org_id","folio_id") REFERENCES "public"."pms_folios"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_folios" ADD CONSTRAINT "pms_folios_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_folios" ADD CONSTRAINT "pms_folios_reservation_fk" FOREIGN KEY ("org_id","reservation_id") REFERENCES "public"."pms_reservations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_housekeeping_tasks" ADD CONSTRAINT "pms_housekeeping_tasks_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_housekeeping_tasks" ADD CONSTRAINT "pms_housekeeping_tasks_room_fk" FOREIGN KEY ("org_id","room_id") REFERENCES "public"."pms_rooms"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_maintenance_orders" ADD CONSTRAINT "pms_maintenance_orders_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_maintenance_orders" ADD CONSTRAINT "pms_maintenance_orders_room_fk" FOREIGN KEY ("org_id","room_id") REFERENCES "public"."pms_rooms"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_room_blocks" ADD CONSTRAINT "pms_room_blocks_room_fk" FOREIGN KEY ("org_id","room_id") REFERENCES "public"."pms_rooms"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_room_types" ADD CONSTRAINT "pms_room_types_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_rooms" ADD CONSTRAINT "pms_rooms_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_rooms" ADD CONSTRAINT "pms_rooms_room_type_fk" FOREIGN KEY ("org_id","room_type_id") REFERENCES "public"."pms_room_types"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_rate_plans" ADD CONSTRAINT "pms_rate_plans_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_rate_plans" ADD CONSTRAINT "pms_rate_plans_parent_fk" FOREIGN KEY ("org_id","parent_id") REFERENCES "public"."pms_rate_plans"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_rates" ADD CONSTRAINT "pms_rates_rate_plan_fk" FOREIGN KEY ("org_id","rate_plan_id") REFERENCES "public"."pms_rate_plans"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_rates" ADD CONSTRAINT "pms_rates_room_type_fk" FOREIGN KEY ("org_id","room_type_id") REFERENCES "public"."pms_room_types"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_holds" ADD CONSTRAINT "pms_holds_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_holds" ADD CONSTRAINT "pms_holds_room_type_fk" FOREIGN KEY ("org_id","room_type_id") REFERENCES "public"."pms_room_types"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_reservation_guests" ADD CONSTRAINT "pms_reservation_guests_reservation_fk" FOREIGN KEY ("org_id","reservation_id") REFERENCES "public"."pms_reservations"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_reservation_guests" ADD CONSTRAINT "pms_reservation_guests_guest_fk" FOREIGN KEY ("org_id","guest_id") REFERENCES "public"."pms_guests"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_reservations" ADD CONSTRAINT "pms_reservations_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_reservations" ADD CONSTRAINT "pms_reservations_room_type_fk" FOREIGN KEY ("org_id","room_type_id") REFERENCES "public"."pms_room_types"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_reservations" ADD CONSTRAINT "pms_reservations_room_fk" FOREIGN KEY ("org_id","room_id") REFERENCES "public"."pms_rooms"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_reservations" ADD CONSTRAINT "pms_reservations_rate_plan_fk" FOREIGN KEY ("org_id","rate_plan_id") REFERENCES "public"."pms_rate_plans"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_stay_rooms" ADD CONSTRAINT "pms_stay_rooms_stay_fk" FOREIGN KEY ("org_id","stay_id") REFERENCES "public"."pms_stays"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_stay_rooms" ADD CONSTRAINT "pms_stay_rooms_room_fk" FOREIGN KEY ("org_id","room_id") REFERENCES "public"."pms_rooms"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_stays" ADD CONSTRAINT "pms_stays_reservation_fk" FOREIGN KEY ("org_id","reservation_id") REFERENCES "public"."pms_reservations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_stays" ADD CONSTRAINT "pms_stays_room_fk" FOREIGN KEY ("org_id","room_id") REFERENCES "public"."pms_rooms"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pms_folio_items_org_folio_idx" ON "pms_folio_items" USING btree ("org_id","folio_id","service_date");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_folio_items_org_source_key" ON "pms_folio_items" USING btree ("org_id","source_type","source_id") WHERE "pms_folio_items"."source_type" is not null and "pms_folio_items"."source_id" is not null and "pms_folio_items"."voided_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_folio_payments_org_invoice_key" ON "pms_folio_payments" USING btree ("org_id","invoice_id") WHERE "pms_folio_payments"."invoice_id" is not null;--> statement-breakpoint
CREATE INDEX "pms_folio_payments_org_folio_idx" ON "pms_folio_payments" USING btree ("org_id","folio_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_folios_org_number_key" ON "pms_folios" USING btree ("org_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_folios_org_reservation_key" ON "pms_folios" USING btree ("org_id","reservation_id");--> statement-breakpoint
CREATE INDEX "pms_folios_org_property_idx" ON "pms_folios" USING btree ("org_id","property_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_housekeeping_tasks_org_property_idx" ON "pms_housekeeping_tasks" USING btree ("org_id","property_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_housekeeping_tasks_org_room_idx" ON "pms_housekeeping_tasks" USING btree ("org_id","room_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_maintenance_orders_org_number_key" ON "pms_maintenance_orders" USING btree ("org_id","number");--> statement-breakpoint
CREATE INDEX "pms_maintenance_orders_org_property_idx" ON "pms_maintenance_orders" USING btree ("org_id","property_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_maintenance_orders_org_room_idx" ON "pms_maintenance_orders" USING btree ("org_id","room_id");--> statement-breakpoint
CREATE INDEX "pms_history_org_entity_idx" ON "pms_history" USING btree ("org_id","entity_type","entity_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "pms_properties_org_code_key" ON "pms_properties" USING btree ("org_id",lower("code"));--> statement-breakpoint
CREATE INDEX "pms_properties_org_created_idx" ON "pms_properties" USING btree ("org_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_room_blocks_org_room_idx" ON "pms_room_blocks" USING btree ("org_id","room_id","from_date");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_room_types_org_property_code_key" ON "pms_room_types" USING btree ("org_id","property_id",lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "pms_rooms_org_property_number_key" ON "pms_rooms" USING btree ("org_id","property_id",lower("number"));--> statement-breakpoint
CREATE INDEX "pms_rooms_org_type_idx" ON "pms_rooms" USING btree ("org_id","room_type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_settings_org_key" ON "pms_settings" USING btree ("org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_rate_plans_org_property_code_key" ON "pms_rate_plans" USING btree ("org_id","property_id",lower("code"));--> statement-breakpoint
CREATE INDEX "pms_rates_org_plan_type_idx" ON "pms_rates" USING btree ("org_id","rate_plan_id","room_type_id");--> statement-breakpoint
CREATE INDEX "pms_guests_org_created_idx" ON "pms_guests" USING btree ("org_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_guests_org_customer_idx" ON "pms_guests" USING btree ("org_id","customer_id");--> statement-breakpoint
CREATE INDEX "pms_holds_org_type_idx" ON "pms_holds" USING btree ("org_id","room_type_id","status","check_in");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_holds_org_idempotency_key" ON "pms_holds" USING btree ("org_id","idempotency_key") WHERE "pms_holds"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_reservation_guests_org_pair_key" ON "pms_reservation_guests" USING btree ("org_id","reservation_id","guest_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_reservation_guests_org_primary_key" ON "pms_reservation_guests" USING btree ("org_id","reservation_id") WHERE "pms_reservation_guests"."is_primary";--> statement-breakpoint
CREATE INDEX "pms_reservation_guests_org_guest_idx" ON "pms_reservation_guests" USING btree ("org_id","guest_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_reservations_org_number_key" ON "pms_reservations" USING btree ("org_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_reservations_org_idempotency_key" ON "pms_reservations" USING btree ("org_id","idempotency_key") WHERE "pms_reservations"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "pms_reservations_org_created_idx" ON "pms_reservations" USING btree ("org_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_reservations_org_property_dates_idx" ON "pms_reservations" USING btree ("org_id","property_id","check_in","check_out");--> statement-breakpoint
CREATE INDEX "pms_reservations_org_room_idx" ON "pms_reservations" USING btree ("org_id","room_id","check_in");--> statement-breakpoint
CREATE INDEX "pms_reservations_org_customer_idx" ON "pms_reservations" USING btree ("org_id","customer_id");--> statement-breakpoint
CREATE INDEX "pms_reservations_org_group_idx" ON "pms_reservations" USING btree ("org_id","group_id");--> statement-breakpoint
CREATE INDEX "pms_stay_rooms_org_stay_idx" ON "pms_stay_rooms" USING btree ("org_id","stay_id","from_at");--> statement-breakpoint
CREATE INDEX "pms_stay_rooms_org_room_idx" ON "pms_stay_rooms" USING btree ("org_id","room_id","from_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_stays_org_reservation_key" ON "pms_stays" USING btree ("org_id","reservation_id");--> statement-breakpoint
CREATE INDEX "pms_stays_org_property_status_idx" ON "pms_stays" USING btree ("org_id","property_id","status");--> statement-breakpoint
CREATE INDEX "pms_stays_org_room_idx" ON "pms_stays" USING btree ("org_id","room_id","status");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_settings');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_properties');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_room_types');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_rooms');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_room_blocks');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_history');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_rate_plans');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_rates');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_holds');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_guests');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_reservations');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_reservation_guests');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_stays');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_stay_rooms');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_housekeeping_tasks');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_maintenance_orders');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_folios');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_folio_items');--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_folio_payments');