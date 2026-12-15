-- DEV-088: read-only Foundation schema capture
-- Run only with authorized read access in the intended Foundation project.
-- This script reads PostgreSQL catalog metadata only; it performs no DDL or DML.
-- Export every result set with the project/environment name and capture timestamp.
-- Review function bodies before sharing; redact any accidental secrets or credentials.

BEGIN READ ONLY;

-- 1. Capture identity and transaction safety.
SELECT
  clock_timestamp() AS captured_at_utc,
  current_database() AS database_name,
  current_user AS executing_role,
  current_setting('server_version') AS server_version,
  current_setting('transaction_read_only') AS transaction_read_only;

-- 2. Target table presence, owner and row-level security flags.
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  pg_get_userbyid(c.relowner) AS table_owner,
  c.relkind,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('jobs', 'companies', 'user_roles')
ORDER BY c.relname;

-- 3. Columns, types, defaults and nullability.
SELECT
  table_schema,
  table_name,
  ordinal_position,
  column_name,
  data_type,
  udt_schema,
  udt_name,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('jobs', 'companies', 'user_roles')
ORDER BY table_name, ordinal_position;

-- 4. Constraints and their definitions.
SELECT
  n.nspname AS schema_name,
  t.relname AS table_name,
  con.conname AS constraint_name,
  con.contype AS constraint_type,
  pg_get_constraintdef(con.oid, true) AS definition,
  con.convalidated AS validated
FROM pg_constraint con
JOIN pg_class t ON t.oid = con.conrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND t.relname IN ('jobs', 'companies', 'user_roles')
ORDER BY t.relname, con.conname;

-- 5. Index definitions for the target tables.
SELECT
  schemaname AS schema_name,
  tablename AS table_name,
  indexname AS index_name,
  indexdef AS definition
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('jobs', 'companies', 'user_roles')
ORDER BY tablename, indexname;

-- 6. RLS policies, including command, roles, predicates and check expressions.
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
WHERE schemaname = 'public'
  AND tablename IN ('jobs', 'companies', 'user_roles')
ORDER BY tablename, policyname;

-- 7. Triggers attached to the target tables, with full definitions.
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
  AND ns.nspname = 'public'
  AND tbl.relname IN ('jobs', 'companies', 'user_roles')
ORDER BY tbl.relname, trg.tgname;

-- 8. Relevant function definitions and security metadata.
-- Includes review_pending_vacancy by name and routines whose definitions
-- mention one of the target tables or the vacancy moderation RPC.
WITH routines AS (
  SELECT
    p.oid,
    ns.nspname AS function_schema,
    p.proname AS function_name,
    pg_get_function_identity_arguments(p.oid) AS identity_arguments,
    pg_get_function_result(p.oid) AS result_type,
    p.prosecdef AS security_definer,
    p.provolatile AS volatility,
    p.proconfig AS function_settings,
    p.proacl::text AS function_acl,
    pg_get_functiondef(p.oid) AS definition
  FROM pg_proc p
  JOIN pg_namespace ns ON ns.oid = p.pronamespace
  WHERE ns.nspname IN ('public', 'private')
    AND p.prokind IN ('f', 'p')
)
SELECT
  function_schema,
  function_name,
  identity_arguments,
  result_type,
  security_definer,
  volatility,
  function_settings,
  function_acl,
  definition
FROM routines
WHERE function_name ILIKE '%review_pending_vacancy%'
   OR definition ILIKE '%public.jobs%'
   OR definition ILIKE '%public.companies%'
   OR definition ILIKE '%public.user_roles%'
ORDER BY function_schema, function_name, identity_arguments;

-- 9. Explicit table privileges on target tables.
SELECT
  table_schema AS schema_name,
  table_name,
  grantee,
  privilege_type,
  is_grantable
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('jobs', 'companies', 'user_roles')
ORDER BY table_name, grantee, privilege_type;

-- 10. Schema-level usage privileges for public/private schemas.
SELECT
  n.nspname AS schema_name,
  CASE WHEN acl.grantee = 0 THEN 'PUBLIC'
       ELSE grantee_role.rolname END AS grantee,
  acl.privilege_type,
  acl.is_grantable
FROM pg_namespace n
CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) acl
LEFT JOIN pg_roles grantee_role ON grantee_role.oid = acl.grantee
WHERE n.nspname IN ('public', 'private')
ORDER BY n.nspname, grantee, acl.privilege_type;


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
