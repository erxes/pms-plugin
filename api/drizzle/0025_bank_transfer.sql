ALTER TABLE "pms_properties" ADD COLUMN "bank_transfer_on" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "bank_code" text;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "bank_account_number" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "bank_recipient" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_website_bookings" ADD COLUMN "pay_by" text DEFAULT 'online' NOT NULL;