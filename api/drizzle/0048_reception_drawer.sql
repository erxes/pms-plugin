ALTER TABLE "pms_folio_payments" ADD CONSTRAINT "pms_folio_payments_org_id_key" UNIQUE("org_id","id");
--> statement-breakpoint
CREATE TABLE "pms_drawer_movements" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"shift_id" text NOT NULL,
	"phase" text NOT NULL,
	"kind" text NOT NULL,
	"amount" bigint NOT NULL,
	"actor_id" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"payment_id" text,
	"request_id" text,
	"after_count" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pms_drawer_shifts" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"holder_id" text NOT NULL,
	"request_id" text,
	"previous_shift_id" text,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opening_cash" bigint NOT NULL,
	"balance" bigint NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"submitted_at" timestamp with time zone,
	"submitted_by" text,
	"submit_revision" integer,
	"expected_cash" bigint,
	"counted_cash" bigint,
	"note" text DEFAULT '' NOT NULL,
	"variance_reason" text DEFAULT '' NOT NULL,
	"override_reason" text DEFAULT '' NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by" text,
	"accept_revision" integer,
	"accepted_cash" bigint,
	"accepted_expected" bigint,
	"accept_reason" text DEFAULT '' NOT NULL,
	CONSTRAINT "pms_drawer_shifts_org_property_id_key" UNIQUE("org_id","property_id","id")
);
--> statement-breakpoint
CREATE TABLE "pms_folio_refunds" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payment_id" text NOT NULL,
	"idempotency_key" text,
	"amount" bigint NOT NULL,
	"reason" text NOT NULL,
	"actor_id" text NOT NULL,
	"cash_at" text
);
--> statement-breakpoint
ALTER TABLE "pms_drawer_movements" ADD CONSTRAINT "pms_drawer_movements_shift_fk" FOREIGN KEY ("org_id","property_id","shift_id") REFERENCES "public"."pms_drawer_shifts"("org_id","property_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_drawer_movements" ADD CONSTRAINT "pms_drawer_movements_payment_fk" FOREIGN KEY ("org_id","payment_id") REFERENCES "public"."pms_folio_payments"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_drawer_shifts" ADD CONSTRAINT "pms_drawer_shifts_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_drawer_shifts" ADD CONSTRAINT "pms_drawer_shifts_previous_fk" FOREIGN KEY ("org_id","property_id","previous_shift_id") REFERENCES "public"."pms_drawer_shifts"("org_id","property_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pms_folio_refunds" ADD CONSTRAINT "pms_folio_refunds_payment_fk" FOREIGN KEY ("org_id","payment_id") REFERENCES "public"."pms_folio_payments"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pms_drawer_movements_org_shift_idx" ON "pms_drawer_movements" USING btree ("org_id","shift_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_drawer_movements_org_manual_key" ON "pms_drawer_movements" USING btree ("org_id","property_id","request_id") WHERE "pms_drawer_movements"."kind" in ('add', 'remove');--> statement-breakpoint
CREATE UNIQUE INDEX "pms_drawer_movements_org_payment_kind_key" ON "pms_drawer_movements" USING btree ("org_id","payment_id","kind") WHERE "pms_drawer_movements"."kind" in ('receipt', 'correction');--> statement-breakpoint
CREATE UNIQUE INDEX "pms_drawer_shifts_org_current_key" ON "pms_drawer_shifts" USING btree ("org_id","property_id") WHERE "pms_drawer_shifts"."accepted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "pms_drawer_shifts_org_first_request_key" ON "pms_drawer_shifts" USING btree ("org_id","property_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_drawer_shifts_org_previous_key" ON "pms_drawer_shifts" USING btree ("org_id","property_id","previous_shift_id");--> statement-breakpoint
CREATE INDEX "pms_drawer_shifts_org_property_opened_idx" ON "pms_drawer_shifts" USING btree ("org_id","property_id","opened_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_folio_refunds_org_payment_request_key" ON "pms_folio_refunds" USING btree ("org_id","payment_id","idempotency_key");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_drawer_shifts');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_drawer_movements');
--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_folio_refunds');
