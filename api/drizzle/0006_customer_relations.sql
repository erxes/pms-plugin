-- Customers' reservations and stays, as core's customer filter reads them (the
-- manifest's `relations`): "reservations ≥ 2 where status is Checked out", "nights
-- over 10 in total", "last check-in more than a year ago". One row per related
-- record; `record_id` is the core customer: the one who booked a reservation, and
-- each guest of a stay, so only reservations and guests linked to a core
-- customer count.
-- They read as their owner, this plugin's role, so the tables' row level
-- security keeps each to the organisation core is filtering. Choices read as the
-- filter shows them ("Checked in"), and money is in the smallest unit of the
-- reservation's currency.

CREATE VIEW "pms_customer_reservations" AS
SELECT
  r."org_id",
  r."customer_id" AS "record_id",
  p."name" AS "property",
  rt."product_id" AS "room_type",
  rt."name" AS "room_type_name",
  CASE r."status"
    WHEN 'pending' THEN 'Pending'
    WHEN 'confirmed' THEN 'Confirmed'
    WHEN 'checked_in' THEN 'Checked in'
    WHEN 'checked_out' THEN 'Checked out'
    WHEN 'cancelled' THEN 'Cancelled'
    WHEN 'no_show' THEN 'No show'
  END AS "status",
  CASE r."channel"
    WHEN 'direct' THEN 'Direct'
    WHEN 'walk_in' THEN 'Walk-in'
    WHEN 'phone' THEN 'Phone'
    WHEN 'website' THEN 'Website'
    WHEN 'ota' THEN 'OTA'
    WHEN 'agent' THEN 'Agent'
    WHEN 'api' THEN 'API'
  END AS "channel",
  (r."check_out" - r."check_in") AS "nights",
  r."total_amount" AS "total",
  r."currency",
  r."check_in",
  r."created_at" AS "booked_at"
FROM "pms_reservations" r
JOIN "pms_properties" p ON p."org_id" = r."org_id" AND p."id" = r."property_id"
JOIN "pms_room_types" rt ON rt."org_id" = r."org_id" AND rt."id" = r."room_type_id"
WHERE r."customer_id" IS NOT NULL;
--> statement-breakpoint
CREATE VIEW "pms_customer_stays" AS
SELECT
  g."org_id",
  g."customer_id" AS "record_id",
  p."name" AS "property",
  rt."product_id" AS "room_type",
  rt."name" AS "room_type_name",
  CASE r."status"
    WHEN 'pending' THEN 'Pending'
    WHEN 'confirmed' THEN 'Confirmed'
    WHEN 'checked_in' THEN 'Checked in'
    WHEN 'checked_out' THEN 'Checked out'
    WHEN 'cancelled' THEN 'Cancelled'
    WHEN 'no_show' THEN 'No show'
  END AS "status",
  (r."check_out" - r."check_in") AS "nights",
  r."check_in"
FROM "pms_reservation_guests" g
JOIN "pms_reservations" r ON r."org_id" = g."org_id" AND r."id" = g."reservation_id"
JOIN "pms_properties" p ON p."org_id" = r."org_id" AND p."id" = r."property_id"
JOIN "pms_room_types" rt ON rt."org_id" = r."org_id" AND rt."id" = r."room_type_id"
WHERE g."customer_id" IS NOT NULL;
--> statement-breakpoint
-- Core reads them as erxes_core_reader, its role for plugins' views.
GRANT SELECT ON "pms_customer_reservations", "pms_customer_stays" TO erxes_core_reader;
