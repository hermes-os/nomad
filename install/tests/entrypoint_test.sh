#!/bin/bash
#
# entrypoint_test.sh
#
# The admin image entrypoint must wait for Redis and then MySQL to accept
# connections, confirm database access with `node ace migration:status`, and
# only then run migrations, so a MySQL that starts after the admin produces no
# burst of failed migration runs. The entrypoint is run with fake node, sleep
# and mkdir binaries on PATH: node records every invocation and fails as many
# MySQL probes and status checks as the case asks for.
#
# Usage:  bash install/tests/entrypoint_test.sh
#
# Exit codes:
#   0 - All assertions passed
#   1 - One or more assertions failed (each is printed as "not ok - ...")

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENTRYPOINT="$REPO_ROOT/install/entrypoint.sh"
SANDBOX="$(mktemp -d)"
trap 'rm -rf "$SANDBOX"' EXIT
failures=0

fail() {
  printf 'not ok - %s\n' "$1"
  failures=$((failures + 1))
}

pass() {
  printf 'ok - %s\n' "$1"
}

FAKE_BIN="$SANDBOX/bin"
mkdir -p "$FAKE_BIN"
export CALLS="$SANDBOX/calls"

# Fake node: logs "<probe host> <args>" per call. A probe (node -e ...) against
# the MySQL host fails MYSQL_PROBE_FAILURES times; migration:status fails
# STATUS_FAILURES times; everything else succeeds.
cat > "$FAKE_BIN/node" <<'EOF'
#!/bin/bash
printf '%s %s\n' "${PROBE_HOST:-}" "$*" >> "$CALLS"
bump() {
  local file="$CALLS.$1" n=0
  [[ -f "$file" ]] && n="$(cat "$file")"
  n=$((n + 1))
  printf '%s' "$n" > "$file"
  printf '%s' "$n"
}
case "$1" in
  -e)
    if [[ "${PROBE_HOST:-}" == "mysql" ]]; then
      n="$(bump mysql)"
      [[ "$n" -le "${MYSQL_PROBE_FAILURES:-0}" ]] && exit 1
    fi
    exit 0
    ;;
  ace)
    if [[ "$2" == "migration:status" ]]; then
      n="$(bump status)"
      [[ "$n" -le "${STATUS_FAILURES:-0}" ]] && exit 1
    fi
    exit 0
    ;;
esac
exit 0
EOF
printf '#!/bin/sh\nexit 0\n' > "$FAKE_BIN/sleep"
printf '#!/bin/sh\nexit 0\n' > "$FAKE_BIN/mkdir"
chmod +x "$FAKE_BIN/node" "$FAKE_BIN/sleep" "$FAKE_BIN/mkdir"

run_entrypoint() {
  rm -f "$CALLS" "$CALLS.mysql" "$CALLS.status"
  (
    export PATH="$FAKE_BIN:$PATH"
    export REDIS_HOST=redis REDIS_PORT=6379 DB_HOST=mysql DB_PORT=3306
    export MYSQL_PROBE_FAILURES="$1" STATUS_FAILURES="$2"
    sh "$ENTRYPOINT"
  ) > "$SANDBOX/out" 2>&1
}

line_of() {
  grep -n -- "$1" "$CALLS" | head -n1 | cut -d: -f1
}

count_of() {
  grep -c -- "$1" "$CALLS"
}

# --- Case 1: MySQL answers on the fourth probe and the second status check.
run_entrypoint 3 1
status=$?
# The entrypoint starts the queue worker in the background and then execs the server, so
# the worker may log its call after the entrypoint has returned, and in either order
# relative to the server. Wait for its line, and order it only after the seed.
for _ in $(seq 1 50); do
  grep -q ' ace queue:work --all$' "$CALLS" && break
  sleep 0.1
done
redis_line="$(line_of '^redis -e ')"
first_mysql="$(line_of '^mysql -e ')"
status_line="$(line_of ' ace migration:status$')"
run_line="$(line_of ' ace migration:run --force$')"
seed_line="$(line_of ' ace db:seed$')"
worker_line="$(line_of ' ace queue:work --all$')"
server_line="$(line_of ' bin/server.js$')"
if [[ "$status" -eq 0 ]] \
  && [[ -n "$redis_line" && -n "$first_mysql" && -n "$status_line" && -n "$run_line" && -n "$seed_line" && -n "$worker_line" && -n "$server_line" ]] \
  && [[ "$redis_line" -lt "$first_mysql" && "$first_mysql" -lt "$status_line" && "$status_line" -lt "$run_line" && "$run_line" -lt "$seed_line" && "$seed_line" -lt "$worker_line" && "$seed_line" -lt "$server_line" ]] \
  && [[ "$(count_of '^mysql -e ')" -eq 4 ]] \
  && [[ "$(count_of ' ace migration:status$')" -eq 2 ]] \
  && [[ "$(count_of ' ace migration:run --force$')" -eq 1 ]] \
  && grep -q 'MySQL is up and running' "$SANDBOX/out" \
  && grep -q 'Database is ready' "$SANDBOX/out"; then
  pass "waits for Redis, then MySQL, confirms access, then migrates once"
else
  fail "waits for Redis, then MySQL, confirms access, then migrates once (exit ${status})"
  cat "$SANDBOX/out" "$CALLS"
fi

# --- Case 2: MySQL never accepts a connection -> bounded wait, no migration attempt.
run_entrypoint 1000 0
status=$?
if [[ "$status" -ne 0 ]] \
  && [[ "$(count_of '^mysql -e ')" -eq 60 ]] \
  && ! grep -q ' ace migration:run' "$CALLS" \
  && grep -q 'Timed out waiting for MySQL at mysql:3306' "$SANDBOX/out"; then
  pass "gives up after 60 MySQL probes without touching the database"
else
  fail "gives up after 60 MySQL probes without touching the database (exit ${status})"
  cat "$SANDBOX/out"
fi

# --- Case 3: MySQL listens but never authenticates -> migrations still run so the real
# error is the one logged.
run_entrypoint 0 1000
status=$?
if [[ "$status" -eq 0 ]] \
  && [[ "$(count_of ' ace migration:status$')" -eq 5 ]] \
  && [[ "$(count_of ' ace migration:run --force$')" -eq 1 ]] \
  && grep -q 'running migrations anyway' "$SANDBOX/out"; then
  pass "unconfirmed database access falls through to migration:run after five checks"
else
  fail "unconfirmed database access falls through to migration:run after five checks (exit ${status})"
  cat "$SANDBOX/out"
fi

if (( failures > 0 )); then
  printf '\n%d test(s) failed\n' "$failures"
  exit 1
fi

printf '\nall tests passed\n'
