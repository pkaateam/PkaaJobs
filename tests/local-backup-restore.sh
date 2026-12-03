#!/usr/bin/env bash
# Synthetic recovery drill only. Never export hosted data or credentials.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REF:-}" == refs/heads/develop/build-006-authentication ]]
[[ "${PK_LOCAL_DB_MARKER:-}" =~ ^[a-f0-9-]{36}$ ]]
container="$(docker ps --filter network=pkaa-runtime --filter name=supabase_db_ --format '{{.ID}}')"
[[ "$container" =~ ^[a-f0-9]{12}$ ]]
umask 077
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
sql(){ docker exec -i "$container" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
sql <<SQL
DO \$guard\$
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres'
 OR NOT EXISTS (SELECT 1 FROM private.pkaajobs_local_acceptance_marker WHERE singleton AND marker='$PK_LOCAL_DB_MARKER'::uuid)
 OR to_regnamespace('pkaa_recovery_fixture') IS NOT NULL THEN
 RAISE EXCEPTION 'Unexpected recovery environment'; END IF;
END \$guard\$;
CREATE SCHEMA pkaa_recovery_fixture;
REVOKE ALL ON SCHEMA pkaa_recovery_fixture FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE pkaa_recovery_fixture.records(id integer PRIMARY KEY, body text NOT NULL);
ALTER TABLE pkaa_recovery_fixture.records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pkaa_recovery_fixture.records FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO pkaa_recovery_fixture.records VALUES (1,'Synthetic vacancy'),(2,'Synthetic application');
SQL
docker exec "$container" pg_dump -U postgres -d postgres --format=custom --schema=pkaa_recovery_fixture > "$work/fixture.dump"
test -s "$work/fixture.dump"
sha256sum "$work/fixture.dump" > "$work/checksum"
docker exec -i "$container" pg_restore --list < "$work/fixture.dump" > "$work/toc"
grep -q 'TABLE DATA pkaa_recovery_fixture records' "$work/toc"
sql <<'SQL'
DO $guard$ BEGIN
 IF (SELECT count(*) FROM pkaa_recovery_fixture.records)<>2
 OR EXISTS (SELECT 1 FROM pkaa_recovery_fixture.records WHERE (id,body) NOT IN ((1,'Synthetic vacancy'),(2,'Synthetic application'))) THEN
 RAISE EXCEPTION 'Unexpected fixture data'; END IF;
END $guard$;
DROP SCHEMA pkaa_recovery_fixture CASCADE;
SQL
sha256sum -c "$work/checksum" >/dev/null
docker exec -i "$container" pg_restore -U postgres -d postgres --exit-on-error --single-transaction < "$work/fixture.dump"
sql <<'SQL'
DO $verify$ BEGIN
 IF (SELECT count(*) FROM pkaa_recovery_fixture.records)<>2
 OR NOT EXISTS (SELECT 1 FROM pkaa_recovery_fixture.records WHERE id=1 AND body='Synthetic vacancy')
 OR NOT EXISTS (SELECT 1 FROM pkaa_recovery_fixture.records WHERE id=2 AND body='Synthetic application')
 OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='pkaa_recovery_fixture.records'::regclass AND relrowsecurity)
 OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='pkaa_recovery_fixture.records'::regclass AND contype='p')
 OR has_schema_privilege('anon','pkaa_recovery_fixture','USAGE')
 OR has_schema_privilege('authenticated','pkaa_recovery_fixture','USAGE')
 OR has_table_privilege('anon','pkaa_recovery_fixture.records','SELECT')
 OR has_table_privilege('authenticated','pkaa_recovery_fixture.records','SELECT') THEN
 RAISE EXCEPTION 'Recovery data or access-control mismatch'; END IF;
END $verify$;
DROP SCHEMA pkaa_recovery_fixture CASCADE;
DO $verify$ BEGIN IF to_regnamespace('pkaa_recovery_fixture') IS NOT NULL THEN RAISE EXCEPTION 'Recovery cleanup incomplete'; END IF; END $verify$;
SQL
echo 'PASS synthetic database dump, checksum, restore, data, RLS, primary key, access isolation and cleanup'
