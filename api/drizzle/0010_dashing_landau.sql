DROP TABLE "pms_history" CASCADE;--> statement-breakpoint
DROP TABLE "pms_guests" CASCADE;--> statement-breakpoint
ALTER TABLE "pms_customers" DROP COLUMN "birth_date";--> statement-breakpoint
ALTER TABLE "pms_reservations" DROP COLUMN "contact_name";--> statement-breakpoint
ALTER TABLE "pms_reservations" DROP COLUMN "contact_email";--> statement-breakpoint
ALTER TABLE "pms_reservations" DROP COLUMN "contact_phone";