CREATE TABLE "pms_audit_log" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"property_id" text,
	"record_type" text NOT NULL,
	"record_id" text NOT NULL,
	"action" text NOT NULL,
	"actor_id" text,
	"source" text,
	"changes" jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "pms_audit_log_org_property_created_idx" ON "pms_audit_log" USING btree ("org_id","property_id","created_at","id");--> statement-breakpoint
CREATE INDEX "pms_audit_log_org_record_idx" ON "pms_audit_log" USING btree ("org_id","record_type","record_id");--> statement-breakpoint
CREATE INDEX "pms_audit_log_org_actor_idx" ON "pms_audit_log" USING btree ("org_id","actor_id","created_at");--> statement-breakpoint
SELECT core_enable_tenant_rls('pms_audit_log');
--> statement-breakpoint
-- One row per change to an audited record, written in the change's own transaction. The first
-- trigger argument names the record; the rest are columns whose changes are not worth a line
-- (counters, sync times). The actor and source come from withOrg (src/db/client.ts); a write
-- outside an organisation (a migration) is not logged.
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

  IF v_property IS NULL AND TG_TABLE_NAME = 'pms_reservation_guests' THEN
    SELECT property_id INTO v_property FROM pms_reservations WHERE id = v_row ->> 'reservation_id';
  END IF;

  -- An FK cascade can run after the parent has disappeared. Its BEFORE DELETE
  -- entry is already visible to the child in this transaction.
  IF v_property IS NULL AND TG_OP = 'DELETE' THEN
    SELECT property_id INTO v_property FROM pms_audit_log
    WHERE org_id = v_org AND action = 'deleted'
      AND record_type = CASE WHEN v_row ? 'folio_id' THEN 'folio'
        WHEN v_row ? 'rate_plan_id' THEN 'rate_plan' ELSE 'reservation' END
      AND record_id = coalesce(v_row ->> 'folio_id', v_row ->> 'rate_plan_id', v_row ->> 'reservation_id')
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
CREATE TRIGGER pms_properties_audit AFTER INSERT OR UPDATE OR DELETE ON pms_properties
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('property', 'bank_account_number', 'bank_recipient', 'bank_code');
--> statement-breakpoint
CREATE TRIGGER pms_property_settings_audit AFTER INSERT OR UPDATE OR DELETE ON pms_property_settings
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row(
    'property_settings', 'next_reservation_number', 'next_folio_number', 'next_maintenance_number', 'next_check_number'
  );
--> statement-breakpoint
CREATE TRIGGER pms_room_types_audit AFTER INSERT OR UPDATE OR DELETE ON pms_room_types
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('room_type', 'synced_at');
--> statement-breakpoint
CREATE TRIGGER pms_rooms_audit AFTER INSERT OR UPDATE OR DELETE ON pms_rooms
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('room');
--> statement-breakpoint
CREATE TRIGGER pms_rate_plans_delete_audit BEFORE DELETE ON pms_rate_plans
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('rate_plan');
--> statement-breakpoint
CREATE TRIGGER pms_rate_plans_audit AFTER INSERT OR UPDATE ON pms_rate_plans
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('rate_plan');
--> statement-breakpoint
CREATE TRIGGER pms_rates_audit AFTER INSERT OR UPDATE OR DELETE ON pms_rates
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('rate');
--> statement-breakpoint
CREATE TRIGGER pms_rate_restrictions_audit AFTER INSERT OR UPDATE OR DELETE ON pms_rate_restrictions
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('restriction');
--> statement-breakpoint
CREATE TRIGGER pms_reservations_delete_audit BEFORE DELETE ON pms_reservations
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('reservation');
--> statement-breakpoint
CREATE TRIGGER pms_reservations_audit AFTER INSERT OR UPDATE ON pms_reservations
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('reservation');
--> statement-breakpoint
CREATE TRIGGER pms_reservation_guests_audit AFTER INSERT OR UPDATE OR DELETE ON pms_reservation_guests
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('reservation_guest');
--> statement-breakpoint
CREATE TRIGGER pms_stays_audit AFTER INSERT OR UPDATE OR DELETE ON pms_stays
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('stay');
--> statement-breakpoint
CREATE TRIGGER pms_folios_delete_audit BEFORE DELETE ON pms_folios
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('folio');
--> statement-breakpoint
CREATE TRIGGER pms_folios_audit AFTER INSERT OR UPDATE ON pms_folios
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('folio');
--> statement-breakpoint
CREATE TRIGGER pms_folio_items_audit AFTER INSERT OR UPDATE OR DELETE ON pms_folio_items
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('charge');
--> statement-breakpoint
CREATE TRIGGER pms_folio_payments_audit AFTER INSERT OR UPDATE OR DELETE ON pms_folio_payments
  FOR EACH ROW EXECUTE FUNCTION pms_audit_row('payment');
--> statement-breakpoint
-- The log is evidence: nothing changes or removes an entry once written.
CREATE OR REPLACE FUNCTION pms_audit_log_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'pms_audit_log is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;
--> statement-breakpoint
CREATE TRIGGER pms_audit_log_append_only BEFORE UPDATE OR DELETE ON pms_audit_log
  FOR EACH ROW EXECUTE FUNCTION pms_audit_log_append_only();
--> statement-breakpoint
CREATE TRIGGER pms_audit_log_no_truncate BEFORE TRUNCATE ON pms_audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION pms_audit_log_append_only();
