-- #323 (spec #317): the Clients list returns each Client's Custom fields, so
-- the Clients table can show them as columns.
--
-- Self-checking and self-cleaning: runs in a transaction that is rolled back,
-- and raises on the first failed assertion.
--
--   docker exec -i supabase_db_tercero psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/custom_field_columns.test.sql
--
-- Seeded Northwind Social workspace: owner 1111…, Client Acme Coffee c1111111….

\set ON_ERROR_STOP 1
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
$$;

-- Start from no fields (a developer may have made some locally).
UPDATE clients SET custom_fields = '{}' WHERE user_id = '11111111-1111-4111-8111-111111111111' AND custom_fields <> '{}';
DELETE FROM custom_field_definitions WHERE user_id = '11111111-1111-4111-8111-111111111111';
INSERT INTO custom_field_definitions (user_id, record_type, key, label, type)
VALUES ('11111111-1111-4111-8111-111111111111', 'client', 'contract_value', 'Contract value', 'money');
UPDATE clients SET custom_fields = '{"contract_value": 1250000}' WHERE id = 'c1111111-1111-4111-8111-111111111111';

SELECT pg_temp.act_as('11111111-1111-4111-8111-111111111111');
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_list jsonb := public.get_clients_with_pipeline();
BEGIN
  IF (SELECT (c -> 'custom_fields' ->> 'contract_value')::numeric FROM jsonb_array_elements(v_list -> 'clients') c
      WHERE c ->> 'id' = 'c1111111-1111-4111-8111-111111111111') IS DISTINCT FROM 1250000 THEN
    RAISE EXCEPTION 'FAIL: the Clients list does not return custom_fields';
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
