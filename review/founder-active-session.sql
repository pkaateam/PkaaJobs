-- REVIEW ONLY: not a migration. Do not apply to hosted environments.
BEGIN;
CREATE FUNCTION private.founder_active_session()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT coalesce(auth.uid() IS NOT NULL AND EXISTS (
   SELECT 1 FROM auth.sessions s
   WHERE s.user_id = auth.uid()
     AND s.id::text = auth.jwt()->>'session_id'
     AND (s.not_after IS NULL OR s.not_after > now())
 ), false);
$$;
REVOKE ALL ON FUNCTION private.founder_active_session() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.founder_active_session() TO authenticated;
CREATE FUNCTION public.founder_active_session()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.founder_active_session(); $$;
REVOKE ALL ON FUNCTION public.founder_active_session() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.founder_active_session() TO authenticated;
-- Requires existing authenticated USAGE on private; verify in disposable stack.
-- No session identifiers or other user data are returned.
COMMIT;
