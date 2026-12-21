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

COMMIT;
