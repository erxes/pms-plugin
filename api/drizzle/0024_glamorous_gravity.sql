ALTER TABLE "pms_properties" ADD COLUMN "payment_gateway_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_properties" ADD COLUMN "ebarimt_id" text;