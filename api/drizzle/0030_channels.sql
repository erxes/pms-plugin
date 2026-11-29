CREATE TABLE "pms_channel_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"adapter" text NOT NULL,
	"environment" text NOT NULL,
	"secret_id" text NOT NULL,
	"hint" text NOT NULL,
	"verified_at" timestamp with time zone NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_channel_accounts_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_channel_ari" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"connection_id" text NOT NULL,
	"kind" text NOT NULL,
	"external_id" text NOT NULL,
	"night" date NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pms_channel_bookings" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"connection_id" text NOT NULL,
	"external_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"revised_at" timestamp with time zone NOT NULL,
	"ota" text NOT NULL,
	"ota_reference" text NOT NULL,
	"status" text NOT NULL,
	"state" text DEFAULT 'received' NOT NULL,
	"issue" jsonb,
	"booking" jsonb NOT NULL,
	"raw" jsonb,
	"customer_id" text,
	"applied_at" timestamp with time zone,
	CONSTRAINT "pms_channel_bookings_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_channel_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"account_id" text NOT NULL,
	"external_id" text NOT NULL,
	"status" text DEFAULT 'mapping' NOT NULL,
	"channels" text[] DEFAULT '{}' NOT NULL,
	"inbound_token_hash" text NOT NULL,
	"webhook_id" text,
	"synced_at" timestamp with time zone,
	"full_sync_at" timestamp with time zone,
	"pulled_at" timestamp with time zone,
	"error_since" timestamp with time zone,
	"last_error" text,
	"activated_at" timestamp with time zone,
	"activated_by" text,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_channel_connections_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_channel_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"connection_id" text NOT NULL,
	"direction" text NOT NULL,
	"kind" text NOT NULL,
	"result" text NOT NULL,
	"http_status" integer,
	"summary" text DEFAULT '' NOT NULL,
	"error" text,
	"cells" integer DEFAULT 0 NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"payload" jsonb
);
--> statement-breakpoint
CREATE TABLE "pms_channel_rate_maps" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"connection_id" text NOT NULL,
	"room_type_id" text NOT NULL,
	"rate_plan_id" text NOT NULL,
	"external_id" text NOT NULL,
	"external_name" text DEFAULT '' NOT NULL,
	"markup_percent" numeric(5, 2) DEFAULT 0 NOT NULL,
	CONSTRAINT "pms_channel_rate_maps_markup_check" CHECK ("pms_channel_rate_maps"."markup_percent" > -100 and "pms_channel_rate_maps"."markup_percent" <= 300)
);
--> statement-breakpoint
CREATE TABLE "pms_channel_room_maps" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"connection_id" text NOT NULL,
	"room_type_id" text NOT NULL,
	"external_id" text NOT NULL,
	"external_name" text DEFAULT '' NOT NULL,
	"hold_back" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "pms_channel_room_maps_hold_back_check" CHECK ("pms_channel_room_maps"."hold_back" >= 0)
);
--> statement-breakpoint
CREATE TABLE "pms_rate_restrictions" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"rate_plan_id" text,
	"room_type_id" text,
	"applies_to" text DEFAULT 'everywhere' NOT NULL,
	"date_from" date NOT NULL,
	"date_to" date NOT NULL,
	"days_of_week" integer[],
	"stop_sell" boolean DEFAULT false NOT NULL,
	"closed_to_arrival" boolean DEFAULT false NOT NULL,
	"closed_to_departure" boolean DEFAULT false NOT NULL,
	"min_stay" integer,
	"max_stay" integer,
	"created_by" text,
	CONSTRAINT "pms_rate_restrictions_dates_check" CHECK ("pms_rate_restrictions"."date_to" >= "pms_rate_restrictions"."date_from"),
	CONSTRAINT "pms_rate_restrictions_stay_check" CHECK (("pms_rate_restrictions"."min_stay" is null or "pms_rate_restrictions"."min_stay" >= 1) and ("pms_rate_restrictions"."max_stay" is null or "pms_rate_restrictions"."max_stay" >= coalesce("pms_rate_restrictions"."min_stay", 1))),
	CONSTRAINT "pms_rate_restrictions_rule_check" CHECK ("pms_rate_restrictions"."stop_sell" or "pms_rate_restrictions"."closed_to_arrival" or "pms_rate_restrictions"."closed_to_departure" or "pms_rate_restrictions"."min_stay" is not null or "pms_rate_restrictions"."max_stay" is not null)
);
--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "region" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "postal_code" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "latitude" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "longitude" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "star_rating" integer;--> statement-breakpoint
ALTER TABLE "pms_room_types" ADD COLUMN "size_sqm" integer;--> statement-breakpoint
ALTER TABLE "pms_reservations" ADD COLUMN "channel_booking_id" text;--> statement-breakpoint
ALTER TABLE "pms_channel_ari" ADD CONSTRAINT "pms_channel_ari_connection_fk" FOREIGN KEY ("org_id","connection_id") REFERENCES "public"."pms_channel_connections"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_channel_bookings" ADD CONSTRAINT "pms_channel_bookings_connection_fk" FOREIGN KEY ("org_id","connection_id") REFERENCES "public"."pms_channel_connections"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_channel_connections" ADD CONSTRAINT "pms_channel_connections_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_channel_connections" ADD CONSTRAINT "pms_channel_connections_account_fk" FOREIGN KEY ("org_id","account_id") REFERENCES "public"."pms_channel_accounts"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_channel_messages" ADD CONSTRAINT "pms_channel_messages_connection_fk" FOREIGN KEY ("org_id","connection_id") REFERENCES "public"."pms_channel_connections"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_channel_rate_maps" ADD CONSTRAINT "pms_channel_rate_maps_connection_fk" FOREIGN KEY ("org_id","connection_id") REFERENCES "public"."pms_channel_connections"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_channel_rate_maps" ADD CONSTRAINT "pms_channel_rate_maps_room_type_fk" FOREIGN KEY ("org_id","room_type_id") REFERENCES "public"."pms_room_types"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_channel_rate_maps" ADD CONSTRAINT "pms_channel_rate_maps_rate_plan_fk" FOREIGN KEY ("org_id","rate_plan_id") REFERENCES "public"."pms_rate_plans"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_channel_room_maps" ADD CONSTRAINT "pms_channel_room_maps_connection_fk" FOREIGN KEY ("org_id","connection_id") REFERENCES "public"."pms_channel_connections"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_channel_room_maps" ADD CONSTRAINT "pms_channel_room_maps_room_type_fk" FOREIGN KEY ("org_id","room_type_id") REFERENCES "public"."pms_room_types"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_rate_restrictions" ADD CONSTRAINT "pms_rate_restrictions_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_rate_restrictions" ADD CONSTRAINT "pms_rate_restrictions_rate_plan_fk" FOREIGN KEY ("org_id","rate_plan_id") REFERENCES "public"."pms_rate_plans"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_rate_restrictions" ADD CONSTRAINT "pms_rate_restrictions_room_type_fk" FOREIGN KEY ("org_id","room_type_id") REFERENCES "public"."pms_room_types"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_channel_accounts_org_adapter_key" ON "pms_channel_accounts" USING btree ("org_id","adapter");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_channel_ari_org_connection_cell_key" ON "pms_channel_ari" USING btree ("org_id","connection_id","kind","external_id","night");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_channel_bookings_org_connection_external_key" ON "pms_channel_bookings" USING btree ("org_id","connection_id","external_id");--> statement-breakpoint
CREATE INDEX "pms_channel_bookings_org_created_idx" ON "pms_channel_bookings" USING btree ("org_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_channel_bookings_org_state_idx" ON "pms_channel_bookings" USING btree ("org_id","state");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_channel_connections_org_property_account_key" ON "pms_channel_connections" USING btree ("org_id","property_id","account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_channel_connections_org_account_external_key" ON "pms_channel_connections" USING btree ("org_id","account_id","external_id");--> statement-breakpoint
CREATE INDEX "pms_channel_messages_org_connection_created_idx" ON "pms_channel_messages" USING btree ("org_id","connection_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_channel_messages_org_created_idx" ON "pms_channel_messages" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_channel_rate_maps_org_connection_plan_key" ON "pms_channel_rate_maps" USING btree ("org_id","connection_id","room_type_id","rate_plan_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_channel_rate_maps_org_connection_external_key" ON "pms_channel_rate_maps" USING btree ("org_id","connection_id","external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_channel_room_maps_org_connection_room_type_key" ON "pms_channel_room_maps" USING btree ("org_id","connection_id","room_type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_channel_room_maps_org_connection_external_key" ON "pms_channel_room_maps" USING btree ("org_id","connection_id","external_id");--> statement-breakpoint
CREATE INDEX "pms_rate_restrictions_org_property_dates_idx" ON "pms_rate_restrictions" USING btree ("org_id","property_id","date_from","date_to");--> statement-breakpoint
ALTER TABLE "pms_reservations" ADD CONSTRAINT "pms_reservations_channel_booking_fk" FOREIGN KEY ("org_id","channel_booking_id") REFERENCES "public"."pms_channel_bookings"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pms_reservations_org_channel_booking_idx" ON "pms_reservations" USING btree ("org_id","channel_booking_id") WHERE "pms_reservations"."channel_booking_id" is not null;--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_channel_accounts');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_channel_connections');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_channel_room_maps');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_channel_rate_maps');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_channel_bookings');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_channel_ari');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_channel_messages');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_rate_restrictions');
