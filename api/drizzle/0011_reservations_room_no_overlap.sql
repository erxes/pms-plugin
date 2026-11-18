-- Custom SQL migration file, put your code below! --
-- Two reservations that keep a room never share a night in it. Drizzle can't declare EXCLUDE;
-- core creates btree_gist, which compares org_id and room_id with =.
ALTER TABLE "pms_reservations" ADD CONSTRAINT "pms_reservations_room_no_overlap" EXCLUDE USING gist ("org_id" WITH =, "room_id" WITH =, daterange("check_in", "check_out") WITH &&) WHERE ("room_id" IS NOT NULL AND "status" IN ('confirmed', 'checked_in'));
