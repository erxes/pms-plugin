-- Stand-ins for core's event and audit functions (erxes packages/db/drizzle):
-- same signatures, recording what the plugin sent for tests to read
-- (test/helpers.ts). ROLE is replaced with the test role.
CREATE TABLE test_core_events (
  id serial PRIMARY KEY, org_id text, type text, payload jsonb, subject_type text,
  subject_id text, summary text, link text, dedupe_key text, actor_user_id text, entity_type text, entity_id text
);
CREATE UNIQUE INDEX test_core_events_dedupe ON test_core_events (org_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE TABLE test_core_audit (id serial PRIMARY KEY, org_id text, action text, actor_user_id text, target_type text, target_id text, changes jsonb);
CREATE OR REPLACE FUNCTION core_publish_event(
  p_org_id text, p_source text, p_type text, p_payload jsonb DEFAULT '{}'::jsonb,
  p_subject_type text DEFAULT NULL, p_subject_id text DEFAULT NULL, p_summary text DEFAULT NULL,
  p_link text DEFAULT NULL, p_notify jsonb DEFAULT NULL, p_dedupe_key text DEFAULT NULL,
  p_actor_user_id text DEFAULT NULL, p_entity_type text DEFAULT NULL, p_entity_id text DEFAULT NULL,
  p_occurred_at timestamptz DEFAULT NULL
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_id text;
BEGIN
  IF p_type NOT LIKE p_source || '.%' THEN
    RAISE EXCEPTION 'core_publish_event: the type must start with "%."', p_source;
  END IF;
  INSERT INTO test_core_events (org_id, type, payload, subject_type, subject_id, summary, link, dedupe_key, actor_user_id, entity_type, entity_id)
  VALUES (p_org_id, p_type, p_payload, p_subject_type, p_subject_id, p_summary, p_link, p_dedupe_key, p_actor_user_id, p_entity_type, p_entity_id)
  ON CONFLICT (org_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
  RETURNING id::text INTO v_id;
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION core_record_audit(
  p_org_id text, p_source text, p_action text, p_actor_user_id text DEFAULT NULL,
  p_target_type text DEFAULT NULL, p_target_id text DEFAULT NULL, p_target_label text DEFAULT NULL,
  p_changes jsonb DEFAULT NULL, p_metadata jsonb DEFAULT NULL, p_ip text DEFAULT NULL, p_user_agent text DEFAULT NULL
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF p_action NOT LIKE p_source || '.%' THEN
    RAISE EXCEPTION 'core_record_audit: the action must start with "%."', p_source;
  END IF;
  INSERT INTO test_core_audit (org_id, action, actor_user_id, target_type, target_id, changes)
  VALUES (p_org_id, p_action, p_actor_user_id, p_target_type, p_target_id, p_changes);
  RETURN p_action;
END $$;
CREATE TABLE test_core_jobs (id serial PRIMARY KEY, org_id text, name text, payload jsonb, dedupe_key text, done boolean NOT NULL DEFAULT false);
CREATE UNIQUE INDEX test_core_jobs_dedupe ON test_core_jobs (org_id, name, dedupe_key) WHERE dedupe_key IS NOT NULL AND NOT done;
CREATE OR REPLACE FUNCTION core_enqueue_job(
  p_org_id text, p_name text, p_payload jsonb DEFAULT '{}'::jsonb,
  p_run_at timestamptz DEFAULT NULL, p_dedupe_key text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO test_core_jobs (org_id, name, payload, dedupe_key) VALUES (p_org_id, p_name, p_payload, p_dedupe_key)
  ON CONFLICT (org_id, name, dedupe_key) WHERE dedupe_key IS NOT NULL AND NOT done DO NOTHING;
  RETURN gen_random_uuid();
END $$;
GRANT SELECT ON test_core_events, test_core_audit TO ROLE;
GRANT SELECT, UPDATE (done) ON test_core_jobs TO ROLE;
