ALTER TABLE "pms_folio_items" ADD COLUMN "stock_outlet_id" text;--> statement-breakpoint
-- Charges posted before PMS kept stock in core: Accounting moved their goods and still does.
ALTER TABLE "pms_folio_items" ADD COLUMN "keeps_stock" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_folio_items" ALTER COLUMN "keeps_stock" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "pms_outlet_items" ADD COLUMN "goods" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_outlets" ADD COLUMN "branch_id" text;--> statement-breakpoint
ALTER TABLE "pms_outlets" ADD COLUMN "department_id" text;--> statement-breakpoint
ALTER TABLE "pms_services" ADD COLUMN "goods" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_folio_items" ADD CONSTRAINT "pms_folio_items_stock_outlet_fk" FOREIGN KEY ("org_id","stock_outlet_id") REFERENCES "public"."pms_outlets"("org_id","id") ON DELETE no action ON UPDATE no action;