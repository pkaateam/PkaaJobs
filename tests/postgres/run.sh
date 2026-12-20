#!/usr/bin/env bash
set -euo pipefail
# Private Unix socket only. Never use a configured project database.
work=$(mktemp -d /tmp/pkaa-qa.XXXXXXXX)
cleanup() {
  if [[ -f "$work/data/postmaster.pid" ]]; then
    pg_ctl -D "$work/data" -m immediate -w stop >/dev/null || return
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
initdb -U postgres -D "$work/data" --no-locale -E UTF8 --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -D "$work/data" -l "$work/server.log" -o "-h '' -k $work -p 5432" -w start >/dev/null
node tests/postgres/messaging.mjs "$work"
