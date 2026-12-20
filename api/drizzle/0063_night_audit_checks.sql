CREATE TABLE "pms_day_close_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text NOT NULL,
	"day" date NOT NULL,
	"attempted_by" text,
	"closed" boolean NOT NULL,
	"reasons" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pms_approvals" DROP CONSTRAINT "pms_approvals_amount_check";--> statement-breakpoint
ALTER TABLE "pms_day_closes" ADD COLUMN "exceptions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "pms_day_closes" ADD COLUMN "reconciliation" jsonb;--> statement-breakpoint
ALTER TABLE "pms_day_closes" ADD COLUMN "reopen_approved_by" text;--> statement-breakpoint
ALTER TABLE "pms_rate_plans" ADD COLUMN "no_show_charge" text;--> statement-breakpoint
ALTER TABLE "pms_day_close_attempts" ADD CONSTRAINT "pms_day_close_attempts_property_fk" FOREIGN KEY ("org_id","property_id") REFERENCES "public"."pms_properties"("org_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pms_day_close_attempts_org_property_day_idx" ON "pms_day_close_attempts" USING btree ("org_id","property_id","day","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "pms_approvals" ADD CONSTRAINT "pms_approvals_amount_check" CHECK ("pms_approvals"."amount" > 0 or ("pms_approvals"."kind" = 'day_reopen' and "pms_approvals"."amount" = 0));

--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_day_close_attempts');
--> statement-breakpoint
-- The audit log also keeps channel bookings, day closes, approvals, restaurant checks, cash
-- shifts and who works in which property. Their property comes through the check, the shift or
-- the channel connection when the row has none of its own.
CREATE OR REPLACE FUNCTION pms_audit_row() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_org text := nullif(current_setting('app.org_id', true), '');
  v_old jsonb := CASE WHEN TG_OP = 'INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP = 'DELETE' THEN '{}'::jsonb ELSE to_jsonb(NEW) END;
  v_row jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  v_skip text[] := ARRAY['id', 'org_id', 'created_at', 'updated_at'] || coalesce(TG_ARGV[1:], ARRAY[]::text[]);
  v_changes jsonb;
  v_property text;
BEGIN
  IF v_org IS NULL THEN
    RETURN OLD;
  END IF;

  SELECT jsonb_object_agg(key, CASE TG_OP
      WHEN 'INSERT' THEN jsonb_build_object('to', v_new -> key)
      WHEN 'DELETE' THEN jsonb_build_object('from', v_old -> key)
      ELSE jsonb_build_object('from', v_old -> key, 'to', v_new -> key)
    END)
  INTO v_changes
  FROM jsonb_object_keys(v_old || v_new) AS key
  WHERE key <> ALL (v_skip)
    AND (v_old -> key) IS DISTINCT FROM (v_new -> key);

  IF TG_OP = 'UPDATE' AND v_changes IS NULL THEN
    RETURN NULL;
  END IF;

  v_property := coalesce(
    v_row ->> 'property_id',
    CASE WHEN TG_TABLE_NAME = 'pms_properties' THEN v_row ->> 'id' END
  );

  IF v_property IS NULL AND v_row ? 'folio_id' THEN
    SELECT property_id INTO v_property FROM pms_folios WHERE id = v_row ->> 'folio_id';
  END IF;

  IF v_property IS NULL AND v_row ? 'rate_plan_id' THEN
    SELECT property_id INTO v_property FROM pms_rate_plans WHERE id = v_row ->> 'rate_plan_id';
  END IF;

  IF v_property IS NULL AND v_row ? 'check_id' THEN
    SELECT property_id INTO v_property FROM pms_checks WHERE id = v_row ->> 'check_id';
  END IF;

  IF v_property IS NULL AND v_row ? 'shift_id' THEN
    SELECT property_id INTO v_property FROM pms_drawer_shifts WHERE id = v_row ->> 'shift_id';
  END IF;

  IF v_property IS NULL AND v_row ? 'connection_id' THEN
    SELECT property_id INTO v_property FROM pms_channel_connections WHERE id = v_row ->> 'connection_id';
  END IF;

  IF v_property IS NULL AND TG_TABLE_NAME = 'pms_reservation_guests' THEN
    SELECT property_id INTO v_property FROM pms_reservations WHERE id = v_row ->> 'reservation_id';
  END IF;

  -- An FK cascade can run after the parent has disappeared. Its BEFORE DELETE
  -- entry is already visible to the child in this transaction.
  IF v_property IS NULL AND TG_OP = 'DELETE' THEN
    SELECT property_id INTO v_property FROM pms_audit_log
    WHERE org_id = v_org AND action = 'deleted'
      AND record_type = CASE WHEN v_row ? 'folio_id' THEN 'folio'
        WHEN v_row ? 'rate_plan_id' THEN 'rate_plan' WHEN v_row ? 'check_id' THEN 'check'
        WHEN v_row ? 'shift_id' THEN 'shift' ELSE 'reservation' END
      AND record_id = coalesce(
        v_row ->> 'folio_id', v_row ->> 'rate_plan_id', v_row ->> 'check_id', v_row ->> 'shift_id',
        v_row ->> 'reservation_id'
      )
    ORDER BY created_at DESC LIMIT 1;
  END IF;

  INSERT INTO pms_audit_log (
    id, org_id, created_at, updated_at, property_id, record_type, record_id, action, actor_id, source, changes
  ) VALUES (
    gen_random_uuid()::text, v_row ->> 'org_id', clock_timestamp(), clock_timestamp(), v_property,
    TG_ARGV[0], v_row ->> 'id',
    CASE TG_OP WHEN 'INSERT' THEN 'created' WHEN 'UPDATE' THEN 'updated' ELSE 'deleted' END,
    nullif(current_setting('app.actor', true), ''),
    coalesce(nullif(current_setting('app.source', true), ''), 'database'),
    coalesce(v_changes, '{}'::jsonb)
  );

  RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER pms_channel_bookings_audit AFTER INSERT OR UPDATE OR DELETE ON pms_channel_bookings
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('channel_booking', 'raw');
--> statement-breakpoint
CREATE TRIGGER pms_day_closes_audit AFTER INSERT OR UPDATE OR DELETE ON pms_day_closes
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('day_close');
--> statement-breakpoint
CREATE TRIGGER pms_approvals_audit AFTER INSERT OR UPDATE OR DELETE ON pms_approvals
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('approval', 'target_revision');
--> statement-breakpoint
CREATE TRIGGER pms_checks_audit AFTER INSERT OR UPDATE OR DELETE ON pms_checks
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('check');
--> statement-breakpoint
CREATE TRIGGER pms_check_lines_audit AFTER INSERT OR UPDATE OR DELETE ON pms_check_lines
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('check_line');
--> statement-breakpoint
CREATE TRIGGER pms_cash_drawers_audit AFTER INSERT OR UPDATE OR DELETE ON pms_cash_drawers
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('cash_drawer');
--> statement-breakpoint
CREATE TRIGGER pms_drawer_shifts_audit AFTER INSERT OR UPDATE OR DELETE ON pms_drawer_shifts
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('shift');
--> statement-breakpoint
CREATE TRIGGER pms_drawer_movements_audit AFTER INSERT OR UPDATE OR DELETE ON pms_drawer_movements
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('drawer_movement');
--> statement-breakpoint
CREATE TRIGGER pms_member_properties_audit AFTER INSERT OR UPDATE OR DELETE ON pms_member_properties
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('member_property');
