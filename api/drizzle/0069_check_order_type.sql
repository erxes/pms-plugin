ALTER TABLE "pms_checks" ADD COLUMN "order_type" text DEFAULT 'dine_in' NOT NULL;--> statement-breakpoint
UPDATE "pms_checks" SET "order_type" = 'room_service' WHERE "room_reservation_id" IS NOT NULL;
