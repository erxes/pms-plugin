CREATE TABLE "pms_cash_drawers" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "pms_cash_drawers_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_drawer_movements" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"shift_id" text NOT NULL,
	"kind" text NOT NULL,
	"method" text NOT NULL,
	"amount" bigint NOT NULL,
	"payment_id" text,
	"note" text DEFAULT '' NOT NULL,
	"created_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pms_drawer_shifts" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"drawer_id" text NOT NULL,
	"period_name" text,
	"period_ends_at" timestamp with time zone,
	"holder_id" text NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opening_expected" bigint NOT NULL,
	"opening_counted" bigint NOT NULL,
	"opening_reason" text DEFAULT '' NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" text,
	"closing_expected" bigint,
	"closing_counted" bigint,
	"closing_reason" text DEFAULT '' NOT NULL,
	"left_in_drawer" bigint,
	CONSTRAINT "pms_drawer_shifts_org_id_key" UNIQUE("org_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_shift_periods" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"name" text NOT NULL,
	"starts_at" text NOT NULL,
	"ends_at" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pms_property_settings" ADD COLUMN "cash_shifts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_cash_drawers" ADD CONSTRAINT "pms_cash_drawers_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_drawer_movements" ADD CONSTRAINT "pms_drawer_movements_shift_fk" FOREIGN KEY ("org_id","shift_id") REFERENCES "public"."pms_drawer_shifts"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_drawer_shifts" ADD CONSTRAINT "pms_drawer_shifts_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_drawer_shifts" ADD CONSTRAINT "pms_drawer_shifts_drawer_fk" FOREIGN KEY ("org_id","drawer_id") REFERENCES "public"."pms_cash_drawers"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_shift_periods" ADD CONSTRAINT "pms_shift_periods_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_cash_drawers_org_property_name_key" ON "pms_cash_drawers" USING btree ("org_id","property_id",lower("name"));--> statement-breakpoint
CREATE INDEX "pms_drawer_movements_org_shift_idx" ON "pms_drawer_movements" USING btree ("org_id","shift_id");--> statement-breakpoint
CREATE INDEX "pms_drawer_movements_org_payment_idx" ON "pms_drawer_movements" USING btree ("org_id","payment_id") WHERE "pms_drawer_movements"."payment_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_drawer_shifts_open_drawer_key" ON "pms_drawer_shifts" USING btree ("org_id","drawer_id") WHERE "pms_drawer_shifts"."closed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_drawer_shifts_open_holder_key" ON "pms_drawer_shifts" USING btree ("org_id","holder_id") WHERE "pms_drawer_shifts"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "pms_drawer_shifts_org_property_opened_idx" ON "pms_drawer_shifts" USING btree ("org_id","property_id","opened_at");--> statement-breakpoint
CREATE INDEX "pms_drawer_shifts_org_drawer_opened_idx" ON "pms_drawer_shifts" USING btree ("org_id","drawer_id","opened_at");--> statement-breakpoint
CREATE INDEX "pms_shift_periods_org_property_idx" ON "pms_shift_periods" USING btree ("org_id","property_id","sort");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_cash_drawers');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_shift_periods');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_drawer_shifts');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_drawer_movements');
