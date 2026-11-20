ALTER TABLE "pms_room_blocks" ADD COLUMN "announced_at" timestamp with time zone;--> statement-breakpoint
-- Blocks that began before this column existed were announced, or are too old to announce now.
UPDATE "pms_room_blocks" SET "announced_at" = "created_at" WHERE "from_date" <= current_date + 1;--> statement-breakpoint
-- Blocks whose dates ran out long ago are closed as they stand: their rooms have been sold since.
UPDATE "pms_room_blocks" SET "released_at" = now() WHERE "released_at" IS NULL AND "to_date" IS NOT NULL AND "to_date" < current_date;
