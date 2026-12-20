ALTER TABLE "pms_check_lines" ADD COLUMN "served_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pms_checks" ADD COLUMN "room_reservation_id" text;--> statement-breakpoint
ALTER TABLE "pms_checks" ADD CONSTRAINT "pms_checks_room_reservation_fk" FOREIGN KEY ("org_id","room_reservation_id") REFERENCES "public"."pms_reservations"("org_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pms_check_lines_org_served_idx" ON "pms_check_lines" USING btree ("org_id","served_at") WHERE "pms_check_lines"."served_at" is not null;