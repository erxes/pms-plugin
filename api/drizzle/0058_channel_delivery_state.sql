ALTER TABLE "pms_channel_bookings" ADD COLUMN "previous_applied_ids" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_channel_connections" ADD COLUMN "closeout_alerted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_channel_messages" ADD COLUMN "exhausted" boolean DEFAULT false NOT NULL;