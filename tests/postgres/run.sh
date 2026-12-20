#!/usr/bin/env bash
set -euo pipefail
# MAINTAIN privileges in the recovered schema require PostgreSQL 17.
# Only this disposable database and the test driver share the socket.
work=$(mktemp -d /tmp/pkaa-qa.XXXXXXXX)
container=
cleanup() {
  if [[ -n "$container" ]]; then
    # Let PostgreSQL unlink its own files in the sticky socket directory.
    docker stop --timeout 30 "$container" >/dev/null
    docker rm -v "$container" >/dev/null
  fi
  rmdir "$work/socket" "$work"
}
trap cleanup EXIT
mkdir -m 777 "$work/socket"
container=$(docker run -d --network none --mount "type=bind,src=$work/socket,dst=/var/run/postgresql" \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 \
  -c listen_addresses='')
for attempt in {1..60}; do
  if [[ $(docker inspect -f "{{.State.Running}}" "$container") != true ]]; then break; fi
  if docker exec "$container" grep -qx postgres /proc/1/comm && docker exec "$container" pg_isready -h /var/run/postgresql -U postgres >/dev/null; then
    node tests/postgres/messaging.mjs "$work/socket"
    exit 0
  fi
  sleep 1
done
docker logs --tail 30 "$container" >&2
echo 'PostgreSQL did not start' >&2
exit 1
