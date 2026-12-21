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

-- D07: a protected marker and its single matching accepted audit record must
-- commit together. Rejected attempts may share the request ID without limit.
-- This protects normal DML; it is not proof against a database owner who can
-- disable triggers, modify the schema or fabricate both matching records.
CREATE UNIQUE INDEX IF NOT EXISTS writer_events_one_accepted_effect
  ON c07_proposal.writer_events (request_id)
  WHERE outcome = 'accepted' AND operation IN ('write', 'dispatch', 'rerun');

CREATE OR REPLACE FUNCTION c07_proposal.check_effect_journal_pair()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $c07$
BEGIN
  IF NEW.request_id IS NULL OR NEW.request_id !~ '^synthetic-[a-z0-9-]{1,80}$'
     OR NOT EXISTS (
       SELECT 1
         FROM c07_proposal.synthetic_effects AS m
         JOIN c07_proposal.writer_events AS a
           ON a.request_id = m.request_id
          AND a.fencing_token = m.fencing_token
          AND a.operation = m.operation
        WHERE m.request_id = NEW.request_id
          AND a.outcome = 'accepted'
          AND a.actor_id ~ '^synthetic-[a-z0-9-]{1,80}$'
          AND a.channel IN ('manual', 'scheduled', 'api', 'git', 'automation')
          AND jsonb_typeof(a.binding) = 'object'
          AND a.binding->>'repository' = 'synthetic/PkaaJobs'
          AND a.binding->>'principal' = a.actor_id
          AND a.binding->>'purpose' = m.operation
          AND a.binding->>'branch' = a.observed_branch
          AND a.binding->>'baseSha' = a.observed_sha
          AND a.observed_branch ~ '^synthetic/[a-z0-9-]+$'
          AND a.observed_sha ~ '^[0-9a-f]{40}$'
          AND length(btrim(a.binding->>'decisionId')) > 0
          AND length(btrim(a.binding->>'packageId')) > 0
          AND a.binding->>'controller' ~ '^synthetic-[a-z0-9-]+$'
          AND a.binding->>'controller' <> a.actor_id
          AND isfinite(a.lease_until)
          AND m.recorded_at <= a.recorded_at
          AND a.recorded_at < a.lease_until
     ) THEN
    RAISE EXCEPTION 'C07 synthetic effect and accepted journal record must match'
      USING ERRCODE = '23514', CONSTRAINT = 'c07_effect_journal_pair';
  END IF;
  RETURN NULL;
END;
$c07$;

CREATE OR REPLACE FUNCTION c07_proposal.reject_journal_rewrite()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $c07$
BEGIN
  RAISE EXCEPTION 'C07 synthetic evidence is append-only'
    USING ERRCODE = '23514', CONSTRAINT = 'c07_append_only';
END;
$c07$;

DO $c07$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'c07_proposal.synthetic_effects'::regclass
      AND tgname = 'c07_marker_requires_journal') THEN
    CREATE CONSTRAINT TRIGGER c07_marker_requires_journal
      AFTER INSERT ON c07_proposal.synthetic_effects
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
      EXECUTE FUNCTION c07_proposal.check_effect_journal_pair();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'c07_proposal.writer_events'::regclass
      AND tgname = 'c07_acceptance_requires_marker') THEN
    CREATE CONSTRAINT TRIGGER c07_acceptance_requires_marker
      AFTER INSERT ON c07_proposal.writer_events
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
      WHEN (NEW.outcome = 'accepted' AND NEW.operation IN ('write', 'dispatch', 'rerun'))
      EXECUTE FUNCTION c07_proposal.check_effect_journal_pair();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'c07_proposal.synthetic_effects'::regclass
      AND tgname = 'c07_markers_append_only') THEN
    CREATE TRIGGER c07_markers_append_only
      BEFORE UPDATE OR DELETE OR TRUNCATE ON c07_proposal.synthetic_effects
      FOR EACH STATEMENT EXECUTE FUNCTION c07_proposal.reject_journal_rewrite();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'c07_proposal.writer_events'::regclass
      AND tgname = 'c07_events_append_only') THEN
    CREATE TRIGGER c07_events_append_only
      BEFORE UPDATE OR DELETE OR TRUNCATE ON c07_proposal.writer_events
      FOR EACH STATEMENT EXECUTE FUNCTION c07_proposal.reject_journal_rewrite();
  END IF;
END;
$c07$;

-- D08: explicit allowlists for a separately authenticated evidence reader.
-- A reviewer role receives SELECT on these views, not on the base tables,
-- sequence, policy or bearer tokens. These are not product access grants.
CREATE OR REPLACE VIEW c07_proposal.observed_receipts
  WITH (security_barrier = true) AS
  SELECT m.request_id, m.fencing_token, m.operation,
         a.actor_id, a.channel, a.event_id,
         a.binding->>'decisionId' AS decision_id,
         a.binding->>'packageId' AS package_id,
         a.observed_branch, a.observed_sha,
         m.recorded_at AS marker_at, a.recorded_at AS accepted_at,
         a.lease_until
    FROM c07_proposal.synthetic_effects AS m
    JOIN c07_proposal.writer_events AS a
      ON a.request_id = m.request_id AND a.fencing_token = m.fencing_token
        AND a.operation = m.operation
   WHERE a.outcome = 'accepted';

CREATE OR REPLACE VIEW c07_proposal.observed_events
  WITH (security_barrier = true) AS
  SELECT event_id, recorded_at, actor_id, operation, channel,
         fencing_token, request_id, outcome
    FROM c07_proposal.writer_events;

CREATE OR REPLACE VIEW c07_proposal.observed_leases
  WITH (security_barrier = true) AS
  SELECT resource_id, actor_id, fencing_token, acquired_at, expires_at,
         expires_at > clock_timestamp() AS active
    FROM c07_proposal.execution_locks
   WHERE scope = 'c07:synthetic-writer';

REVOKE ALL ON SCHEMA c07_proposal FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA c07_proposal FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA c07_proposal FROM PUBLIC;

-- D11: a distinct proposal-only downstream resource. Its capability is
-- EXECUTE on this function, not access to policy, secrets, lease or evidence
-- tables. It consumes a committed receipt only while its exact generation
-- and original receipt deadline are valid. No product operation is invoked.
CREATE TABLE IF NOT EXISTS c07_proposal.downstream_highwater (
  resource_id text PRIMARY KEY CHECK (resource_id = 'synthetic/PkaaJobs'),
  highest_fence bigint NOT NULL CHECK (highest_fence > 0)
);
CREATE TABLE IF NOT EXISTS c07_proposal.downstream_deliveries (
  request_id text PRIMARY KEY,
  fencing_token bigint NOT NULL CHECK (fencing_token > 0),
  operation text NOT NULL CHECK (operation IN ('write','dispatch','rerun')),
  delivered_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE OR REPLACE FUNCTION c07_proposal.deliver_synthetic_receipt(p_request text, p_fence bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $c07$
DECLARE
  policy c07_proposal.writer_policy%ROWTYPE;
  lease c07_proposal.execution_locks%ROWTYPE;
  receipt c07_proposal.observed_receipts%ROWTYPE;
  deadline timestamptz;
BEGIN
  IF p_request IS NULL OR p_request !~ '^synthetic-[a-z0-9-]{1,80}$'
     OR p_fence IS NULL OR p_fence <= 0 THEN RETURN 'denied'; END IF;
  PERFORM set_config('idle_in_transaction_session_timeout', '5s', true);
  PERFORM set_config('lock_timeout', '10s', true);
  PERFORM pg_advisory_xact_lock(hashtextextended('c07:scope:c07:synthetic-writer', 0));
  SELECT * INTO policy FROM c07_proposal.writer_policy WHERE singleton FOR UPDATE;
  IF NOT FOUND OR policy.suspended OR policy.observed_branch <> policy.branch
     OR policy.observed_sha <> policy.base_sha THEN RETURN 'denied'; END IF;
  SELECT * INTO lease FROM c07_proposal.execution_locks
    WHERE scope='c07:synthetic-writer' AND resource_id=policy.repository FOR UPDATE;
  IF NOT FOUND OR lease.fencing_token <> p_fence OR lease.actor_id <> policy.principal
     OR lease.expires_at <= clock_timestamp()
     OR lease.action::jsonb <> jsonb_build_object(
       'repository',policy.repository,'branch',policy.branch,'baseSha',policy.base_sha,
       'decisionId',policy.decision_id,'packageId',policy.package_id,'purpose',policy.purpose,
       'principal',policy.principal,'controller',policy.controller)
     THEN RETURN 'denied'; END IF;
  SELECT * INTO receipt FROM c07_proposal.observed_receipts
    WHERE request_id=p_request AND fencing_token=p_fence;
  IF NOT FOUND OR receipt.actor_id IS DISTINCT FROM policy.principal OR receipt.operation IS DISTINCT FROM policy.purpose
     OR receipt.decision_id IS DISTINCT FROM policy.decision_id OR receipt.package_id IS DISTINCT FROM policy.package_id
     OR receipt.observed_branch IS DISTINCT FROM policy.branch OR receipt.observed_sha IS DISTINCT FROM policy.base_sha
     OR receipt.lease_until IS NULL OR NOT isfinite(receipt.lease_until)
     OR receipt.lease_until <= clock_timestamp() THEN RETURN 'denied'; END IF;
  IF EXISTS (SELECT 1 FROM c07_proposal.downstream_deliveries WHERE request_id=p_request)
    THEN RETURN 'duplicate'; END IF;
  INSERT INTO c07_proposal.downstream_highwater(resource_id, highest_fence)
    VALUES (policy.repository,p_fence)
    ON CONFLICT(resource_id) DO UPDATE SET highest_fence=EXCLUDED.highest_fence
      WHERE c07_proposal.downstream_highwater.highest_fence <= EXCLUDED.highest_fence;
  IF NOT FOUND THEN RETURN 'denied'; END IF;
  INSERT INTO c07_proposal.downstream_deliveries(request_id, fencing_token, operation)
    VALUES(p_request,p_fence,receipt.operation);
  deadline := least(lease.expires_at, receipt.lease_until);
  -- Reuse the established deferred database deadline guard. An expiry during
  -- delivery or COMMIT rolls back both target state and its high-water fence.
  UPDATE c07_proposal.admission_scopes SET last_guard_deadline=deadline
    WHERE scope='c07:synthetic-writer' AND clock_timestamp() < deadline
      AND EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgrelid='c07_proposal.admission_scopes'::regclass
          AND tgname='c07_lease_deadline' AND tgenabled IN ('O','A')
          AND tgdeferrable AND tginitdeferred
          AND tgfoid='c07_proposal.check_deadline_at_commit()'::regprocedure
      );
  IF NOT FOUND THEN RAISE EXCEPTION 'C07 downstream deadline rejected'
      USING ERRCODE='23514', CONSTRAINT='c07_downstream_deadline'; END IF;
  RETURN 'delivered';
END;
$c07$;

REVOKE ALL ON c07_proposal.downstream_highwater, c07_proposal.downstream_deliveries FROM PUBLIC;
REVOKE ALL ON FUNCTION c07_proposal.deliver_synthetic_receipt(text,bigint) FROM PUBLIC;

COMMIT;
