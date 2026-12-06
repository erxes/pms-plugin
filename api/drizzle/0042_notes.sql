CREATE TABLE "pms_notes" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"body" text NOT NULL,
	"important" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"updated_by" text
);
--> statement-breakpoint
CREATE INDEX "pms_notes_org_subject_idx" ON "pms_notes" USING btree ("org_id","subject_type","subject_id");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_notes');--> statement-breakpoint
-- backfill:start
-- Move the old free-text notes into pms_notes: a reservation's and its check-in's on the
-- reservation, a room's on the room, a guest's on the guest. The migration runs in one
-- transaction as the table owner, so it reads and writes every organisation's rows.
ALTER TABLE "pms_notes" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_reservations" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_stays" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_rooms" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_customers" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
INSERT INTO "pms_notes" ("id", "org_id", "property_id", "subject_type", "subject_id", "body", "created_at", "updated_at")
SELECT gen_random_uuid()::text, "org_id", "property_id", 'reservation', "id", btrim("notes"), "updated_at", "updated_at"
FROM "pms_reservations" WHERE btrim("notes") <> ''
UNION ALL
SELECT gen_random_uuid()::text, "org_id", "property_id", 'reservation', "reservation_id", CASE WHEN length(btrim("notes")) <= 4990 THEN 'Check-in: ' || btrim("notes") ELSE btrim("notes") END, "updated_at", "updated_at"
FROM "pms_stays" WHERE btrim("notes") <> ''
UNION ALL
SELECT gen_random_uuid()::text, "org_id", "property_id", 'room', "id", btrim("notes"), "updated_at", "updated_at"
FROM "pms_rooms" WHERE btrim("notes") <> ''
UNION ALL
SELECT gen_random_uuid()::text, "org_id", NULL, 'guest', "customer_id", btrim("notes"), "updated_at", "updated_at"
FROM "pms_customers" WHERE btrim("notes") <> '';--> statement-breakpoint
ALTER TABLE "pms_customers" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_rooms" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_stays" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_reservations" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pms_notes" FORCE ROW LEVEL SECURITY;
-- backfill:end
