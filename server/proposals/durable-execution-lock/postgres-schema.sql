-- C07 proposal-only schema. Apply ONLY to the isolated C07 PostgreSQL test database.
-- This file is not referenced by application migrations or deployment workflows.
BEGIN;

CREATE SCHEMA IF NOT EXISTS c07_proposal;

CREATE SEQUENCE IF NOT EXISTS c07_proposal.fencing_token_seq
  AS bigint
  START WITH 1
  INCREMENT BY 1
  NO CYCLE;

CREATE TABLE IF NOT EXISTS c07_proposal.admission_scopes (
  scope text PRIMARY KEY CHECK (length(btrim(scope)) > 0),
  max_concurrent integer NOT NULL CHECK (max_concurrent BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- One bounded guard row per scope. A deferred check also covers time spent
-- between the client's last SQL statement and the server receiving COMMIT.
ALTER TABLE c07_proposal.admission_scopes
  ADD COLUMN IF NOT EXISTS last_guard_deadline timestamptz;

CREATE OR REPLACE FUNCTION c07_proposal.check_deadline_at_commit()
RETURNS trigger LANGUAGE plpgsql AS $c07$
BEGIN
  IF NEW.last_guard_deadline IS NULL OR NOT isfinite(NEW.last_guard_deadline)
     OR NEW.last_guard_deadline <= clock_timestamp() THEN
    RAISE EXCEPTION 'C07 lease expired at commit'
      USING ERRCODE = '23514', CONSTRAINT = 'c07_lease_deadline';
  END IF;
  RETURN NULL;
END;
$c07$;

DO $c07$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = 'c07_proposal.admission_scopes'::regclass
      AND tgname = 'c07_lease_deadline'
  ) THEN
    CREATE CONSTRAINT TRIGGER c07_lease_deadline
      AFTER UPDATE ON c07_proposal.admission_scopes
      DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW WHEN (NEW.last_guard_deadline IS NOT NULL)
      EXECUTE FUNCTION c07_proposal.check_deadline_at_commit();
  END IF;
END;
$c07$;

CREATE TABLE IF NOT EXISTS c07_proposal.execution_locks (
  scope text NOT NULL REFERENCES c07_proposal.admission_scopes(scope),
  resource_id text NOT NULL CHECK (length(btrim(resource_id)) > 0),
  actor_id text NOT NULL CHECK (length(btrim(actor_id)) > 0),
  action text NOT NULL CHECK (length(btrim(action)) > 0),
  lock_token text NOT NULL CHECK (length(btrim(lock_token)) > 0),
  fencing_token bigint NOT NULL UNIQUE CHECK (fencing_token > 0),
  expires_at timestamptz NOT NULL,
  acquired_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (scope, resource_id)
);

CREATE INDEX IF NOT EXISTS execution_locks_active_scope_idx
  ON c07_proposal.execution_locks (scope, expires_at);

-- Test fixture only. No default principal, automatic approval, or live repository.
CREATE TABLE IF NOT EXISTS c07_proposal.writer_policy (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  principal text NOT NULL CHECK (principal ~ '^synthetic-[a-z0-9-]+$'),
  controller text NOT NULL CHECK (controller ~ '^synthetic-[a-z0-9-]+$' AND controller <> principal),
  repository text NOT NULL CHECK (repository = 'synthetic/PkaaJobs'),
  branch text NOT NULL CHECK (branch ~ '^synthetic/[a-z0-9-]+$'),
  base_sha text NOT NULL CHECK (base_sha ~ '^[0-9a-f]{40}$'),
  decision_id text NOT NULL CHECK (length(btrim(decision_id)) > 0),
  package_id text NOT NULL CHECK (length(btrim(package_id)) > 0),
  purpose text NOT NULL CHECK (purpose IN ('write', 'dispatch', 'rerun')),
  observed_branch text NOT NULL,
  observed_sha text NOT NULL,
  suspended boolean NOT NULL DEFAULT true
);

-- The only protected action is a synthetic marker. The key prevents replay
-- across lease replacements. Neither this table nor the journal stores tokens.
CREATE TABLE IF NOT EXISTS c07_proposal.synthetic_effects (
  request_id text PRIMARY KEY,
  fencing_token bigint NOT NULL CHECK (fencing_token > 0),
  operation text NOT NULL CHECK (operation IN ('write', 'dispatch', 'rerun')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS c07_proposal.writer_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id text NOT NULL,
  operation text NOT NULL,
  channel text NOT NULL,
  binding jsonb,
  observed_branch text,
  observed_sha text,
  fencing_token bigint,
  lease_until timestamptz,
  request_id text,
  outcome text NOT NULL
);

COMMIT;
