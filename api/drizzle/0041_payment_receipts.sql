ALTER TABLE "pms_folio_payments" ADD COLUMN "receipt_group_id" text;--> statement-breakpoint
-- Each existing payment is its own group; the migrating role sees every organisation's rows.
ALTER TABLE "pms_folio_payments" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "pms_folio_payments" SET "receipt_group_id" = "id";--> statement-breakpoint
ALTER TABLE "pms_folio_payments" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_folio_payments" ALTER COLUMN "receipt_group_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_folio_payments" ADD COLUMN "receipt_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pms_folio_payments" ADD COLUMN "receipt_invoice_id" text;--> statement-breakpoint
ALTER TABLE "pms_folio_payments" ADD COLUMN "receipt_error" text;--> statement-breakpoint
CREATE INDEX "pms_folio_payments_receipt_group_idx" ON "pms_folio_payments" USING btree ("org_id","receipt_group_id");