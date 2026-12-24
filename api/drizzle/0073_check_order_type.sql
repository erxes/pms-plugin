ALTER TABLE "pms_checks" ADD COLUMN "order_type" text DEFAULT 'dine_in' NOT NULL;--> statement-breakpoint
-- The migration names no organisation, so forced row-level security would hide every check.
ALTER TABLE "pms_checks" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "pms_checks" SET "order_type" = 'room_service' WHERE "room_reservation_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_checks" FORCE ROW LEVEL SECURITY;
