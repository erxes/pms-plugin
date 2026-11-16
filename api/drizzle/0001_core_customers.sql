CREATE TABLE "pms_customers" (
	"org_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"phone" text,
	"email" text,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"nationality" text DEFAULT '' NOT NULL,
	"document_type" text DEFAULT '' NOT NULL,
	"document_number" text DEFAULT '' NOT NULL,
	"birth_date" date,
	"preferences" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pms_customers_pkey" PRIMARY KEY("org_id","customer_id")
);
--> statement-breakpoint
ALTER TABLE "pms_reservation_guests" ALTER COLUMN "guest_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_room_types" ADD COLUMN "product_id" text;--> statement-breakpoint
ALTER TABLE "pms_room_types" ADD COLUMN "synced_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_reservation_guests" ADD COLUMN "customer_id" text;--> statement-breakpoint
CREATE INDEX "pms_customers_org_created_idx" ON "pms_customers" USING btree ("org_id","created_at" DESC NULLS LAST,"customer_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "pms_customers_org_phone_idx" ON "pms_customers" USING btree ("org_id","phone");--> statement-breakpoint
ALTER TABLE "pms_reservation_guests" ADD CONSTRAINT "pms_reservation_guests_customer_fk" FOREIGN KEY ("org_id","customer_id") REFERENCES "public"."pms_customers"("org_id","customer_id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "pms_room_types_org_product_idx" ON "pms_room_types" USING btree ("org_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pms_reservation_guests_org_customer_key" ON "pms_reservation_guests" USING btree ("org_id","reservation_id","customer_id");--> statement-breakpoint
CREATE INDEX "pms_reservation_guests_org_customer_idx" ON "pms_reservation_guests" USING btree ("org_id","customer_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_customers');
