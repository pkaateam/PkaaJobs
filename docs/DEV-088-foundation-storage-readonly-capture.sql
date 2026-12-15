-- DEV-088: optional Supabase Storage metadata capture
-- Run only after the core schema capture and only when storage.buckets exists.
-- Preflight: SELECT to_regclass('storage.buckets'), to_regclass('storage.objects');
-- If either relation is absent, record that result and do not run this file.
-- Authorized read-only access only; no DDL or DML is performed.
-- Review exported policy/function text and redact accidental secrets.

BEGIN READ ONLY;

SELECT
  clock_timestamp() AS captured_at_utc,
  current_database() AS database_name,
  current_user AS executing_role,
  current_setting('server_version') AS server_version,
  to_regclass('storage.buckets') AS storage_buckets_relation,
  to_regclass('storage.objects') AS storage_objects_relation;


-- 11. Storage bucket configuration (private document and verification buckets).
-- Requires the Supabase-managed storage schema; if absent, record that explicitly and skip sections 11-14.
SELECT
  id AS bucket_id,
  name AS bucket_name,
  public AS is_public,
  file_size_limit,
  allowed_mime_types
FROM storage.buckets
WHERE name IN ('application-documents', 'employer-verification', 'company-logos')
ORDER BY name;

-- 12. Storage object table RLS flags, when the managed storage schema is present.
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  pg_get_userbyid(c.relowner) AS table_owner,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'storage'
  AND c.relname IN ('objects', 'buckets')
ORDER BY c.relname;

-- 13. Storage RLS policies and trigger definitions.
SELECT
  schemaname AS schema_name,
  tablename AS table_name,
  policyname AS policy_name,
  permissive,
  roles,
  cmd AS command,
  qual AS using_expression,
  with_check AS check_expression
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename IN ('objects', 'buckets')
ORDER BY tablename, policyname;

SELECT
  ns.nspname AS schema_name,
  tbl.relname AS table_name,
  trg.tgname AS trigger_name,
  trg.tgenabled AS enabled_state,
  pg_get_triggerdef(trg.oid, true) AS definition,
  fn_ns.nspname AS function_schema,
  fn.proname AS function_name
FROM pg_trigger trg
JOIN pg_class tbl ON tbl.oid = trg.tgrelid
JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
JOIN pg_proc fn ON fn.oid = trg.tgfoid
JOIN pg_namespace fn_ns ON fn_ns.oid = fn.pronamespace
WHERE NOT trg.tgisinternal
  AND ns.nspname = 'storage'
  AND tbl.relname IN ('objects', 'buckets')
ORDER BY tbl.relname, trg.tgname;

-- 14. Explicit privileges on storage metadata tables.
SELECT
  table_schema AS schema_name,
  table_name,
  grantee,
  privilege_type,
  is_grantable
FROM information_schema.role_table_grants
WHERE table_schema = 'storage'
  AND table_name IN ('objects', 'buckets')
ORDER BY table_name, grantee, privilege_type;

-- Include functions that refer to managed storage metadata in the function
-- inventory above during manual review if policies call storage RPC helpers.


COMMIT;
