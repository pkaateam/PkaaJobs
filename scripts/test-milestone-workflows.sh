#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
container=$(docker run --rm --network none -d -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=pkaa_foundation_fixture postgres:17-alpine)
trap 'docker stop "$container" >/dev/null' EXIT
for attempt in {1..30}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
function fixture_sql() {
  docker exec -i "$container" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d pkaa_foundation_fixture
}
node tests/foundation-schema-fixture.mjs | fixture_sql
node tests/foundation-schema-reference.mjs --emit-review-sql | fixture_sql
fixture_sql < tests/milestone-workflows-auth-fixture.sql
fixture_sql < database/review/milestone-workflows.sql
fixture_sql < tests/milestone-workflows-db.sql
echo 'Authenticated workflow database fixture passed'
node --test tests/milestone-review.test.mjs
