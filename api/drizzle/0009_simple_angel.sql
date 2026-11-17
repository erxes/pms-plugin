ALTER TABLE "pms_reservation_guests" DROP CONSTRAINT "pms_reservation_guests_guest_fk";
--> statement-breakpoint
DROP INDEX "pms_reservation_guests_org_pair_key";--> statement-breakpoint
DROP INDEX "pms_reservation_guests_org_guest_idx";--> statement-breakpoint
ALTER TABLE "pms_reservation_guests" DROP COLUMN "guest_id";