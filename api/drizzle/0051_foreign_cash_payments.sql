ALTER TABLE "pms_folio_payments" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "pms_folio_payments" ADD COLUMN "foreign_amount" bigint;--> statement-breakpoint
ALTER TABLE "pms_folio_payments" ADD COLUMN "foreign_refunded" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_folio_payments" ADD COLUMN "rate" numeric(18, 6);--> statement-breakpoint
ALTER TABLE "pms_folio_payments" ADD COLUMN "change_given" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_drawer_movements" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "pms_folio_payments" ADD CONSTRAINT "pms_folio_payments_foreign_check" CHECK (("pms_folio_payments"."currency" is null and "pms_folio_payments"."foreign_amount" is null and "pms_folio_payments"."rate" is null and "pms_folio_payments"."change_given" = 0) or ("pms_folio_payments"."currency" is not null and "pms_folio_payments"."foreign_amount" > 0 and "pms_folio_payments"."rate" > 0 and "pms_folio_payments"."method" = 'cash'));