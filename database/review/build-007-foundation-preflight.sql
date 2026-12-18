-- Build 007-R02: read-only Foundation release gate.
-- Run as a database reviewer. No user records are read or modified.
BEGIN READ ONLY;
WITH required(name) AS (VALUES
 ('profiles'),('user_roles'),('companies'),('jobs'),('applications'),
 ('application_documents'),('application_status_history'),('saved_jobs'),
 ('notifications'),('notification_preferences'),('audit_evidence_register')
), inventory AS (
 SELECT c.relname::text AS name,c.relrowsecurity AS rls,
 EXISTS (SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid) AS has_policy
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','p')
)
SELECT 'required_table' AS check_type,r.name,
 CASE WHEN i.name IS NULL THEN 'FAIL: missing'
 WHEN NOT i.rls THEN 'FAIL: RLS disabled'
 WHEN NOT i.has_policy THEN 'FAIL: no policy'
 ELSE 'PASS' END AS result
FROM required r LEFT JOIN inventory i USING(name)
UNION ALL
SELECT 'public_table',name,CASE WHEN NOT rls THEN 'FAIL: RLS disabled'
 WHEN NOT has_policy THEN 'REVIEW: no policy' ELSE 'PASS' END
FROM inventory ORDER BY 1,2;
ROLLBACK;
-- PASS is structural evidence only; authenticated cross-account tests remain mandatory.
